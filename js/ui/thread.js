/* =====================================================================
   thread.js — 右の「宿題・スレッド」
   ・宿題：担当・期限・完了。すべて完了したらクローズを促す
   ・スレッド：日付ごとに区切ったコメント（文字＋画像）と、操作の記録
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const S = MN.store;
  let root, scroller, hwBox, cmBox, composer;
  let topicId = null;
  let pending = []; // 送信前の画像（asset id）
  let hwOpenState = true;

  let focusId = null;
  /** 検索などから、特定のコメントを見せる */
  function applyFocus() {
    if (!focusId || !root) return;
    const el = root.querySelector('.cm[data-id="' + focusId + '"]');
    if (!el) return;
    focusId = null;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('pulse-in');
    MN.flash(el);
  }

  MN.thread = {
    focusComment(id) {
      focusId = id;
      if (!MN.ui.state.threadOpen) MN.ui.set('threadOpen', true);
      setTimeout(applyFocus, 0);
    },
    /** 操作の記録をスレッドに残す（後から経過を確認できるように：基本設計 1-22） */
    logEvent(tid, text) {
      S.put('comments', { id: U.uid('cm'), topicId: tid, date: MN.ui.state.date, authorId: MN.ui.state.userId, kind: 'event', text, assetIds: [] });
    },
  };

  // ── 宿題 ───────────────────────────────────────────────────
  function dueChip(hw) {
    if (!hw.due) return h('span', { class: 'chip', title: '期限なし' }, U.icon('fa-regular fa-calendar'), '期限なし');
    const today = MN.ui.state.date;
    if (!hw.done && hw.due < today) return h('span', { class: 'chip status-danger', title: '期限切れ' }, U.icon('fa-circle-exclamation'), '期限切れ ' + U.fmtDate(hw.due));
    if (!hw.done && hw.due === today) return h('span', { class: 'chip status-open', title: '今日が期限' }, U.icon('fa-hourglass-half'), '今日まで');
    return h('span', { class: 'chip', title: '期限' }, U.icon('fa-regular fa-calendar'), U.fmtDate(hw.due) + 'まで');
  }
  MN.dueChip = dueChip;

  MN.homework = {
    toggle(id) {
      const hw = S.get('homeworks', id);
      if (!hw) return;
      const done = !hw.done;
      S.patch('homeworks', id, { done, doneDate: done ? MN.ui.state.date : null });
      MN.thread.logEvent(hw.topicId, (done ? '宿題を完了：' : '宿題を未完に戻す：') + hw.text);
      const left = MN.q.homeworksOf(hw.topicId).filter((x) => !x.done).length;
      const t = S.get('topics', hw.topicId);
      if (done && !left && t && t.status === 'open') {
        MN.toast.show({ text: 'この話題の宿題がすべて完了しました', kind: 'success', action: { label: '話題をクローズする', fn: () => MN.topics.setStatus(t.id, 'closed') }, duration: 9000 });
      }
    },
    remove(id) {
      const snap = S.snapshot('homeworks', [id]);
      const hw = S.get('homeworks', id);
      S.del('homeworks', id);
      MN.toast.show({ text: '宿題「' + hw.text + '」を削除しました', kind: 'warn', undo: () => S.restore(snap) });
    },
  };

  function hwItem(hw) {
    const textIn = h('input', {
      class: 'hw-text', value: hw.text, 'aria-label': '宿題の内容', 'data-noselect': '',
      on: { change: (e) => { S.patch('homeworks', hw.id, { text: e.target.value.trim() || hw.text }); MN.flash(e.target); }, keydown: (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); } },
    });
    const due = h('button', { class: 'chip-btn', title: '期限を変える', on: { click: () => {
      const df = MN.dateField({ value: hw.due, label: '期限', onComplete: (v) => { if (v !== undefined) { S.patch('homeworks', hw.id, { due: v }); MN.popover.close(); } } });
      MN.popover.open(due, h('div', { class: 'field' }, h('span', { class: 'field-label', text: '期限（年 4 桁・月日 2 桁で次へ）' }), df,
        h('div', { class: 'datejump-quick' },
          h('button', { class: 'btn btn-sm', on: { click: () => { S.patch('homeworks', hw.id, { due: MN.ui.state.date }); MN.popover.close(); } } }, 'この日'),
          h('button', { class: 'btn btn-sm', on: { click: () => { S.patch('homeworks', hw.id, { due: U.addDays(MN.ui.state.date, 1) }); MN.popover.close(); } } }, '翌日'),
          h('button', { class: 'btn btn-sm', on: { click: () => { S.patch('homeworks', hw.id, { due: null }); MN.popover.close(); } } }, '期限なし'))), { focus: false, width: 280 });
      setTimeout(() => df.focusFirst(), 0);
    } } }, dueChip(hw));
    const who = MN.memberPicker({ value: hw.assigneeId, placeholder: '担当', onChange: (id) => S.patch('homeworks', hw.id, { assigneeId: id }) });
    const more = h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '宿題の操作', 'aria-label': '宿題の操作', on: { click: () => MN.menu(more, [{ label: 'この宿題を削除', icon: 'fa-trash-can', danger: true, onClick: () => MN.homework.remove(hw.id) }], { align: 'right' }) } }, U.icon('fa-ellipsis-vertical'));
    return h('div', { class: 'hw' + (hw.done ? ' is-done' : ''), dataset: { id: hw.id } },
      h('button', { class: 'hw-check', role: 'checkbox', 'aria-checked': String(!!hw.done), title: hw.done ? '未完に戻す' : '完了にする', on: { click: () => MN.homework.toggle(hw.id) } },
        U.icon(hw.done ? 'fa-circle-check' : 'fa-regular fa-circle')),
      h('div', { class: 'hw-main' }, textIn, h('div', { class: 'hw-meta' }, who, due, hw.done ? h('span', { class: 'status status-done' }, U.icon('fa-check'), U.fmtDate(hw.doneDate) + ' 完了') : null)),
      more);
  }

  function hwAddForm(t) {
    const text = h('input', { class: 'input input-block', placeholder: '宿題を追加（例：ログを集めて原因を調べる）', 'aria-label': '新しい宿題の内容' });
    const df = MN.dateField({ label: '期限', onComplete: () => addBtn.focus() });
    const who = MN.memberPicker({ value: t.ownerId, placeholder: '担当', onDone: () => df.focusFirst() });
    const addBtn = h('button', { class: 'btn btn-sm btn-primary', 'data-flow-stop': '', on: { click: () => add() } }, U.icon('fa-plus'), '追加');
    const add = () => {
      const v = text.value.trim();
      if (!v) { text.focus(); MN.toast.show({ text: '宿題の内容を入れてください', kind: 'info' }); return; }
      const due = df.getValue();
      if (due === undefined) { df.focusFirst(); MN.toast.show({ text: '期限の日付が正しくありません', kind: 'warn' }); return; }
      const hw = { id: U.uid('hw'), topicId: t.id, text: v, assigneeId: who.getValue(), due: due || null, done: false, doneDate: null, createdDate: MN.ui.state.date };
      S.put('homeworks', hw);
      const name = (MN.q.member(hw.assigneeId) || {}).name;
      MN.thread.logEvent(t.id, '宿題を追加：' + v + (name ? '（担当：' + name + '）' : ''));
      text.value = ''; df.setValue(null);
      setTimeout(() => { MN.flash(hwBox.querySelector('[data-id="' + hw.id + '"]')); const n = root.querySelector('.hw-add input'); if (n) n.focus(); }, 30);
    };
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } });
    return h('div', { class: 'hw-add', 'data-flow': '' }, text,
      h('div', { class: 'hw-add-row' }, who, df, addBtn),
      h('div', { class: 'hint' }, 'Enter で次の欄へ（内容 → 担当 → 期限 → 追加）。', h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'Enter' }), ' ですぐ追加'));
  }

  function renderHomework(t) {
    const list = MN.q.homeworksOf(t.id);
    const open = list.filter((x) => !x.done).length;
    const det = h('details', { class: 'fold th-hw', open: hwOpenState },
      h('summary', {}, U.icon('fa-chevron-right', 'fold-caret'), U.icon('fa-list-check'), h('span', { class: 'grow', text: '宿題' }),
        list.length ? h('span', { class: 'status ' + (open ? 'status-open' : 'status-done') }, U.icon(open ? 'fa-circle-half-stroke' : 'fa-circle-check'), open ? '未完 ' + open + ' / 全 ' + list.length : 'すべて完了') : h('span', { class: 'count', text: 'なし' })),
      h('div', { class: 'hw-list' }, list.length ? list.map(hwItem) : h('div', { class: 'empty empty-sm', text: '宿題はまだありません。下の欄から追加できます。' })),
      hwAddForm(t));
    det.addEventListener('toggle', () => { hwOpenState = det.open; });
    U.fill(hwBox, det);
  }

  // ── スレッド ─────────────────────────────────────────────────
  const postedDay = (c) => (c.createdAt ? U.toISO(new Date(c.createdAt)) : c.date);
  const order = () => MN.ui.state.threadOrder || 'meeting';

  /** コメント日と投稿日が違うとき、もう一方の日付を札で見せる（後から書き足したことが分かる） */
  function otherDateChip(c) {
    const pd = postedDay(c);
    if (pd === c.date) return null;
    return order() === 'posted'
      ? h('span', { class: 'chip cm-other', title: 'コメント日（どの朝会の発言として記録したか）' }, U.icon('fa-calendar-day'), U.fmtDate(c.date) + ' の発言')
      : h('span', { class: 'chip cm-other', title: '投稿日（実際に書き込んだ日時）' }, U.icon('fa-pen'), '投稿 ' + U.fmtDate(pd) + ' ' + U.fmtTime(c.createdAt));
  }

  function commentItem(c) {
    if (c.kind === 'event') {
      return h('div', { class: 'cm-event', dataset: { id: c.id } }, U.icon('fa-clock-rotate-left'),
        h('span', { class: 'grow' }, h('strong', { text: (MN.q.member(c.authorId) || {}).name || '（削除）' }), ' が' + c.text),
        h('span', { class: 'cm-time', text: U.fmtTime(c.createdAt) }));
    }
    const mine = c.authorId === MN.ui.state.userId;
    const more = mine ? h('button', { class: 'btn btn-sm btn-icon btn-ghost cm-more', title: 'コメントの操作', 'aria-label': 'コメントの操作', on: { click: () => MN.menu(more, [
      { label: '編集する', icon: 'fa-pen', onClick: () => editComment(c, el) },
      { label: '削除する', icon: 'fa-trash-can', danger: true, onClick: () => { const snap = S.snapshot('comments', [c.id]); S.del('comments', c.id); MN.toast.show({ text: 'コメントを削除しました', kind: 'warn', undo: () => S.restore(snap) }); } },
    ], { align: 'right' }) } }, U.icon('fa-ellipsis')) : null;
    const el = h('div', { class: 'cm' + (mine ? ' is-mine' : ''), dataset: { id: c.id } },
      MN.avatar(c.authorId),
      h('div', { class: 'cm-main' },
        h('div', { class: 'cm-head' }, h('strong', { text: (MN.q.member(c.authorId) || {}).name || '（削除）' }), h('span', { class: 'cm-time', title: '投稿 ' + U.fmtDate(postedDay(c)) + ' ' + U.fmtTime(c.createdAt), text: U.fmtTime(c.createdAt) + (c.editedAt ? '（編集済み）' : '') }), otherDateChip(c), h('span', { class: 'grow' }), more),
        c.text ? h('div', { class: 'cm-text', text: c.text }) : null,
        c.assetIds && c.assetIds.length ? h('div', { class: 'cm-images' }, c.assetIds.map((id, i) => h('button', { class: 'cm-thumb', title: '拡大する', on: { click: () => MN.lightbox.open(c.assetIds, i) } }, h('img', { src: MN.assetUrl(id), alt: '添付画像 ' + (i + 1) })))) : null));
    return el;
  }

  function editComment(c, el) {
    const ta = h('textarea', { class: 'textarea input-block', rows: 3, value: c.text });
    ta.value = c.text;
    const save = () => { S.patch('comments', c.id, { text: ta.value.trim(), editedAt: Date.now() }); };
    const box = h('div', { class: 'cm-edit' }, ta, h('div', { class: 'cm-edit-row' },
      h('span', { class: 'hint' }, h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'Enter' }), ' で保存・', h('kbd', { text: 'Esc' }), ' で取り消し'),
      h('button', { class: 'btn btn-sm', on: { click: () => render() } }, '取り消し'),
      h('button', { class: 'btn btn-sm btn-primary', on: { click: save } }, '保存')));
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } if (e.key === 'Escape') render(); });
    const txt = el.querySelector('.cm-text');
    if (txt) txt.replaceWith(box); else el.querySelector('.cm-main').append(box);
    ta.focus();
  }

  function renderComments(t) {
    const byPosted = order() === 'posted';
    const all = MN.q.commentsOf(t.id).slice();
    if (byPosted) all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const date = MN.ui.state.date;
    const groups = new Map();
    all.forEach((c) => { const k = byPosted ? postedDay(c) : c.date; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
    const n = all.filter((c) => c.kind !== 'event').length;
    const toggle = h('span', { class: 'segmented-mini', role: 'group', 'aria-label': 'スレッドの区切り方' },
      [['meeting', 'コメント日順', 'どの朝会の発言として記録したかで区切る'], ['posted', '投稿日順', '実際に書き込んだ日時の順に並べる']].map(([v, label, title]) => h('button', {
        class: 'btn btn-sm btn-ghost', 'aria-pressed': String(order() === v), title,
        on: { click: () => { MN.ui.set('threadOrder', v); } },
      }, label)));
    U.fill(cmBox, h('div', { class: 'th-title' }, U.icon('fa-regular fa-comments'), h('span', { class: 'grow', text: 'スレッド' }), h('span', { class: 'count', text: n + ' 件' }), toggle));
    if (!all.length) cmBox.append(h('div', { class: 'empty empty-sm' }, U.icon('fa-regular fa-comment-dots'), h('div', { text: 'まだコメントはありません。共有したときの意見や決まったことを書き残しましょう。' })));
    for (const [d, list] of groups) {
      cmBox.append(h('div', { class: 'cm-day' + (d === date ? ' is-current' : ''), dataset: { date: d } },
        h('div', { class: 'cm-day-label' }, h('span', { text: (byPosted ? '投稿 ' : '') + U.fmtDate(d) }), h('span', { class: 'chip', text: d === date ? '表示中の日' : U.relDay(d) })),
        list.map(commentItem)));
    }
  }

  // ── 入力欄（文字＋画像） ─────────────────────────────────────────
  function buildComposer() {
    const ta = h('textarea', { class: 'textarea composer-text', rows: 2, placeholder: 'コメントを書く（画像は Ctrl+V・ドロップ・［画像］で添付）', 'aria-label': 'コメント' });
    const thumbs = h('div', { class: 'composer-thumbs' });
    const send = h('button', { class: 'btn btn-primary btn-sm', title: '送信 (Ctrl+Enter)' }, U.icon('fa-paper-plane'), '送信');
    const attach = h('button', { class: 'btn btn-sm btn-ghost', title: '画像を選ぶ' }, U.icon('fa-regular fa-image'), '画像');
    const reason = h('div', { class: 'composer-reason hint' });
    const paint = () => {
      U.clear(thumbs);
      pending.forEach((id) => thumbs.append(h('span', { class: 'composer-thumb' }, h('img', { src: MN.assetUrl(id), alt: '' }),
        h('button', { class: 'composer-x', title: 'この画像を外す', 'aria-label': 'この画像を外す', on: { click: () => { pending = pending.filter((x) => x !== id); paint(); } } }, U.icon('fa-xmark')))));
      const me = MN.ui.me();
      const empty = !ta.value.trim() && !pending.length;
      send.disabled = !me || empty || !topicId;
      U.fill(reason, !me ? '自分（操作する人）を右上で選ぶと送信できます'
        : h('span', {}, U.icon('fa-calendar-day'), ' ' + U.fmtDate(MN.ui.state.date) + ' の発言として追加・', h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'Enter' }), ' で送信'));
      ta.style.height = 'auto';
      ta.style.height = Math.min(ta.scrollHeight + 2, 200) + 'px';
    };
    const addFiles = async (files) => {
      const imgs = files.filter(MN.files.isImage);
      if (imgs.length < files.length) MN.toast.show({ text: 'コメントに添付できるのは画像だけです。資料は本文のブロックに貼ってください。', kind: 'info' });
      if (!imgs.length) return;
      pending = pending.concat(await MN.files.toAssets(imgs));
      paint();
      MN.flash(thumbs);
    };
    const submit = () => {
      if (send.disabled) return;
      const c = { id: U.uid('cm'), topicId, date: MN.ui.state.date, authorId: MN.ui.state.userId, kind: 'comment', text: ta.value.trim(), assetIds: pending.slice() };
      S.put('comments', c);
      ta.value = ''; pending = []; paint();
      MN.realtime.announce(false);
      setTimeout(() => { const el = cmBox.querySelector('[data-id="' + c.id + '"]'); if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('pulse-in'); MN.flash(el); } }, 30);
    };
    let typingTimer = null;
    ta.addEventListener('input', () => {
      paint();
      if (!typingTimer) MN.realtime.announce(true);
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { typingTimer = null; MN.realtime.announce(false); }, 2500);
    });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });
    ta.addEventListener('paste', (e) => { const f = MN.files.fromClipboard(e); if (f.length) { e.preventDefault(); addFiles(f); } });
    send.addEventListener('click', submit);
    attach.addEventListener('click', async () => addFiles(await MN.files.pick('image/*', true)));
    const box = h('div', { class: 'composer' }, thumbs, ta, h('div', { class: 'composer-row' }, attach, reason, send));
    MN.files.dropTarget(box, addFiles);
    box.paint = paint;
    return box;
  }

  // ── 描画 ───────────────────────────────────────────────────
  function render(scrollToDay) {
    const t = S.get('topics', MN.ui.state.topicId);
    U.clear(root);
    if (!MN.ui.state.threadOpen) {
      root.classList.add('is-collapsed');
      const n = t ? MN.q.commentsOf(t.id).filter((c) => c.kind !== 'event').length : 0;
      const hw = t ? MN.q.homeworksOf(t.id).filter((x) => !x.done).length : 0;
      root.append(h('button', { class: 'collapsed-strip', title: '宿題・スレッドを開く', on: { click: () => MN.ui.set('threadOpen', true) } },
        U.icon('fa-angles-left'), U.icon('fa-regular fa-comments'), h('span', { class: 'strip-count', text: String(n) }),
        hw ? h('span', { class: 'strip-count status-open', title: '未完の宿題' }, U.icon('fa-list-check'), String(hw)) : null));
      return;
    }
    root.classList.remove('is-collapsed');
    root.append(h('div', { class: 'pane-head' }, U.icon('fa-regular fa-comments'), h('span', { class: 'grow', text: '宿題・スレッド' }),
      h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '閉じて本文を広くする', 'aria-label': '宿題・スレッドを閉じる', on: { click: () => MN.ui.set('threadOpen', false) } }, U.icon('fa-angles-right'))));
    if (!t) {
      topicId = null;
      root.append(h('div', { class: 'empty' }, U.icon('fa-regular fa-comments'), h('div', { text: '話題を選ぶと、宿題とコメントがここに表示されます。' })));
      return;
    }
    if (topicId !== t.id) { pending = []; hwOpenState = true; if (composer) composer.querySelector('textarea').value = ''; }
    topicId = t.id;
    hwBox = h('div', { class: 'th-hwbox' });
    cmBox = h('div', { class: 'th-comments' });
    scroller = h('div', { class: 'th-scroll scroll' }, hwBox, cmBox);
    if (!composer) composer = buildComposer();
    root.append(scroller, composer);
    renderHomework(t);
    renderComments(t);
    composer.paint();
    if (scrollToDay) {
      const cur = cmBox.querySelector('.cm-day.is-current');
      scroller.scrollTop = 0;
      if (cur) { const top = cur.offsetTop - scroller.offsetTop; if (top + 120 > scroller.clientHeight) scroller.scrollTop = top - 8; }
    }
  }

  function isTyping() {
    const a = document.activeElement;
    return a && root.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && !composer.contains(a);
  }

  MN.threadView = {
    init() {
      root = document.getElementById('thread');
      render(true);
      MN.bus.on('ui:change', (e) => {
        if (e.key === 'topicId' || e.key === 'threadOpen') render(true);
        if (e.key === 'date' || e.key === 'userId' || e.key === 'threadOrder') render(false);
      });
      MN.bus.on('data:change', (e) => {
        if (!e.ops.some((o) => ['comments', 'homeworks', 'members', 'topics'].includes(o.col))) return;
        if (isTyping()) return; // 宿題の入力中は描き直さない
        const st = scroller ? scroller.scrollTop : 0;
        const atBottom = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40;
        render(false);
        if (scroller) scroller.scrollTop = atBottom ? scroller.scrollHeight : st;
        if (e.origin === 'remote') e.ops.forEach((o) => { if (o.entity && o.entity.topicId === topicId) MN.flash(root.querySelector('[data-id="' + o.entity.id + '"]')); });
      });
    },
  };
})();
