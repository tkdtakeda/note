/* =====================================================================
   store.js — データの置き場（Store）・保存先（Repository）・同期（Realtime）
   ・状態は Store 1 か所でまとめて管理し、変更は 'data:change' で通知する。
   ・保存先は差し替え可能（今：IndexedDB ／ 将来：REST API）。
   ・同期は差し替え可能（今：同じ PC のタブ間 BroadcastChannel ／ 将来：WebSocket）。
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const COLS = ['members', 'topics', 'comments', 'homeworks', 'attendance', 'assets'];

  // ── 保存先：メモリ（IndexedDB が使えないときの代わり） ──────────────
  class MemoryAdapter {
    get label() { return 'このタブのメモリ（閉じると消えます）'; }
    async init() {}
    async loadAll() { return {}; }
    async bulk() {}
  }

  // ── 保存先：IndexedDB（画像やスライドが多いので localStorage は使わない） ──
  class IdbAdapter {
    constructor(name) { this.name = name; this.db = null; }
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
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error || new Error('保存が中断されました'));
      });
    }
  }

  // ── Store ───────────────────────────────────────────────
  class Store {
    constructor(bus) {
      this.bus = bus;
      this.data = {};
      COLS.forEach((c) => { this.data[c] = new Map(); });
      this.adapter = null;
      this.pending = 0;
      this.lastSavedAt = null;
    }
    async init() {
      try {
        this.adapter = new IdbAdapter('asa-note');
        await this.adapter.init();
      } catch (e) {
        console.warn(e);
        this.adapter = new MemoryAdapter();
        this.bus.emit('sync:status', { state: 'error', text: '保存できません：このブラウザでは保存先を開けませんでした。閉じると消えます。' });
      }
      const all = await this.adapter.loadAll();
      COLS.forEach((c) => (all[c] || []).forEach((e) => this.data[c].set(e.id, e)));
      this.bus.emit('sync:status', { state: 'saved', at: null });
    }

    all(col) { return Array.from(this.data[col].values()); }
    get(col, id) { return id == null ? undefined : this.data[col].get(id); }
    count(col) { return this.data[col].size; }

    /**
     * 変更をまとめて反映する。
     * origin: 'local'（この画面の操作）| 'remote'（ほかの人・タブから届いた変更）
     */
    commit(ops, opt) {
      const o = Object.assign({ origin: 'local' }, opt);
      if (!ops.length) return;
      const now = Date.now();
      const user = MN.ui ? MN.ui.state.userId : null;
      const applied = [];
      for (const op of ops) {
        const map = this.data[op.col];
        if (op.op === 'put') {
          const prev = map.get(op.entity.id);
          let ent = op.entity;
          if (o.origin === 'local') {
            ent = Object.assign({}, ent, {
              createdAt: ent.createdAt || (prev && prev.createdAt) || now,
              createdBy: ent.createdBy || (prev && prev.createdBy) || user,
              updatedAt: now,
              updatedBy: user,
              version: ((prev && prev.version) || 0) + 1,
            });
          } else if (prev && (prev.version || 0) > (ent.version || 0)) {
            continue; // 古い変更は捨てる（将来は CRDT で統合）
          }
          map.set(ent.id, ent);
          applied.push({ col: op.col, op: 'put', entity: ent, prev });
        } else {
          const prev = map.get(op.id);
          if (!prev) continue;
          map.delete(op.id);
          applied.push({ col: op.col, op: 'del', id: op.id, prev });
        }
      }
      if (!applied.length) return;
      if (o.origin === 'local') this.persist(applied);
      this.bus.emit('data:change', { ops: applied, origin: o.origin, reason: o.reason });
      if (o.origin === 'local' && MN.realtime) MN.realtime.broadcast(applied.map((a) => (a.op === 'put' ? { col: a.col, op: 'put', entity: a.entity } : { col: a.col, op: 'del', id: a.id })));
      return applied;
    }
    put(col, entity, opt) { return this.commit([{ col, op: 'put', entity }], opt); }
    patch(col, id, patch, opt) {
      const prev = this.get(col, id);
      if (!prev) return;
      return this.put(col, Object.assign(U.clone(prev), patch), opt);
    }
    del(col, id, opt) { return this.commit([{ col, op: 'del', id }], opt); }

    persist(applied) {
      this.pending++;
      this.bus.emit('sync:status', { state: 'saving' });
      this.adapter.bulk(applied.map((a) => (a.op === 'put' ? { col: a.col, op: 'put', entity: a.entity } : { col: a.col, op: 'del', id: a.id })))
        .then(() => {
          this.pending--;
          this.lastSavedAt = Date.now();
          if (!this.pending) this.bus.emit('sync:status', { state: 'saved', at: this.lastSavedAt });
        })
        .catch((e) => {
          this.pending--;
          console.error(e);
          const quota = e && /quota/i.test(e.name + e.message);
          this.bus.emit('sync:status', { state: 'error', text: quota ? '保存できません：ブラウザの保存容量の上限に達しました。不要な画像やスライドを消してください。' : '保存に失敗しました：' + (e && e.message) });
        });
    }

    /** 1 件の削除を「元に戻す」付きで行うための控え（関連データも含める） */
    snapshot(col, ids) { return ids.map((id) => this.get(col, id)).filter(Boolean).map((e) => ({ col, op: 'put', entity: U.clone(e) })); }
    restore(ops) { this.commit(ops.map((o) => ({ col: o.col, op: 'put', entity: Object.assign({}, o.entity, { version: (o.entity.version || 0) + 1 }) }))); }
  }

  MN.store = new Store(MN.bus);

  // ── 問い合わせ（画面から使う読み取り専用の関数） ──────────────────────
  const S = MN.store;
  MN.q = {
    members(opt) {
      const list = S.all('members').sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name, 'ja'));
      return opt && opt.activeOnly ? list.filter((m) => m.active !== false) : list;
    },
    member(id) { return S.get('members', id); },
    memberIndex(id) { return MN.q.members().findIndex((m) => m.id === id); },

    /** その日に起票した話題と、前日以前から続いている話題 */
    topicsForDate(date) {
      const today = [], continuing = [];
      for (const t of S.all('topics')) {
        if (t.date === date) today.push(t);
        else if (t.date < date && (t.status === 'open' || (t.closedDate && t.closedDate >= date))) continuing.push(t);
      }
      today.sort((a, b) => (a.order || a.createdAt || 0) - (b.order || b.createdAt || 0));
      continuing.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      return { today, continuing };
    },
    commentsOf(topicId) { return S.all('comments').filter((c) => c.topicId === topicId).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0))); },
    homeworksOf(topicId) { return S.all('homeworks').filter((h) => h.topicId === topicId).sort((a, b) => (a.done - b.done) || ((a.due || '9999') < (b.due || '9999') ? -1 : 1) || (a.createdAt || 0) - (b.createdAt || 0)); },
    attendance(date) { return S.get('attendance', date) || { id: date, date, absentIds: [] }; },
    topicStats(t, date) {
      const hw = MN.q.homeworksOf(t.id);
      const cm = S.all('comments').filter((c) => c.topicId === t.id && c.kind !== 'event');
      return {
        hwOpen: hw.filter((h) => !h.done).length,
        hwTotal: hw.length,
        comments: cm.length,
        commentsOn: cm.filter((c) => c.date === date).length,
        day: U.diffDays(t.date, date) + 1,
      };
    },
    /** 日付ごとの話題数（カレンダーの印） */
    dateCounts() {
      const m = new Map();
      for (const t of S.all('topics')) m.set(t.date, (m.get(t.date) || 0) + 1);
      return m;
    },
    openHomeworkCount(userId) { return S.all('homeworks').filter((h) => !h.done && (!userId || h.assigneeId === userId)).length; },
    sampleCount() { let n = 0; for (const c of COLS) for (const e of S.data[c].values()) if (e.isSample) n++; return n; },
    hasAnyData() { return S.count('members') + S.count('topics') > 0; },
  };

  // ── 画面の状態（ブラウザに自動保存して次回に戻す：基本設計 8） ───────────
  const UI_KEY = 'asa-note-ui';
  const defaults = { date: U.todayISO(), topicId: null, userId: null, density: 'standard', panel: null, threadOpen: true, listOpen: true, skipWeekend: true };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); } catch (e) { saved = {}; }
  MN.ui = {
    state: Object.assign({}, defaults, saved, { date: U.todayISO() }), // 開いたときは今日を表示する
    set(key, value) {
      if (this.state[key] === value) return;
      this.state[key] = value;
      try { localStorage.setItem(UI_KEY, JSON.stringify(this.state)); } catch (e) { /* 保存できなくても動作は続ける */ }
      MN.bus.emit('ui:change', { key, value });
    },
    me() { return MN.q.member(this.state.userId); },
  };

  // ── 同期（リアルタイム）：今は同じ PC の別タブ同士。将来は WebSocket に差し替え ──
  class Realtime {
    constructor(bus) {
      this.bus = bus;
      this.clientId = U.uid('cl');
      this.peers = new Map(); // clientId → {userId, topicId, at, typing}
      this.channel = null;
      try {
        this.channel = new BroadcastChannel('asa-note-rt');
        this.channel.onmessage = (ev) => this.receive(ev.data);
      } catch (e) { this.channel = null; }
      setInterval(() => { this.announce(); this.prune(); }, 4000);
      bus.on('ui:change', (e) => { if (e.key === 'topicId' || e.key === 'userId') this.announce(); });
    }
    get mode() { return this.channel ? 'tab' : 'none'; }
    send(msg) { if (this.channel) try { this.channel.postMessage(Object.assign({ from: this.clientId }, msg)); } catch (e) { /* 送れなくても続ける */ } }
    broadcast(ops) {
      // 画像など大きなデータもそのまま送る（同じ PC 内のため）。サーバー版では差分だけを送る。
      this.send({ type: 'ops', ops });
    }
    announce(typing) { this.send({ type: 'presence', userId: MN.ui.state.userId, topicId: MN.ui.state.topicId, typing: !!typing }); }
    receive(msg) {
      if (!msg || msg.from === this.clientId) return;
      if (msg.type === 'ops') MN.store.commit(msg.ops, { origin: 'remote' });
      if (msg.type === 'presence') {
        this.peers.set(msg.from, { userId: msg.userId, topicId: msg.topicId, typing: msg.typing, at: Date.now() });
        this.bus.emit('presence:change');
      }
      if (msg.type === 'bye') { this.peers.delete(msg.from); this.bus.emit('presence:change'); }
    }
    prune() {
      let changed = false;
      const now = Date.now();
      for (const [k, p] of this.peers) if (!p.simulated && now - p.at > 12000) { this.peers.delete(k); changed = true; }
      if (changed) this.bus.emit('presence:change');
    }
    /** その話題をいま見ている、ほかの人（重複は除く） */
    viewersOf(topicId) {
      const ids = new Map();
      for (const p of this.peers.values()) if (p.userId && (!topicId || p.topicId === topicId) && p.userId !== MN.ui.state.userId) ids.set(p.userId, p);
      return Array.from(ids.entries()).map(([userId, p]) => ({ userId, typing: p.typing, topicId: p.topicId }));
    }
    /** 体験用：ほかの人が同じ話題を見ている・書いている状態をつくる */
    simulate(userId, topicId, opt) {
      const key = 'sim_' + userId;
      this.peers.set(key, { userId, topicId, typing: !!(opt && opt.typing), at: Date.now(), simulated: true });
      this.bus.emit('presence:change');
      return () => { this.peers.delete(key); this.bus.emit('presence:change'); };
    }
  }
  MN.realtime = new Realtime(MN.bus);
  window.addEventListener('beforeunload', () => MN.realtime.send({ type: 'bye' }));
})();
