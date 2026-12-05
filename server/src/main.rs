//! 朝会ノートのサーバー
//!
//! - 画面（index.html・css・js）を配信する（リリースビルドでは exe に埋め込み）
//! - データの読み書き API と、WebSocket によるリアルタイム同期
//! - 保存先は SQLite3（`data/asa-note.sqlite3`）、画像は `data/assets/` フォルダ
//!
//! 使い方：`asa-note-server.exe [--port 8080] [--data フォルダ]`

mod api;
mod assets;
mod db;
mod hub;
mod normalize;
mod web;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

/// 各ハンドラーが共有する状態
pub struct AppState {
    pub db: Mutex<db::Db>,
    pub hub: hub::Hub,
    pub assets: assets::AssetStore,
}
pub type Shared = Arc<AppState>;

/// 起動時の設定（コマンドライン引数）
struct Config {
    port: u16,
    data_dir: PathBuf,
}

impl Config {
    fn from_args() -> Result<Self, String> {
        // 既定のデータフォルダは exe と同じ場所の data（ダブルクリック起動でも迷わないように）
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."));
        let mut cfg = Config { port: 8080, data_dir: exe_dir.join("data") };
        let mut args = std::env::args().skip(1);
        while let Some(a) = args.next() {
            match a.as_str() {
                "--port" | "-p" => {
                    let v = args.next().ok_or("--port の後にポート番号を書いてください")?;
                    cfg.port = v.parse().map_err(|_| format!("ポート番号が正しくありません：{v}"))?;
                }
                "--data" | "-d" => {
                    cfg.data_dir = PathBuf::from(args.next().ok_or("--data の後にフォルダを書いてください")?);
                }
                "--help" | "-h" => {
                    println!("朝会ノート サーバー\n\n  --port, -p <番号>     待ち受けるポート（既定 8080）\n  --data, -d <フォルダ>  データの保存先（既定：exe と同じ場所の data）");
                    std::process::exit(0);
                }
                other => return Err(format!("知らない指定です：{other}（--help で使い方を表示）")),
            }
        }
        Ok(cfg)
    }
}

#[tokio::main]
async fn main() {
    if let Err(e) = run().await {
        eprintln!("起動できませんでした：{e}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), String> {
    let cfg = Config::from_args()?;
    let assets_dir = cfg.data_dir.join("assets");
    std::fs::create_dir_all(&assets_dir).map_err(|e| format!("データフォルダを作れません（{}）：{e}", assets_dir.display()))?;
    let db_path = cfg.data_dir.join("asa-note.sqlite3");
    let assets = assets::AssetStore::new(assets_dir);
    let db = db::Db::open(&db_path).map_err(|e| format!("SQLite を開けません（{}）：{e}", db_path.display()))?;

    let state: Shared = Arc::new(AppState { db: Mutex::new(db), hub: hub::Hub::new(), assets });
    let app = api::router(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("ポート {} で待ち受けできません（ほかのソフトが使っている可能性）：{e}", cfg.port))?;
    println!("朝会ノート サーバーを起動しました");
    println!("  この PC から   ：http://localhost:{}/", cfg.port);
    println!("  ほかの PC から ：http://<この PC の名前または IP>:{}/", cfg.port);
    println!("  データの保存先 ：{}", cfg.data_dir.display());
    println!("  止めるときは Ctrl+C");

    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
            println!("止めています…");
        })
        .await
        .map_err(|e| e.to_string())
}
