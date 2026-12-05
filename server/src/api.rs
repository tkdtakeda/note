//! API の受け口（ルーティングとハンドラー）
//!
//! | メソッド | パス | 内容 |
//! |---|---|---|
//! | GET  | /api/health          | 動いているか・接続数 |
//! | GET  | /api/snapshot        | すべてのデータ |
//! | POST | /api/ops             | 変更をまとめて保存し、ほかの人へ配る |
//! | GET  | /api/comments/search | コメントを探す（コメント日・投稿日で絞り込み・並べ替え） |
//! | GET  | /api/assets/:name    | 画像・スライドのファイル |
//! | GET  | /api/ws              | リアルタイム同期（WebSocket） |

use crate::db::CommentQuery;
use crate::{web, Shared};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};

pub fn router(state: Shared) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/snapshot", get(snapshot))
        .route("/api/ops", post(ops))
        .route("/api/comments/search", get(search_comments))
        .route("/api/assets/:name", get(asset))
        .route("/api/ws", get(ws))
        .fallback(web::static_handler)
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024)) // 画像・PDF のスライドを含むため大きめ
        .with_state(state)
}

type ApiResult = Result<Response, (StatusCode, String)>;
fn fail(code: StatusCode, msg: impl Into<String>) -> (StatusCode, String) {
    (code, msg.into())
}

/// SQLite の処理は待ち時間を伴うので、非同期の実行を止めないよう別スレッドで行う
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, (StatusCode, String)> {
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| fail(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        .map_err(|e| fail(StatusCode::BAD_REQUEST, e))
}

async fn health(State(s): State<Shared>) -> Json<Value> {
    Json(json!({ "ok": true, "app": "asa-note", "version": env!("CARGO_PKG_VERSION"), "storage": "sqlite3", "clients": s.hub.clients() }))
}

async fn snapshot(State(s): State<Shared>) -> ApiResult {
    let v = blocking(move || s.db.lock().map_err(|e| e.to_string())?.snapshot()).await?;
    Ok(Json(v).into_response())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpsBody {
    client_id: String,
    ops: Vec<Value>,
}

async fn ops(State(s): State<Shared>, Json(body): Json<OpsBody>) -> ApiResult {
    let st = s.clone();
    let ops = body.ops;
    let r = blocking(move || {
        let mut db = st.db.lock().map_err(|e| e.to_string())?;
        db.apply(&ops, &st.assets)
    })
    .await?;
    if !r.applied.is_empty() {
        s.hub.send(json!({ "type": "ops", "from": body.client_id, "ops": r.applied }).to_string());
    }
    Ok(Json(json!({ "applied": r.applied, "conflicts": r.conflicts })).into_response())
}

async fn search_comments(State(s): State<Shared>, Query(q): Query<CommentQuery>) -> ApiResult {
    let v = blocking(move || s.db.lock().map_err(|e| e.to_string())?.search_comments(&q)).await?;
    Ok(Json(v).into_response())
}

async fn asset(State(s): State<Shared>, Path(name): Path<String>) -> ApiResult {
    let path = s.assets.path_for(&name).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "ファイル名が正しくありません"))?;
    let bytes = tokio::fs::read(&path).await.map_err(|_| fail(StatusCode::NOT_FOUND, "画像が見つかりません"))?;
    let mime = mime_guess::from_path(&path).first_or_octet_stream();
    Ok((
        [
            (header::CONTENT_TYPE, mime.as_ref().to_owned()),
            // ファイル名は id で決まり、中身は変わらないので長く持たせる
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable".to_owned()),
        ],
        bytes,
    )
        .into_response())
}

async fn ws(ws: WebSocketUpgrade, State(s): State<Shared>) -> Response {
    ws.on_upgrade(move |socket| client(socket, s))
}

/// 1 つの接続：届いた presence を中継し、ほかの人の変更・presence を送る
async fn client(socket: WebSocket, s: Shared) {
    let (mut sink, mut stream) = socket.split();
    let mut rx = s.hub.subscribe();
    for p in s.hub.presences() {
        if sink.send(Message::Text(p)).await.is_err() {
            return;
        }
    }
    let mut client_id: Option<String> = None;
    loop {
        tokio::select! {
            msg = rx.recv() => match msg {
                Ok(text) => if sink.send(Message::Text(text)).await.is_err() { break },
                // 配信が追いつかなかったときは、画面に読み直しを頼む
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    if sink.send(Message::Text(json!({ "type": "resync" }).to_string())).await.is_err() { break }
                }
                Err(_) => break,
            },
            incoming = stream.next() => match incoming {
                Some(Ok(Message::Text(text))) => {
                    let Ok(v) = serde_json::from_str::<Value>(&text) else { continue };
                    if v.get("type").and_then(Value::as_str) == Some("presence") {
                        if let Some(from) = v.get("from").and_then(Value::as_str) {
                            client_id = Some(from.to_owned());
                            s.hub.set_presence(from, text.clone());
                            s.hub.send(text);
                        }
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
        }
    }
    if let Some(id) = client_id {
        s.hub.remove_presence(&id);
        s.hub.send(json!({ "type": "bye", "from": id }).to_string());
    }
}
