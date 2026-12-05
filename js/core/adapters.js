/* =====================================================================
   adapters.js — 保存先（Repository）の差し替え部品
   どれも同じ形：init() / loadAll() / bulk(ops) → {applied, conflicts}
   ・ServerAdapter：Rust サーバー（SQLite3）。http(s) で開いたときに使う
   ・IdbAdapter   ：このブラウザの IndexedDB。index.html をダブルクリックで開いたときに使う
   ・MemoryAdapter：どちらも使えないとき（閉じると消える）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const COLS = ['members', 'topics', 'comments', 'homeworks', 'attendance', 'assets'];
  MN.COLS = COLS;

  class MemoryAdapter {
    get mode() { return 'memory'; }
    get label() { return 'このタブのメモリ（閉じると消えます）'; }
    async init() {}
    async loadAll() { return {}; }
    async bulk() { return { applied: [], conflicts: [] }; }
  }

  // ── IndexedDB（画像やスライドが多いので localStorage は使わない） ──
  class IdbAdapter {
    constructor(name) { this.name = name; this.db = null; }
    get mode() { return 'local'; }
    get label() { return 'このブラウザ（IndexedDB）'; }
    init() {
      return new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('IndexedDB がありません'));
        const req = indexedDB.open(this.name, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          COLS.forEach((c) => { if (!db.objectStoreNames.contains(c)) db.createObjectStore(c, { keyPath: 'id' }); });
        };
        req.onsuccess = () => { this.db = req.result; res(); };
        req.onerror = () => rej(req.error);
      });
    }
    loadAll() {
      return new Promise((res, rej) => {
        const out = {};
        const tx = this.db.transaction(COLS, 'readonly');
        COLS.forEach((c) => { const r = tx.objectStore(c).getAll(); r.onsuccess = () => { out[c] = r.result; }; });
        tx.oncomplete = () => res(out);
        tx.onerror = () => rej(tx.error);
      });
    }
    /** ops: [{col, op:'put', entity} | {col, op:'del', id}] を 1 つのトランザクションで */
    bulk(ops) {
      return new Promise((res, rej) => {
        const cols = Array.from(new Set(ops.map((o) => o.col)));
        const tx = this.db.transaction(cols, 'readwrite');
        ops.forEach((o) => {
          const st = tx.objectStore(o.col);
          if (o.op === 'put') st.put(o.entity); else st.delete(o.id);
        });
        tx.oncomplete = () => res({ applied: ops, conflicts: [] });
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error || new Error('保存が中断されました'));
      });
    }
  }

  // ── Rust サーバー（SQLite3）。変更の配信はサーバーが WebSocket で行う ──
  class ServerAdapter {
    constructor(base) { this.base = base || ''; this.info = null; }
    get mode() { return 'server'; }
    get label() { return 'サーバー（SQLite3）' + (location.host ? '：' + location.host : ''); }
    async init() {
      const r = await fetch(this.base + '/api/health', { cache: 'no-store' });
      if (!r.ok) throw new Error('サーバーが応答しません（' + r.status + '）');
      this.info = await r.json();
    }
    async loadAll() { return this.json('/api/snapshot'); }
    async bulk(ops) {
      // 送る形をそろえる（Store の内部の印 prev は送らない）
      const body = { clientId: MN.realtime.clientId, ops: ops.map((o) => (o.op === 'put' ? { col: o.col, op: 'put', entity: o.entity } : { col: o.col, op: 'del', id: o.id })) };
      return this.json('/api/ops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    async searchComments(params) { return this.json('/api/comments/search?' + new URLSearchParams(params)); }
    async json(path, init) {
      let r;
      try { r = await fetch(this.base + path, init); } catch (e) { throw new Error('サーバーにつながりません'); }
      if (!r.ok) throw new Error((await r.text()) || 'サーバーでエラーが起きました（' + r.status + '）');
      return r.json();
    }
  }

  /** 開き方に合う保存先を選ぶ。http(s) ならサーバー、file:// ならこのブラウザ */
  MN.adapters = {
    async choose() {
      if (/^https?:$/.test(location.protocol)) {
        const s = new ServerAdapter('');
        try { await s.init(); return { adapter: s }; } catch (e) {
          return { adapter: new MemoryAdapter(), error: 'サーバーにつながりません。変更は保存されません（' + e.message + '）。サーバーが動いているか確認して、読み込み直してください。' };
        }
      }
      const idb = new IdbAdapter('asa-note');
      try { await idb.init(); return { adapter: idb }; } catch (e) {
        return { adapter: new MemoryAdapter(), error: '保存できません：このブラウザでは保存先を開けませんでした。閉じると消えます。' };
      }
    },
  };
})();
