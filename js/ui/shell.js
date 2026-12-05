/* =====================================================================
   shell.js — 外枠：上部バー（日付・主要動作・同期状態）、機能アイコン列、
   脇のパネルの開け閉め、全体のキーボード操作
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;

  // ── 日付の移動 ───────────────────────────────────────────
  MN.nav = {
    /** 日付を変える。話題の選択はその日の先頭に合わせる */
    goDate(date, opt) {
      MN.ui.set('date', date);
      const { today, continuing } = MN.q.topicsForDate(date);
      const keep = opt && opt.topicId;
      const all = today.concat(continuing);
      if (keep) MN.ui.set('topicId', keep);
      else if (!all.some((t) => t.id === MN.ui.state.topicId)) MN.ui.set('topicId', all.length ? all[0].id : null);
    },
    step(dir) {
      let d = MN.ui.state.date;
      do { d = U.addDays(d, dir); } while (MN.ui.state.skipWeekend && U.isWeekend(d));
      MN.nav.goDate(d);
    },
    openTopic(topicId) {
      const t = MN.store.get('topics', topicId);
      if (!t) return;
      const { today, continuing } = MN.q.topicsForDate(MN.ui.state.date);
      const visible = today.concat(continuing).some((x) => x.id === topicId);
      if (!visible) MN.ui.set('date', t.date);
      MN.ui.set('topicId', topicId);
      if (!MN.ui.state.listOpen) MN.ui.set('listOpen', true);
    },
  };

  // ── 主要動作（CTA）：位置は固定、状態でラベルだけ変える（基本設計 1-2） ───────
  MN.cta = {
    state() {
      if (!MN.q.members().length) return { label: 'メンバーを登録する', icon: 'fa-user-plus', run: () => MN.panels.open('members') };
      if (!MN.ui.me()) return { label: '自分を選ぶ', icon: 'fa-user-check', run: () => MN.panels.open('settings') };
      return { label: '話題を追加', icon: 'fa-plus', kbd: 'Alt+N', run: () => MN.topics.create() };
    },
  };

  // ── 脇のパネルの開け閉め ─────────────────────────────────────
  let side, rail, active = null;
  let autoHid = false; // パネルのために一時的にスレッドを閉じたか
  MN.panels = {
    open(id) {
      const def = MN.registries.panels.get(id);
      if (!def) return;
      if (active && active.id === id) { const f = side.querySelector('input, button:not(.side-close)'); if (f) f.focus(); return; }
      MN.panels.close(true);
      side.hidden = false;
      side.dataset.wide = String(!!def.wide);
      const body = h('div', { class: 'side-body scroll' });
      U.fill(side, 
        h('div', { class: 'side-head' }, U.icon(def.icon), h('span', { class: 'grow', text: def.title || def.label }),
          h('button', { class: 'btn btn-sm btn-icon btn-ghost side-close', title: '閉じる (Esc)', 'aria-label': '閉じる', on: { click: () => MN.panels.close() } }, U.icon('fa-xmark'))),
        body
      );
      if (window.innerWidth < 1600 && MN.ui.state.threadOpen) { autoHid = true; MN.ui.set('threadOpen', false); }
      const inst = def.render(body) || {};
      active = { id, def, inst };
      MN.ui.set('panel', id);
      paintRail();
      if (inst.focus) inst.focus(); // すぐ入力できるように（描画は同期で終わっている）
    },
    close(silent) {
      if (!active) return;
      if (active.inst.destroy) active.inst.destroy();
      active = null;
      side.hidden = true;
      U.clear(side);
      if (!silent) MN.ui.set('panel', null);
      if (autoHid && !silent) { autoHid = false; MN.ui.set('threadOpen', true); }
      paintRail();
    },
    toggle(id) { if (active && active.id === id) MN.panels.close(); else MN.panels.open(id); },
    current() { return active ? active.id : null; },
  };

  function paintRail() {
    U.clear(rail);
    const list = MN.registries.panels.list();
    let lastGroup = null;
    list.forEach((p) => {
      if (lastGroup && p.group !== lastGroup) rail.append(p.group === 'util' ? h('div', { class: 'rail-grow' }) : h('div', { class: 'rail-sep' }));
      lastGroup = p.group;
      const badge = p.badge ? p.badge() : null;
      rail.append(h('button', {
        class: 'rail-btn', 'aria-pressed': String(!!(active && active.id === p.id)),
        title: p.label + (p.kbd ? ' (' + p.kbd + ')' : '') + (p.hint ? '：' + p.hint : ''),
        on: { click: () => MN.panels.toggle(p.id) },
      }, U.icon(p.icon), h('span', { text: p.label }), badge ? h('span', { class: 'rail-badge', text: String(badge) }) : null));
    });
  }

  // ── 上部バー ─────────────────────────────────────────────
  let els = {};
  function buildTopbar(root) {
    els.dateLabel = h('button', { class: 'datenav-label', title: '日付を選ぶ（年月日を入力できます）', on: { click: openDateJump } });
    els.todayBtn = h('button', { class: 'btn btn-sm', title: '今日へ (Alt+Home)', on: { click: () => MN.nav.goDate(U.todayISO()) } }, '今日');
    els.presence = h('div', { class: 'presence' });
    els.sync = h('div', { class: 'sync', 'aria-live': 'polite' });
    els.me = h('button', { class: 'btn btn-ghost', title: '操作する人（体験用の切り替え）', on: { click: openMe } });
    els.cta = h('button', { class: 'btn btn-primary', id: 'cta' });
    U.fill(root, 
      h('div', { class: 'brand', title: '朝会ノート' }, U.icon('fa-sun')),
      h('div', { class: 'brand-name', text: '朝会ノート' }),
      h('div', { class: 'datenav' },
        h('button', { class: 'btn btn-sm btn-icon', title: '前の日 (Alt+←)', 'aria-label': '前の日', on: { click: () => MN.nav.step(-1) } }, U.icon('fa-chevron-left')),
        els.dateLabel,
        h('button', { class: 'btn btn-sm btn-icon', title: '次の日 (Alt+→)', 'aria-label': '次の日', on: { click: () => MN.nav.step(1) } }, U.icon('fa-chevron-right')),
        els.todayBtn),
      h('div', { class: 'topbar-spacer' }),
      els.presence, els.sync, els.me, els.cta
    );
    els.cta.addEventListener('click', () => MN.cta.state().run());
  }

  function paintTopbar() {
    const d = MN.ui.state.date;
    U.fill(els.dateLabel, U.icon('fa-calendar-day'), U.fmtDateLong(d), h('span', { class: 'chip', text: U.relDay(d) }));
    els.todayBtn.disabled = d === U.todayISO();
    const me = MN.ui.me();
    U.fill(els.me, me ? MN.avatar(me, { size: 'sm' }) : U.icon('fa-user'), h('span', { text: me ? me.name : '自分を選ぶ' }), U.icon('fa-caret-down'));
    const c = MN.cta.state();
    U.fill(els.cta, U.icon(c.icon), c.label);
    els.cta.title = c.label + (c.kbd ? ' (' + c.kbd + ')' : '');
    paintPresence();
  }

  function paintPresence() {
    const viewers = MN.realtime.viewersOf(null);
    U.clear(els.presence);
    if (!viewers.length) return;
    const stack = h('span', { class: 'avatar-stack' }, viewers.slice(0, 5).map((v) => MN.avatar(v.userId, { size: 'sm', live: true, title: '接続中' })));
    els.presence.append(stack, h('span', { text: '接続中 ' + viewers.length + '人' }));
    els.presence.title = viewers.map((v) => (MN.q.member(v.userId) || {}).name).join('、') + ' が接続中';
  }

  function paintSync(s) {
    els.sync.dataset.state = s.state;
    U.clear(els.sync);
    if (s.state === 'saving') els.sync.append(U.icon('fa-rotate'), '保存中…');
    else if (s.state === 'offline') { els.sync.append(U.icon('fa-plug-circle-xmark'), '再接続中…'); els.sync.title = 'サーバーとの同期が切れています。' + Math.round((s.retryIn || 0) / 1000) + ' 秒後につなぎ直します（保存はできます）'; }
    else if (s.state === 'error') { els.sync.append(U.icon('fa-triangle-exclamation'), '保存できません'); els.sync.title = s.text || ''; MN.toast.show({ text: s.text || '保存できません', kind: 'error', duration: 8000 }); }
    else { els.sync.append(U.icon('fa-cloud', ''), s.at ? '保存済み ' + U.fmtTime(s.at) : '保存済み'); els.sync.title = '保存先：' + (MN.store.adapter ? MN.store.adapter.label : '') + '／同期：' + MN.realtime.describe(); }
    if (s.state !== 'saving' && s.state !== 'offline' && MN.store.mode === 'server') els.sync.prepend(U.icon('fa-server'), ' ');
  }

  function openDateJump() {
    const df = MN.dateField({
      value: MN.ui.state.date, label: '移動する日付',
      onComplete: (v) => { if (v) { MN.nav.goDate(v); MN.popover.close(); } },
    });
    const box = h('div', { class: 'datejump', 'data-flow': '' },
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: '移動する日付（年 4 桁・月日 2 桁で次へ）' }), df),
      h('div', { class: 'datejump-quick' },
        ['今日', '前の営業日', '次の営業日'].map((label, i) => h('button', { class: 'btn btn-sm', on: { click: () => { MN.popover.close(); if (i === 0) MN.nav.goDate(U.todayISO()); else MN.nav.step(i === 1 ? -1 : 1); } } }, label))),
      h('div', { class: 'hint', text: 'カレンダーで選ぶときは左の［カレンダー］を開きます。' })
    );
    MN.popover.open(els.dateLabel, box, { focus: false, width: 300 });
    setTimeout(() => df.focusFirst(), 0);
  }

  function openMe() {
    const list = h('div', { class: 'menu' },
      h('div', { class: 'hint', style: { padding: '0 8px 6px' }, text: '体験用：誰として操作するかを切り替えます（サーバー版ではログインに置き換えます）。' }),
      MN.q.members({ activeOnly: true }).map((m) => h('button', {
        class: 'menu-item', 'aria-selected': String(m.id === MN.ui.state.userId),
        on: { click: () => { MN.ui.set('userId', m.id); MN.popover.close(); MN.toast.show({ text: m.name + ' として操作します', kind: 'info' }); } },
      }, MN.avatar(m, { size: 'sm' }), h('span', { text: m.name }), m.id === MN.ui.state.userId ? U.icon('fa-check') : null)));
    if (!MN.q.members().length) list.append(h('div', { class: 'empty empty-sm', text: 'メンバーがまだいません。［メンバー］から登録してください。' }));
    MN.popover.open(els.me, list, { align: 'right', width: 260 });
  }

  // ── キーボード（基本設計 1-16） ───────────────────────────────
  function onKey(e) {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); MN.nav.step(-1); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); MN.nav.step(1); }
    else if (e.altKey && e.key === 'Home') { e.preventDefault(); MN.nav.goDate(U.todayISO()); }
    else if (e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); MN.cta.state().run(); }
    else if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); MN.panels.open('search'); }
    else if (e.key === 'Escape' && !MN.popover.isOpen() && active && side.contains(document.activeElement)) { MN.panels.close(); }
    else if (!typing && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.closest && e.target.closest('#daylist')) { e.preventDefault(); MN.daylist.move(e.key === 'ArrowDown' ? 1 : -1); }
  }

  // ── 起動 ───────────────────────────────────────────────
  MN.shell = {
    init() {
      side = document.getElementById('side');
      rail = document.getElementById('rail');
      buildTopbar(document.getElementById('topbar'));
      paintTopbar();
      paintRail();
      MN.bus.on('ui:change', (e) => { if (['date', 'userId'].includes(e.key)) paintTopbar(); });
      MN.bus.on('data:change', (e) => {
        if (e.ops.some((o) => o.col === 'members')) paintTopbar();
        if (e.ops.some((o) => o.col === 'homeworks' || o.col === 'members' || o.col === 'topics')) paintRail();
      });
      MN.bus.on('presence:change', paintPresence);
      MN.bus.on('ui:change', (e) => { if (e.key === 'threadOpen' && e.value) autoHid = false; });
      MN.bus.on('sync:status', paintSync);
      MN.bus.on('realtime:status', (e) => paintSync(e.state === 'offline' ? e : { state: 'saved', at: MN.store.lastSavedAt }));
      MN.bus.on('sync:conflict', (list) => MN.toast.show({ text: 'ほかの人の変更と重なったため、' + list.length + ' 件を最新の内容に置き換えました', kind: 'warn', duration: 7000 }));
      paintSync({ state: 'saved', at: MN.store.lastSavedAt });
      document.addEventListener('keydown', onKey);
      document.documentElement.dataset.density = MN.ui.state.density;
      MN.bus.on('ui:change', (e) => { if (e.key === 'density') document.documentElement.dataset.density = e.value; });
      // ページの外へ落としたファイルでブラウザが開いてしまわないようにする
      window.addEventListener('dragover', (e) => e.preventDefault());
      window.addEventListener('drop', (e) => e.preventDefault());
    },
    repaint() { paintTopbar(); paintRail(); },
  };
})();
