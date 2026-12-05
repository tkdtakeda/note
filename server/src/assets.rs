//! 画像・スライドの保存（`data/assets/` フォルダ）
//!
//! 画面からは data URL のまま届くので、ここでファイルに書き出し、
//! データには `url`（/api/assets/<ファイル名>）だけを残す。
//! 消したファイルはすぐには消さず `.trash` に移す（画面の［元に戻す］で戻せるように）。
//! `.trash` の中で 7 日たったものは、起動時に片付ける。

use base64::Engine;
use serde_json::{Map, Value};
use std::path::PathBuf;

pub struct AssetStore {
    dir: PathBuf,
}

impl AssetStore {
    pub fn new(dir: PathBuf) -> Self {
        let s = Self { dir };
        let _ = std::fs::create_dir_all(s.trash());
        s.purge_trash(std::time::Duration::from_secs(7 * 24 * 3600));
        s
    }

    fn trash(&self) -> PathBuf {
        self.dir.join(".trash")
    }

    fn purge_trash(&self, older_than: std::time::Duration) {
        let Ok(rd) = std::fs::read_dir(self.trash()) else { return };
        for f in rd.flatten() {
            let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map_or(false, |age| age > older_than);
            if old {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }

    /// data URL を持つ asset をファイルに書き出し、url に置き換える
    pub fn absorb(&self, entity: Value) -> Result<Value, String> {
        let Value::Object(mut obj) = entity else { return Err("asset の形が正しくありません".into()) };
        let Some(data_url) = obj.get("dataUrl").and_then(Value::as_str).map(str::to_owned) else {
            // すでに url 形式。消したあとに［元に戻す］されたときは、ごみ箱から戻す
            if let Some(name) = obj.get("url").and_then(Value::as_str).and_then(|u| u.strip_prefix("/api/assets/")) {
                if let Some(p) = self.path_for(name) {
                    let t = self.trash().join(name);
                    if !p.exists() && t.exists() {
                        let _ = std::fs::rename(t, p);
                    }
                }
            }
            return Ok(Value::Object(obj));
        };
        let id = obj.get("id").and_then(Value::as_str).unwrap_or_default().to_owned();
        if !is_safe_name(&id) {
            return Err(format!("asset の id に使えない文字があります：{id}"));
        }
        let (mime, bytes) = decode_data_url(&data_url)?;
        let file = format!("{id}.{}", ext_for(&mime));
        std::fs::write(self.dir.join(&file), &bytes).map_err(|e| format!("画像を保存できません：{e}"))?;
        obj.remove("dataUrl");
        set(&mut obj, "url", Value::String(format!("/api/assets/{file}")));
        set(&mut obj, "mime", Value::String(mime));
        set(&mut obj, "size", Value::from(bytes.len()));
        Ok(Value::Object(obj))
    }

    /// asset を消したときに、ファイルをごみ箱へ移す（無くても失敗にしない）
    pub fn remove(&self, entity: &Value) {
        if let Some(name) = entity.get("url").and_then(Value::as_str).and_then(|u| u.strip_prefix("/api/assets/")) {
            if let Some(p) = self.path_for(name) {
                let _ = std::fs::rename(p, self.trash().join(name));
            }
        }
    }

    /// 配信してよいファイルの場所（フォルダの外を指す名前は拒む）
    pub fn path_for(&self, name: &str) -> Option<PathBuf> {
        if is_safe_name(name) && !name.starts_with('.') {
            Some(self.dir.join(name))
        } else {
            None
        }
    }
}

fn set(obj: &mut Map<String, Value>, k: &str, v: Value) {
    obj.insert(k.to_owned(), v);
}

fn is_safe_name(s: &str) -> bool {
    !s.is_empty() && !s.contains("..") && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

/// data:<mime>[;charset=…][;base64],<中身>
fn decode_data_url(s: &str) -> Result<(String, Vec<u8>), String> {
    let rest = s.strip_prefix("data:").ok_or("data URL ではありません")?;
    let (meta, payload) = rest.split_once(',').ok_or("data URL の形が正しくありません")?;
    let mut parts = meta.split(';');
    let mime = parts.next().filter(|m| !m.is_empty()).unwrap_or("application/octet-stream").to_owned();
    let is_b64 = meta.split(';').any(|p| p.eq_ignore_ascii_case("base64"));
    let bytes = if is_b64 {
        base64::engine::general_purpose::STANDARD
            .decode(payload.trim())
            .map_err(|e| format!("画像のデータを読めません：{e}"))?
    } else {
        percent_encoding::percent_decode_str(payload).collect()
    };
    Ok((mime, bytes))
}

fn ext_for(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "image/bmp" => "bmp",
        _ => "bin",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_base64_and_percent() {
        let (m, b) = decode_data_url("data:image/png;base64,aGVsbG8=").unwrap();
        assert_eq!((m.as_str(), b.as_slice()), ("image/png", &b"hello"[..]));
        let (m, b) = decode_data_url("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E").unwrap();
        assert_eq!((m.as_str(), b.as_slice()), ("image/svg+xml", &b"<svg/>"[..]));
    }

    #[test]
    fn remove_then_restore() {
        let dir = std::env::temp_dir().join(format!("asa-note-assets-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let s = AssetStore::new(dir.clone());
        let ent = s.absorb(serde_json::json!({ "id": "as_1", "dataUrl": "data:image/png;base64,aGVsbG8=" })).unwrap();
        assert_eq!(ent["url"], "/api/assets/as_1.png");
        s.remove(&ent);
        assert!(!dir.join("as_1.png").exists());
        s.absorb(ent).unwrap(); // ［元に戻す］
        assert!(dir.join("as_1.png").exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_unsafe_names() {
        let s = AssetStore::new(PathBuf::from("x"));
        assert!(s.path_for("../secret").is_none());
        assert!(s.path_for("a/b.png").is_none());
        assert!(s.path_for("as_1.png").is_some());
    }
}
