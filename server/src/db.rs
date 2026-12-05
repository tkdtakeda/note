//! SQLite3 への保存と検索
//!
//! - `entities`：画面のデータ（members・topics・comments・homeworks・attendance・assets）を
//!   集まり（col）と id ごとに JSON で保存する。版（version）で競合を見分ける。
//! - `comment_index`：コメントを「コメント日（朝会の日付）」「投稿日時」で絞り込み・並べ替え
//!   するための索引。本文は正規化して `comment_fts`（FTS5・trigram）で全文検索する。

use crate::assets::AssetStore;
use crate::normalize::normalize;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Transaction};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::path::Path;

pub const COLS: [&str; 6] = ["members", "topics", "comments", "homeworks", "attendance", "assets"];

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS entities (
  col        TEXT    NOT NULL,
  id         TEXT    NOT NULL,
  version    INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER,
  json       TEXT    NOT NULL,
  PRIMARY KEY (col, id)
);
CREATE TABLE IF NOT EXISTS comment_index (
  id           TEXT PRIMARY KEY,
  topic_id     TEXT,
  meeting_date TEXT,     -- コメント日（どの朝会の発言か）'YYYY-MM-DD'
  posted_at    INTEGER,  -- 投稿日時（ミリ秒）
  author_id    TEXT,
  kind         TEXT,
  text_norm    TEXT
);
CREATE INDEX IF NOT EXISTS ix_comment_meeting ON comment_index (meeting_date, posted_at);
CREATE INDEX IF NOT EXISTS ix_comment_posted  ON comment_index (posted_at);
CREATE INDEX IF NOT EXISTS ix_comment_topic   ON comment_index (topic_id);
CREATE VIRTUAL TABLE IF NOT EXISTS comment_fts USING fts5 (text_norm, tokenize = 'trigram');
";

pub struct Db {
    conn: Connection,
}

/// 反映の結果：反映できた変更と、ほかの人の変更と重なったもの（サーバー側の最新）
pub struct ApplyResult {
    pub applied: Vec<Value>,
    pub conflicts: Vec<Value>,
}

