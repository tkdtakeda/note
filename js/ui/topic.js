/* =====================================================================
   topic.js — 話題ページ（見出し・状態・ブロックの並び）
   ブロックの種類は MN.registries.blocks に register() して増やす。
   ここはブロックの「枠」（並べ替え・幅・大きさ・削除）だけを受け持つ。
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const S = MN.store;
  let root, head, scroller, list, addBar;
  let currentId = null;
  const frames = new Map(); // blockId → {el, inst, json}

  // ── 話題の操作（他の画面からも使う） ─────────────────────────────
  MN.topics = {
    create(seed) {
      const date = MN.ui.state.date;
      const t = Object.assign({
        id: U.uid('tp'), date, title: '', categoryId: 'share', ownerId: MN.ui.state.userId, status: 'open', closedDate: null,
        blocks: [{ id: U.uid('bk'), type: 'memo', span: 'full', size: null, title: '', data: MN.registries.blocks.get('memo').create() }],
      }, seed);
      S.put('topics', t);
      MN.nav.openTopic(t.id);
      const ti = root.querySelector('.tp-title'); // 描画は同期で終わっているので、すぐ入力できるようにする
      if (ti) ti.focus();
      MN.daylist.flash(t.id);
      return t;
    },
    remove(id) {
      const t = S.get('topics', id);
      if (!t) return;
      const kids = S.all('comments').filter((c) => c.topicId === id).map((c) => c.id);
      const hws = S.all('homeworks').filter((x) => x.topicId === id).map((x) => x.id);
      const snap = S.snapshot('topics', [id]).concat(S.snapshot('comments', kids), S.snapshot('homeworks', hws));
      S.commit([{ col: 'topics', op: 'del', id }].concat(kids.map((k) => ({ col: 'comments', op: 'del', id: k })), hws.map((k) => ({ col: 'homeworks', op: 'del', id: k }))));
      MN.nav.goDate(MN.ui.state.date);
      MN.toast.show({ text: '話題「' + (t.title || '無題') + '」を削除しました（コメント ' + kids.length + ' 件・宿題 ' + hws.length + ' 件を含む）', kind: 'warn', undo: () => { S.restore(snap); MN.ui.set('topicId', id); } });
    },
    setStatus(id, status) {
      const t = S.get('topics', id);
      if (!t || t.status === status) return;
      const prev = { status: t.status, closedDate: t.closedDate };
      const date = MN.ui.state.date;
      S.patch('topics', id, { status, closedDate: status === 'closed' ? date : null });
      MN.thread.logEvent(id, status === 'closed' ? '話題をクローズしました' : '話題を未完に戻しました');
      const open = MN.q.homeworksOf(id).filter((x) => !x.done).length;
      MN.toast.show({
        text: status === 'closed' ? 'クローズしました' + (open ? '（未完の宿題が ' + open + ' 件残っています）' : '') : '未完に戻しました',
        kind: status === 'closed' && open ? 'warn' : 'success',
        undo: () => { S.patch('topics', id, prev); MN.thread.logEvent(id, '状態の変更を取り消しました'); },
      });
    },
    /** ブロックを 1 つ書き換える（ブロック側から呼ぶ） */
    updateBlock(topicId, blockId, patch, opt) {
      const t = U.clone(S.get('topics', topicId));
      if (!t) return;
      const b = t.blocks.find((x) => x.id === blockId);
      if (!b) return;
      if (patch.data) b.data = Object.assign({}, b.data, patch.data);
      ['title', 'span', 'size'].forEach((k) => { if (k in patch) b[k] = patch[k]; });
      // 中身の変更はブロック側がすでに表示しているので描き直さない。幅・大きさは枠を描き直す。
      const f = frames.get(blockId);
      if (f && !('span' in patch) && !('size' in patch)) f.json = JSON.stringify(b);
      S.put('topics', t, Object.assign({ reason: 'block' }, opt));
    },
    addBlock(type, data, afterId, opt) {
      const def = MN.registries.blocks.get(type);
      const t = U.clone(S.get('topics', currentId));
      if (!def || !t) return null;
      const b = { id: U.uid('bk'), type, span: 'full', size: null, title: (opt && opt.title) || '', data: data || def.create() };
      const i = afterId ? t.blocks.findIndex((x) => x.id === afterId) : -1;
      if (i >= 0) t.blocks.splice(i + 1, 0, b); else t.blocks.push(b);
      S.put('topics', t);
      setTimeout(() => {
        const f = frames.get(b.id);
        if (f) { f.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); MN.flash(f.el); if (f.inst.focus && !(opt && opt.noFocus)) f.inst.focus(); }
      }, 30);
      return b;
    },
    removeBlock(blockId) {
      const t = U.clone(S.get('topics', currentId));
      const i = t.blocks.findIndex((x) => x.id === blockId);
      if (i < 0) return;
      const [b] = t.blocks.splice(i, 1);
      S.put('topics', t);
      const def = MN.registries.blocks.get(b.type);
      MN.toast.show({ text: (def ? def.label : 'ブロック') + 'を削除しました', kind: 'warn', undo: () => {
        const t2 = U.clone(S.get('topics', currentId));
        t2.blocks.splice(Math.min(i, t2.blocks.length), 0, b);
        S.put('topics', t2);
      } });
    },
    moveBlock(blockId, toIndex) {
      const t = U.clone(S.get('topics', currentId));
      const i = t.blocks.findIndex((x) => x.id === blockId);
      if (i < 0) return;
      const [b] = t.blocks.splice(i, 1);
      t.blocks.splice(U.clamp(toIndex > i ? toIndex - 1 : toIndex, 0, t.blocks.length), 0, b);
      S.put('topics', t);
      setTimeout(() => { const f = frames.get(blockId); if (f) MN.flash(f.el); }, 20);
    },
    /** 貼り付け・ドロップされたファイルを、合うブロックに振り分ける */
    async routeFiles(files, afterId) {
      if (!currentId) return;
      const imgs = files.filter(MN.files.isImage);
      const pdfs = files.filter(MN.files.isPdf);
      const pptx = files.filter(MN.files.isPptx);
      const sheets = files.filter(MN.files.isSheet);
      if (imgs.length) {
        const ids = await MN.files.toAssets(imgs);
        MN.topics.addBlock('images', { assetIds: ids, mode: 'carousel', index: 0 }, afterId, { noFocus: true });
        MN.toast.show({ text: '画像 ' + ids.length + ' 枚を画像ブロックとして追加しました' });
      }
      for (const f of pdfs) {
        const b = MN.topics.addBlock('slides', MN.registries.blocks.get('slides').create(), afterId, { title: f.name.replace(/\.pdf$/i, ''), noFocus: true });
        if (b) MN.registries.blocks.get('slides').importInto(currentId, b.id, [f]);
      }
      if (pptx.length) MN.registries.blocks.get('slides').explainPptx();
      for (const f of sheets) {
        const b = MN.topics.addBlock('table', MN.registries.blocks.get('table').create(), afterId, { title: f.name, noFocus: true });
        if (b) MN.registries.blocks.get('table').importFile(currentId, b.id, f);
      }
      const rest = files.length - imgs.length - pdfs.length - pptx.length - sheets.length;
      if (rest > 0) MN.toast.show({ text: '貼れない形式のファイルが ' + rest + ' 件ありました（画像・PDF・Excel・CSV に対応）', kind: 'warn' });
    },
    currentId() { return currentId; },
  };

  // ── 見出し ─────────────────────────────────────────────────
  function renderHead(t) {
    const date = MN.ui.state.date;
    const viewers = MN.realtime.viewersOf(t.id);
    const age = U.diffDays(t.date, date);
    const title = h('input', {
      class: 'tp-title', value: t.title || '', placeholder: '話題のタイトル（例：ログイン時にエラーが出る件）', 'aria-label': '話題のタイトル', 'data-noselect': '',
      on: {
        change: (e) => { S.patch('topics', t.id, { title: e.target.value.trim() }); MN.flash(e.target); },
        keydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.blur(); const first = list.querySelector('.blk'); const f = first && frames.get(first.dataset.id); if (f && f.inst.focus) f.inst.focus(); } },
      },
    });
    const catBtn = h('button', { class: 'chip-btn', title: '種別を変える', on: { click: () => {
      MN.menu(catBtn, MN.registries.categories.list().map((c) => ({ label: c.label, icon: c.icon, onClick: () => { S.patch('topics', t.id, { categoryId: c.id }); } })));
    } } }, MN.categoryChip(t), U.icon('fa-caret-down', 'caret'));
    const ownerBtn = MN.memberPicker({ value: t.ownerId, placeholder: '起票者', allowEmpty: false, onChange: (id) => S.patch('topics', t.id, { ownerId: id }) });
    ownerBtn.title = '起票者（話題をまとめた人）';
    const statusBox = t.status === 'closed'
      ? h('div', { class: 'tp-status' }, MN.statusChip(t), h('span', { class: 'hint', text: U.fmtDate(t.closedDate) + ' にクローズ' }),
        h('button', { class: 'btn btn-sm', on: { click: () => MN.topics.setStatus(t.id, 'open') } }, U.icon('fa-rotate-left'), '未完に戻す'))
      : h('div', { class: 'tp-status' }, MN.statusChip(t),
        h('button', { class: 'btn btn-sm btn-done', title: '話題を終える（この日付でクローズ）', on: { click: () => MN.topics.setStatus(t.id, 'closed') } }, U.icon('fa-circle-check'), 'クローズする'));
    const more = h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: 'その他の操作', 'aria-label': 'その他の操作', on: { click: () => MN.menu(more, [
      { label: 'ブロックをすべて半分の幅に', icon: 'fa-table-columns', onClick: () => setAllSpan(t.id, 'half') },
      { label: 'ブロックをすべて全幅に', icon: 'fa-square', onClick: () => setAllSpan(t.id, 'full') },
      'sep',
      { label: 'この話題を削除', icon: 'fa-trash-can', danger: true, onClick: () => MN.topics.remove(t.id) },
    ], { align: 'right' }) } }, U.icon('fa-ellipsis-vertical'));

    U.fill(head, 
      h('div', { class: 'tp-crumbs' },
        U.icon('fa-calendar-day'),
        h('span', { text: U.fmtDate(t.date) + ' に起票' }),
        age > 0 ? h('span', { class: 'chip', title: '起票日から数えた日数' }, U.icon('fa-clock-rotate-left'), '継続 ' + (age + 1) + '日目') : null,
        age < 0 ? h('span', { class: 'chip', text: 'この日より後に起票' }) : null,
        h('span', { class: 'grow' }),
        viewers.length ? h('span', { class: 'tp-viewers' }, h('span', { class: 'avatar-stack' }, viewers.map((v) => MN.avatar(v.userId, { size: 'sm', live: true }))),
          viewers.map((v) => (MN.q.member(v.userId) || {}).name).join('、') + (viewers.some((v) => v.typing) ? ' が入力中…' : ' が閲覧中')) : null),
      title,
      h('div', { class: 'tp-meta' }, catBtn, h('span', { class: 'tp-meta-label', text: '起票' }), ownerBtn, statusBox, h('span', { class: 'grow' }), more)
    );
  }

  function setAllSpan(topicId, span) {
    const t = U.clone(S.get('topics', topicId));
    t.blocks.forEach((b) => { b.span = span; });
    S.put('topics', t);
  }

  // ── ブロックの枠 ────────────────────────────────────────────
  function buildFrame(t, b, index) {
    const def = MN.registries.blocks.get(b.type);
    const el = h('section', { class: 'blk', dataset: { id: b.id, type: b.type, span: b.span || 'full' } });
    if (!def) {
      el.append(h('div', { class: 'notice notice-warn' }, U.icon('fa-triangle-exclamation'), '「' + b.type + '」のブロックはこの版では表示できません。'));
      return { el, inst: {}, json: JSON.stringify(b) };
    }
    const ctx = {
      topicId: t.id, block: U.clone(b), def,
      update: (patch, opt) => MN.topics.updateBlock(t.id, b.id, patch, opt),
      routeFiles: (files) => MN.topics.routeFiles(files, b.id),
      insertAfter: (type, data, o) => MN.topics.addBlock(type, data, b.id, o),
    };
    const body = h('div', { class: 'blk-body' });
    const tools = h('div', { class: 'blk-tools' });
    const inst = def.render(ctx, body, tools) || {};
    const grip = h('span', { class: 'blk-grip', title: 'ドラッグで並べ替え', 'aria-hidden': 'true' }, U.icon('fa-grip-vertical'));
    const titleIn = h('input', {
      class: 'blk-title', value: b.title || '', placeholder: def.label + 'の見出し（任意）', 'aria-label': def.label + 'の見出し', 'data-noselect': '',
      on: { change: (e) => { ctx.update({ title: e.target.value.trim() }); MN.flash(e.target); }, keydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (inst.focus) inst.focus(); } } },
    });
    const spanBtn = h('button', {
      class: 'btn btn-sm btn-icon btn-ghost', title: b.span === 'half' ? '全幅にする' : '半分の幅にする（2 つ横に並べる）', 'aria-label': '幅を切り替える',
      on: { click: () => ctx.update({ span: b.span === 'half' ? 'full' : 'half' }) },
    }, U.icon(b.span === 'half' ? 'fa-expand' : 'fa-table-columns'));
    const moreBtn = h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: 'ブロックの操作', 'aria-label': 'ブロックの操作', on: { click: () => MN.menu(moreBtn, [
      { label: '上へ移動', icon: 'fa-arrow-up', disabled: index === 0, reason: '先頭のブロックです', onClick: () => MN.topics.moveBlock(b.id, index - 1) },
      { label: '下へ移動', icon: 'fa-arrow-down', disabled: index === t.blocks.length - 1, reason: '末尾のブロックです', onClick: () => MN.topics.moveBlock(b.id, index + 2) },
      b.size ? { label: '大きさを元に戻す', icon: 'fa-arrows-rotate', onClick: () => ctx.update({ size: null }) } : null,
      'sep',
      { label: 'このブロックを削除', icon: 'fa-trash-can', danger: true, onClick: () => MN.topics.removeBlock(b.id) },
    ].filter(Boolean), { align: 'right' }) } }, U.icon('fa-ellipsis-vertical'));

    el.append(
      h('header', { class: 'blk-head' }, grip, h('span', { class: 'blk-type', title: def.label }, U.icon(def.icon)), titleIn, tools, spanBtn, moreBtn),
      body
    );
    applySize(def, el, body, b.size);
    if (def.resize && def.resize !== 'none') el.append(resizeHandle(def, el, body, ctx));
    wireDrag(el, grip, b.id);
    return { el, inst, json: JSON.stringify(b) };
  }

  function applySize(def, el, body, size) {
    if (def.resize === 'height') body.style.height = size ? size + 'px' : '';
    if (def.resize === 'width') body.style.width = size ? size + 'px' : '';
    if (def.onResize) def.onResize(body, size);
  }

  /** 右下のつまみで大きさを変える（ダブルクリックで元に戻す） */
  function resizeHandle(def, el, body, ctx) {
    const hd = h('div', { class: 'blk-resize', title: 'ドラッグで大きさを変える（ダブルクリックで元に戻す）' }, U.icon('fa-up-right-and-down-left-from-center'));
    hd.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      hd.setPointerCapture(e.pointerId);
      const r = body.getBoundingClientRect();
      const sx = e.clientX, sy = e.clientY;
      const max = el.parentElement.getBoundingClientRect().width;
      el.classList.add('is-resizing');
      let val = null;
      const move = (ev) => {
        if (def.resize === 'height') val = Math.round(U.clamp(r.height + ev.clientY - sy, 120, 1600));
        else val = Math.round(U.clamp(r.width + ev.clientX - sx, 280, max - 32));
        applySize(def, el, body, val);
      };
      const up = () => {
        hd.removeEventListener('pointermove', move);
        hd.removeEventListener('pointerup', up);
        el.classList.remove('is-resizing');
        if (val != null) ctx.update({ size: val });
      };
      hd.addEventListener('pointermove', move);
      hd.addEventListener('pointerup', up);
    });
    hd.addEventListener('dblclick', () => { applySize(def, el, body, null); ctx.update({ size: null }); });
    return hd;
  }

  /** つまみをつかんだときだけ、枠をドラッグできるようにする */
  let dragId = null;
  function wireDrag(el, grip, id) {
    grip.addEventListener('pointerdown', () => { el.draggable = true; });
    el.addEventListener('dragstart', (e) => {
      if (!el.draggable) return;
      dragId = id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/x-block', id);
      setTimeout(() => el.classList.add('is-dragging'), 0);
    });
    el.addEventListener('dragend', () => { el.draggable = false; dragId = null; el.classList.remove('is-dragging'); clearMarks(); });
    el.addEventListener('dragover', (e) => {
      if (!dragId || dragId === id) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const before = el.dataset.span === 'half' ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
      clearMarks();
      el.classList.add(before ? 'drop-before' : 'drop-after');
    });
    el.addEventListener('drop', (e) => {
      if (!dragId || dragId === id) return;
      e.preventDefault();
      const ids = Array.from(list.children).map((x) => x.dataset.id);
      const to = ids.indexOf(id) + (el.classList.contains('drop-after') ? 1 : 0);
      clearMarks();
      MN.topics.moveBlock(dragId, to);
    });
  }
  function isEditing(el) {
    const a = document.activeElement;
    return !!a && el.contains(a) && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function clearMarks() { list.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after')); }

  /** 変わったブロックだけを描き直す（入力中のブロックはそのまま：同時編集への備え） */
  function syncBlocks(t, force) {
    const seen = new Set();
    t.blocks.forEach((b, i) => {
      seen.add(b.id);
      const json = JSON.stringify(b);
      let f = frames.get(b.id);
      const editing = f && isEditing(f.el);
      if (!f || force || (f.json !== json && !editing)) {
        const nf = buildFrame(t, b, i);
        if (f) { if (f.inst.destroy) f.inst.destroy(); f.el.replaceWith(nf.el); }
        frames.set(b.id, nf);
        f = nf;
      } else if (f.json !== json && editing) {
        f.el.classList.add('has-remote-change');
      }
      if (list.children[i] !== f.el) list.insertBefore(f.el, list.children[i] || null);
    });
    for (const [id, f] of frames) if (!seen.has(id)) { if (f.inst.destroy) f.inst.destroy(); f.el.remove(); frames.delete(id); }
  }

  function renderAddBar() {
    U.append(U.clear(addBar), [
      h('div', { class: 'add-label' }, U.icon('fa-plus'), 'ブロックを追加'),
      MN.registries.blocks.list().map((d) => h('button', { class: 'btn add-btn', title: d.hint || d.label, on: { click: () => MN.topics.addBlock(d.id) } }, U.icon(d.icon), d.label)),
      h('div', { class: 'add-hint' }, '画像・PDF・Excel をここにドロップ、または ', h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'V' }), ' でも追加できます'),
    ]);
  }

  // ── 空の表示 ────────────────────────────────────────────────
  function renderEmpty() {
    head.hidden = true;
    U.clear(list);
    frames.clear();
    addBar.hidden = true;
    if (!MN.q.hasAnyData()) {
      list.append(h('div', { class: 'empty empty-welcome' },
        U.icon('fa-sun'),
        h('div', { class: 'empty-title', text: '朝会ノートへようこそ' }),
        h('div', { text: '話題（不具合・連絡など）ごとに 1 ページ。資料を貼り、スレッドでコメントと宿題を積み上げます。' }),
        h('div', { class: 'empty-actions' },
          h('button', { class: 'btn btn-primary', on: { click: () => MN.panels.open('samples') } }, U.icon('fa-flask'), 'サンプルで試す'),
          h('button', { class: 'btn', on: { click: () => MN.panels.open('members') } }, U.icon('fa-user-plus'), 'メンバーを登録して始める'))));
      return;
    }
    const { today, continuing } = MN.q.topicsForDate(MN.ui.state.date);
    list.append(h('div', { class: 'empty' },
      U.icon('fa-regular fa-file-lines'),
      h('div', { class: 'empty-title', text: today.length + continuing.length ? '話題を選んでください' : U.fmtDate(MN.ui.state.date) + ' の話題はまだありません' }),
      h('div', { text: today.length + continuing.length ? '左の一覧から選ぶと、ここに本文が表示されます。' : '右上の［話題を追加］で作れます。前の日へは Alt+← で移動できます。' })));
  }

  function render(force) {
    const t = S.get('topics', MN.ui.state.topicId);
    if (!t) { currentId = null; renderEmpty(); return; }
    head.hidden = false;
    addBar.hidden = false;
    if (currentId !== t.id) { frames.forEach((f) => f.inst.destroy && f.inst.destroy()); frames.clear(); U.clear(list); scroller.scrollTop = 0; force = true; }
    currentId = t.id;
    if (force || !isEditing(head)) renderHead(t);
    syncBlocks(t, force);
  }

  // ── 起動 ───────────────────────────────────────────────────
  MN.topicView = {
    init() {
      root = document.getElementById('topic');
      head = h('div', { class: 'tp-head' });
      list = h('div', { class: 'blk-list' });
      addBar = h('div', { class: 'add-bar' });
      scroller = h('div', { class: 'tp-scroll scroll' }, list, addBar);
      root.append(head, scroller);
      renderAddBar();
      MN.files.dropTarget(addBar, (files) => MN.topics.routeFiles(files));
      MN.files.dropTarget(scroller, (files) => MN.topics.routeFiles(files));
      // ブロックの外での Ctrl+V：画像は画像ブロック、Excel の表は表ブロックにする
      document.addEventListener('paste', (e) => {
        if (!currentId) return;
        const tg = e.target;
        if (/^(INPUT|TEXTAREA)$/.test(tg.tagName) || tg.isContentEditable) return;
        if (!root.contains(tg) && tg !== document.body) return;
        const files = MN.files.fromClipboard(e);
        if (files.length) { e.preventDefault(); MN.topics.routeFiles(files); return; }
        const rows = MN.registries.blocks.get('table').parseClipboard(e);
        if (rows) { e.preventDefault(); MN.topics.addBlock('table', { rows, header: true, widths: null }, null, { title: '貼り付けた表' }); }
      });
      render(true);
      MN.bus.on('ui:change', (e) => { if (e.key === 'topicId' || e.key === 'date') render(); if (e.key === 'density') render(true); });
      MN.bus.on('data:change', (e) => {
        const t = S.get('topics', MN.ui.state.topicId);
        if (!t) { if (currentId) MN.nav.goDate(MN.ui.state.date); render(); return; }
        const touches = e.ops.some((o) => (o.col === 'topics' && o.entity && o.entity.id === t.id) || (o.col === 'topics' && o.id === t.id) || o.col === 'members' || o.col === 'assets');
        if (touches) render();
        if (e.origin === 'remote' && touches) MN.flash(head);
      });
      MN.bus.on('presence:change', () => { const t = S.get('topics', currentId); if (t && !isEditing(head)) renderHead(t); });
      MN.bus.on('registry:blocks', renderAddBar);
    },
  };
})();
