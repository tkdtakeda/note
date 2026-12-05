/* =====================================================================
   store.js — データの置き場（Store）・問い合わせ（q）・画面の状態（ui）
   ・状態は Store 1 か所でまとめて管理し、変更は 'data:change' で通知する。
   ・保存先は adapters.js（サーバー＝SQLite3 ／ このブラウザ＝IndexedDB）から選ぶ。
   ・同期は realtime.js（サーバー＝WebSocket ／ 別タブ＝BroadcastChannel）。
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const COLS = MN.COLS;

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
      const { adapter, error } = await MN.adapters.choose();
      this.adapter = adapter;
      const all = await this.adapter.loadAll();
      COLS.forEach((c) => (all[c] || []).forEach((e) => this.data[c].set(e.id, e)));
      MN.realtime.start(this.mode);
      this.bus.emit('sync:status', error ? { state: 'error', text: error } : { state: 'saved', at: null });
    }
    /** 'server'（サーバー＝SQLite3）| 'local'（このブラウザ）| 'memory' */
    get mode() { return this.adapter ? this.adapter.mode : 'memory'; }

    /** 保存先の最新に合わせ直す（通信が切れていたあとなど） */
    async resync() {
      if (this.mode !== 'server') return;
      try {
        const all = await this.adapter.loadAll();
        const ops = [];
        COLS.forEach((c) => {
          const seen = new Set();
          (all[c] || []).forEach((e) => {
            seen.add(e.id);
            const cur = this.get(c, e.id);
            if (!cur || cur.version !== e.version) ops.push({ col: c, op: 'put', entity: e });
          });
          this.all(c).forEach((e) => { if (!seen.has(e.id)) ops.push({ col: c, op: 'del', id: e.id }); });
        });
        if (ops.length) this.commit(ops, { origin: 'remote', force: true, reason: 'resync' });
        this.bus.emit('sync:status', { state: 'saved', at: Date.now() });
      } catch (e) { this.bus.emit('sync:status', { state: 'error', text: '最新の内容を読み込めませんでした：' + e.message }); }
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
          } else if (!o.force && prev && (prev.version || 0) > (ent.version || 0)) {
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
        .then((res) => {
          this.pending--;
          this.lastSavedAt = Date.now();
          this.absorbServerResult(res);
          if (!this.pending) this.bus.emit('sync:status', { state: 'saved', at: this.lastSavedAt });
        })
        .catch((e) => {
          this.pending--;
          console.error(e);
          const quota = e && /quota/i.test(e.name + e.message);
          this.bus.emit('sync:status', { state: 'error', text: quota ? '保存できません：ブラウザの保存容量の上限に達しました。不要な画像やスライドを消してください。' : '保存に失敗しました：' + (e && e.message) });
        });
    }

    /**
     * サーバーの返事を取り込む
     * ・conflicts：ほかの人が先に変えていた → サーバーの最新に置き換えて知らせる
     * ・assets：サーバーがファイルに保存した形（url）に置き換え、画面のメモリを軽くする
     */
    absorbServerResult(res) {
      if (!res || this.mode !== 'server') return;
      const fix = (res.applied || []).filter((o) => o.col === 'assets' && o.op === 'put');
      if (fix.length) this.commit(fix, { origin: 'remote', force: true, reason: 'asset' });
      const conflicts = res.conflicts || [];
      if (conflicts.length) {
        this.commit(conflicts, { origin: 'remote', force: true, reason: 'conflict' });
        this.bus.emit('sync:conflict', conflicts);
      }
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

})();