/// コメント検索の条件（GET /api/comments/search のクエリ）
#[derive(Deserialize, Default)]
pub struct CommentQuery {
    pub q: Option<String>,
    /// 'meeting'（コメント日）| 'posted'（投稿日）
    pub field: Option<String>,
    /// コメント日の範囲 'YYYY-MM-DD'
    pub from: Option<String>,
    pub to: Option<String>,
    /// 投稿日時の範囲（ミリ秒）。画面側で端末の時刻帯の 0 時から計算して渡す
    pub posted_from: Option<i64>,
    pub posted_to: Option<i64>,
    /// 'desc'（新しい順）| 'asc'（古い順）
    pub sort: Option<String>,
    pub author: Option<String>,
    pub topic: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

type DbResult<T> = Result<T, String>;
fn e(err: impl std::fmt::Display) -> String {
    err.to_string()
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self { conn })
    }

    /// すべてのデータ（画面の起動時に読み込む）
    pub fn snapshot(&self) -> DbResult<Value> {
        let mut out = Map::new();
        for c in COLS {
            out.insert(c.to_owned(), Value::Array(vec![]));
        }
        let mut st = self.conn.prepare("SELECT col, json FROM entities").map_err(e)?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).map_err(e)?;
        for row in rows {
            let (col, js) = row.map_err(e)?;
            if let (Some(Value::Array(arr)), Ok(v)) = (out.get_mut(&col), serde_json::from_str::<Value>(&js)) {
                arr.push(v);
            }
        }
        Ok(Value::Object(out))
    }

    /// 変更をまとめて反映する（1 つのトランザクション）
    pub fn apply(&mut self, ops: &[Value], assets: &AssetStore) -> DbResult<ApplyResult> {
        let tx = self.conn.transaction().map_err(e)?;
        let mut applied = Vec::new();
        let mut conflicts = Vec::new();
        let mut removed_assets = Vec::new();
        for op in ops {
            let col = op.get("col").and_then(Value::as_str).unwrap_or_default();
            if !COLS.contains(&col) {
                return Err(format!("知らない集まりです：{col}"));
            }
            match op.get("op").and_then(Value::as_str) {
                Some("put") => {
                    let mut ent = op.get("entity").cloned().ok_or("entity がありません")?;
                    let id = ent.get("id").and_then(Value::as_str).ok_or("id がありません")?.to_owned();
                    let version = ent.get("version").and_then(Value::as_i64).unwrap_or(0);
                    if let Some((cur_v, cur_json)) = current(&tx, col, &id)? {
                        if cur_v >= version {
                            // ほかの人が先に変えていた：サーバー側の最新を返す
                            let cur: Value = serde_json::from_str(&cur_json).map_err(e)?;
                            conflicts.push(json!({ "col": col, "op": "put", "entity": cur }));
                            continue;
                        }
                    }
                    if col == "assets" {
                        ent = assets.absorb(ent)?;
                    }
                    let updated_at = ent.get("updatedAt").and_then(Value::as_i64);
                    tx.execute(
                        "INSERT INTO entities (col, id, version, updated_at, json) VALUES (?1, ?2, ?3, ?4, ?5)
                         ON CONFLICT (col, id) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at, json = excluded.json",
                        params![col, id, version, updated_at, ent.to_string()],
                    )
                    .map_err(e)?;
                    if col == "comments" {
                        index_comment(&tx, &ent)?;
                    }
                    applied.push(json!({ "col": col, "op": "put", "entity": ent }));
                }
                Some("del") => {
                    let id = op.get("id").and_then(Value::as_str).ok_or("id がありません")?.to_owned();
                    if let Some((_, cur_json)) = current(&tx, col, &id)? {
                        tx.execute("DELETE FROM entities WHERE col = ?1 AND id = ?2", params![col, id]).map_err(e)?;
                        if col == "comments" {
                            unindex_comment(&tx, &id)?;
                        }
                        if col == "assets" {
                            removed_assets.push(serde_json::from_str::<Value>(&cur_json).map_err(e)?);
                        }
                        applied.push(json!({ "col": col, "op": "del", "id": id }));
                    }
                }
                other => return Err(format!("知らない操作です：{other:?}")),
            }
        }
        tx.commit().map_err(e)?;
        // ファイルは保存が確定してから消す
        for a in &removed_assets {
            assets.remove(a);
        }
        Ok(ApplyResult { applied, conflicts })
    }

    /// コメントを探す。コメント日・投稿日のどちらでも絞り込み・並べ替えできる
    pub fn search_comments(&self, q: &CommentQuery) -> DbResult<Value> {
        let started = std::time::Instant::now();
        let mut wh = vec!["ci.kind = 'comment'".to_owned()];
        let mut args: Vec<rusqlite::types::Value> = Vec::new();
        let mut engine = "none";
        let text = q.q.as_deref().map(normalize).map(|s| s.trim().to_owned()).unwrap_or_default();
        if !text.is_empty() {
            if text.chars().count() >= 3 {
                // 3 文字以上は全文検索（trigram）
                engine = "fts5";
                wh.push("ci.rowid IN (SELECT rowid FROM comment_fts WHERE comment_fts MATCH ?)".into());
                args.push(format!("\"{}\"", text.replace('"', "\"\"")).into());
            } else {
                engine = "like";
                wh.push("ci.text_norm LIKE ? ESCAPE '\\'".into());
                let esc = text.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
                args.push(format!("%{esc}%").into());
            }
        }
        let by_posted = q.field.as_deref() == Some("posted");
        if by_posted {
            if let Some(v) = q.posted_from {
                wh.push("ci.posted_at >= ?".into());
                args.push(v.into());
            }
            if let Some(v) = q.posted_to {
                wh.push("ci.posted_at < ?".into());
                args.push(v.into());
            }
        } else {
            if let Some(v) = q.from.as_ref().filter(|s| !s.is_empty()) {
                wh.push("ci.meeting_date >= ?".into());
                args.push(v.clone().into());
            }
            if let Some(v) = q.to.as_ref().filter(|s| !s.is_empty()) {
                wh.push("ci.meeting_date <= ?".into());
                args.push(v.clone().into());
            }
        }
        if let Some(v) = q.author.as_ref().filter(|s| !s.is_empty()) {
            wh.push("ci.author_id = ?".into());
            args.push(v.clone().into());
        }
        if let Some(v) = q.topic.as_ref().filter(|s| !s.is_empty()) {
            wh.push("ci.topic_id = ?".into());
            args.push(v.clone().into());
        }
        let dir = if q.sort.as_deref() == Some("asc") { "ASC" } else { "DESC" };
        let order = if by_posted {
            format!("ci.posted_at {dir}")
        } else {
            format!("ci.meeting_date {dir}, ci.posted_at {dir}")
        };
        let where_sql = wh.join(" AND ");

        let total: i64 = self
            .conn
            .query_row(&format!("SELECT COUNT(*) FROM comment_index ci WHERE {where_sql}"), params_from_iter(args.iter()), |r| r.get(0))
            .map_err(e)?;
        let limit = q.limit.unwrap_or(200).clamp(1, 1000);
        let offset = q.offset.unwrap_or(0).max(0);
        let sql = format!("SELECT ci.id FROM comment_index ci WHERE {where_sql} ORDER BY {order} LIMIT {limit} OFFSET {offset}");
        let mut st = self.conn.prepare(&sql).map_err(e)?;
        let ids = st
            .query_map(params_from_iter(args.iter()), |r| r.get::<_, String>(0))
            .map_err(e)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(e)?;
        Ok(json!({
            "ids": ids,
            "total": total,
            "engine": engine,
            "tookMs": started.elapsed().as_millis() as u64,
        }))
    }
}

