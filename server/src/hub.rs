//! リアルタイム同期の中継（WebSocket の接続どうしをつなぐ）
//!
//! - 保存できた変更（ops）を全員に配る
//! - 「誰がどの話題を見ているか」（presence）を中継し、新しく来た人には今の状態を渡す

use std::collections::HashMap;
use std::sync::Mutex;
use tokio::sync::broadcast;

pub struct Hub {
    tx: broadcast::Sender<String>,
    presence: Mutex<HashMap<String, String>>, // clientId → 最後の presence（JSON 文字列）
}

impl Hub {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(1024);
        Self { tx, presence: Mutex::new(HashMap::new()) }
    }

    pub fn send(&self, msg: String) {
        let _ = self.tx.send(msg); // 誰も接続していないときは捨てる
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.tx.subscribe()
    }

    pub fn set_presence(&self, client: &str, msg: String) {
        if let Ok(mut p) = self.presence.lock() {
            p.insert(client.to_owned(), msg);
        }
    }

    pub fn remove_presence(&self, client: &str) {
        if let Ok(mut p) = self.presence.lock() {
            p.remove(client);
        }
    }

    pub fn presences(&self) -> Vec<String> {
        self.presence.lock().map(|p| p.values().cloned().collect()).unwrap_or_default()
    }

    pub fn clients(&self) -> usize {
        self.tx.receiver_count()
    }
}