fn current(tx: &Transaction, col: &str, id: &str) -> DbResult<Option<(i64, String)>> {
    tx.query_row("SELECT version, json FROM entities WHERE col = ?1 AND id = ?2", params![col, id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(e)
}

fn index_comment(tx: &Transaction, c: &Value) -> DbResult<()> {
    let s = |k: &str| c.get(k).and_then(Value::as_str).map(str::to_owned);
    let id = s("id").unwrap_or_default();
    let norm = normalize(&s("text").unwrap_or_default());
    tx.execute(
        "INSERT INTO comment_index (id, topic_id, meeting_date, posted_at, author_id, kind, text_norm) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (id) DO UPDATE SET topic_id = excluded.topic_id, meeting_date = excluded.meeting_date, posted_at = excluded.posted_at,
           author_id = excluded.author_id, kind = excluded.kind, text_norm = excluded.text_norm",
        params![id, s("topicId"), s("date"), c.get("createdAt").and_then(Value::as_i64), s("authorId"), s("kind").unwrap_or_else(|| "comment".into()), norm],
    )
    .map_err(e)?;
    let rowid: i64 = tx.query_row("SELECT rowid FROM comment_index WHERE id = ?1", [&id], |r| r.get(0)).map_err(e)?;
    tx.execute("DELETE FROM comment_fts WHERE rowid = ?1", [rowid]).map_err(e)?;
    tx.execute("INSERT INTO comment_fts (rowid, text_norm) VALUES (?1, ?2)", params![rowid, norm]).map_err(e)?;
    Ok(())
}

fn unindex_comment(tx: &Transaction, id: &str) -> DbResult<()> {
    if let Some(rowid) = tx.query_row("SELECT rowid FROM comment_index WHERE id = ?1", [id], |r| r.get::<_, i64>(0)).optional().map_err(e)? {
        tx.execute("DELETE FROM comment_fts WHERE rowid = ?1", [rowid]).map_err(e)?;
        tx.execute("DELETE FROM comment_index WHERE rowid = ?1", [rowid]).map_err(e)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn comment(id: &str, date: &str, posted: i64, text: &str, v: i64) -> Value {
        json!({ "col": "comments", "op": "put", "entity": {
            "id": id, "topicId": "t1", "date": date, "createdAt": posted, "authorId": "m1", "kind": "comment", "text": text, "version": v } })
    }

    #[test]
    fn search_by_meeting_and_posted_date() {
        let dir = std::env::temp_dir().join(format!("asa-note-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let assets = AssetStore::new(dir.clone());
        let mut db = Db::open(&dir.join("t.sqlite3")).unwrap();
        // c1：12/01 の朝会の発言を 12/03 に投稿 ／ c2：12/02 の発言を 12/02 に投稿
        db.apply(&[comment("c1", "2026-12-01", 3_000, "ログインでエラー", 1), comment("c2", "2026-12-02", 2_000, "エラーは直りました", 1)], &assets).unwrap();

        fn ids_of(db: &Db, q: CommentQuery) -> Value {
            db.search_comments(&q).unwrap()["ids"].clone()
        }
        let by_meeting = ids_of(&db, CommentQuery { q: Some("エラー".into()), sort: Some("asc".into()), ..Default::default() });
        assert_eq!(by_meeting, json!(["c1", "c2"]));
        let by_posted = ids_of(&db, CommentQuery { q: Some("えらー".into()), field: Some("posted".into()), sort: Some("asc".into()), ..Default::default() });
        assert_eq!(by_posted, json!(["c2", "c1"]));
        let range = ids_of(&db, CommentQuery { field: Some("posted".into()), posted_from: Some(2_500), ..Default::default() });
        assert_eq!(range, json!(["c1"]));
        let fts = ids_of(&db, CommentQuery { q: Some("直りました".into()), ..Default::default() });
        assert_eq!(fts, json!(["c2"]));

        // 古い版での上書きは競合として返る
        let r = db.apply(&[comment("c1", "2026-12-01", 3_000, "古い", 1)], &assets).unwrap();
        assert_eq!((r.applied.len(), r.conflicts.len()), (0, 1));
        // 削除すると検索にも出ない
        db.apply(&[json!({ "col": "comments", "op": "del", "id": "c2" })], &assets).unwrap();
        assert_eq!(ids_of(&db, CommentQuery { q: Some("エラー".into()), ..Default::default() }), json!(["c1"]));
        let _ = std::fs::remove_dir_all(dir);
    }
}
