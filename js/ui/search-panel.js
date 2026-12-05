/* =====================================================================
   search-panel.js — 検索のパネル
   ・コメント：1 件ずつ探す。コメント日／投稿日のどちらでも期間で絞り込み・並べ替え
   ・話題　　：タイトル・本文・コメント・宿題から話題を探す
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const S = MN.store;

  // パネルを閉じても条件を覚えておく（開き直したときに続きから探せる）
  const st = { target: 'comments', q: '', field: 'meeting', from: null, to: null, sort: 'desc', authorId: null, onlyOpen: false };

  function snippet(text, q) {
    const frag = h('span', { class: 'sr-text' });
    const n = U.normalize(text), nq = U.normalize(q || '');
    const i = nq ? n.indexOf(nq) : -1;
    if (i < 0) { frag.append(text.length > 90 ? text.slice(0, 90) + '…' : text); return frag; }
    const s = Math.max(0, i - 24);
    frag.append((s > 0 ? '…' : '') + text.slice(s, i), h('mark', { text: text.slice(i, i + nq.length) }), text.slice(i + nq.length, i + nq.length + 50) + (i + nq.length + 50 < text.length ? '…' : ''));
    return frag;
  }

  const seg = (items, cur, onPick, label) => h('div', { class: 'segmented', role: 'group', 'aria-label': label },
    items.map(([val, text, title]) => h('button', { type: 'button', 'aria-pressed': String(val === cur), title: title || null, on: { click: () => onPick(val) } }, text)));

  // ── コメントを探す ─────────────────────────────────────────────
  function commentsView(box) {
    const input = h('input', { class: 'input input-block', type: 'search', value: st.q, placeholder: 'ことばで探す（空なら条件だけで一覧）', 'aria-label': '探すことば' });
    const fromF = MN.dateField({ value: st.from, label: '期間の始め', onChange: (v) => { st.from = v; run(); }, onComplete: () => toF.focusFirst() });
    const toF = MN.dateField({ value: st.to, label: '期間の終わり', onChange: (v) => { st.to = v; run(); } });
    const who = MN.memberPicker({ value: st.authorId, placeholder: '全員', emptyLabel: '（全員）', onChange: (id) => { st.authorId = id; run(); } });
    const fieldBox = h('div');
    const sortBox = h('div');
    const quick = h('div', { class: 'src-quick' });
    const summary = h('div', { class: 'src-summary', 'aria-live': 'polite' });
    const out = h('div', { class: 'sr-list' });
    let seq = 0;

    const paintControls = () => {
      U.fill(fieldBox, seg([['meeting', 'コメント日', 'どの朝会の発言として記録したか'], ['posted', '投稿日', '実際に書き込んだ日時']], st.field, (v) => { st.field = v; paintControls(); run(); }, '日付の基準'));
      U.fill(sortBox, seg([['desc', '新しい順'], ['asc', '古い順']], st.sort, (v) => { st.sort = v; paintControls(); run(); }, '並び'));
      U.fill(quick, MN.search.ranges(MN.ui.state.date).map((r) => h('button', {
        type: 'button', class: 'chip' + (st.from === r.from && st.to === r.to ? ' chip-cat' : ''),
        on: { click: () => { st.from = r.from; st.to = r.to; fromF.setValue(r.from); toF.setValue(r.to); paintControls(); run(); } },
      }, r.label)));
    };

    const run = U.debounce(async () => {
      const my = ++seq;
      st.q = input.value;
      U.fill(summary, U.icon('fa-spinner', 'fa-spin'), ' 探しています…');
      let r;
      try { r = await MN.search.comments(st); } catch (e) {
        if (my !== seq) return;
        U.fill(summary, h('span', { class: 'status status-danger' }, U.icon('fa-circle-xmark'), '探せませんでした：' + e.message));
        return;
      }
      if (my !== seq) return; // 後から出した条件の結果を優先する
      const basis = MN.FIELD_LABEL[st.field];
      const range = st.from || st.to ? (st.from ? U.fmtDate(st.from) : '') + '〜' + (st.to ? U.fmtDate(st.to) : '') : '全期間';
      U.fill(summary,
        h('strong', { text: r.total + ' 件' }),
        h('span', { text: '（' + basis + ' ' + range + '・' + (st.sort === 'asc' ? '古い順' : '新しい順') + (st.authorId ? '・' + ((MN.q.member(st.authorId) || {}).name || '') : '') + '）' }),
        r.total > r.items.length ? h('span', { class: 'hint', text: '先頭の ' + r.items.length + ' 件を表示' }) : null,
        h('span', { class: 'hint src-engine', title: '検索に使った仕組み', text: r.engine }));
      U.fill(out, r.items.map((c) => item(c)));
      if (!r.items.length) out.append(h('div', { class: 'empty empty-sm' }, U.icon('fa-regular fa-comment-dots'),
        h('div', { text: '一致するコメントはありません。' + (st.from || st.to ? '期間を［すべて］にすると見つかることがあります。' : 'ことばを短くすると見つかることがあります。') })));
    }, 180);

    const item = (c) => {
      const t = S.get('topics', c.topicId);
      const posted = c.createdAt ? U.fmtDate(U.toISO(new Date(c.createdAt))) + ' ' + U.fmtTime(c.createdAt) : '—';
      const later = c.createdAt && U.toISO(new Date(c.createdAt)) !== c.date;
      const dateChip = (key, label, value) => h('span', { class: 'chip' + (st.field === key ? ' chip-cat' : ''), title: key === 'meeting' ? 'どの朝会の発言として記録したか' : '実際に書き込んだ日時' },
        U.icon(key === 'meeting' ? 'fa-calendar-day' : 'fa-pen'), label + ' ' + value);
      return h('button', { class: 'sr-item src-item', on: { click: () => open(c) } },
        h('div', { class: 'src-head' }, MN.person(c.authorId), h('span', { class: 'grow' }),
          dateChip('meeting', 'コメント日', U.fmtDate(c.date)), dateChip('posted', '投稿', posted)),
        later ? h('div', { class: 'hint src-later' }, U.icon('fa-circle-info'), ' 朝会のあとで書き足したコメントです') : null,
        h('div', { class: 'sr-snippet' }, snippet(c.text || '（画像のみ）', st.q)),
        c.assetIds && c.assetIds.length ? h('div', { class: 'hint' }, U.icon('fa-regular fa-image'), ' 画像 ' + c.assetIds.length + ' 枚') : null,
        h('div', { class: 'src-topic' }, U.icon('fa-regular fa-file-lines'), h('span', { class: 'grow', text: t ? t.title || '（無題の話題）' : '（削除された話題）' }), t ? MN.statusChip(t) : null));
    };

    const open = (c) => {
      MN.nav.goDate(c.date, { topicId: c.topicId });
      MN.thread.focusComment(c.id);
    };

    input.addEventListener('input', run);
    paintControls();
    U.fill(box,
      h('div', { class: 'src-form', 'data-flow': '' },
        input,
        h('div', { class: 'src-row' }, h('span', { class: 'field-label', text: '日付の基準' }), fieldBox),
        h('div', { class: 'src-row' }, h('span', { class: 'field-label', text: '期間' }), fromF, h('span', { text: '〜' }), toF),
        quick,
        h('div', { class: 'src-row' }, h('span', { class: 'field-label', text: '書いた人' }), who, h('span', { class: 'grow' }), sortBox),
        h('div', { class: 'hint', text: 'コメント日＝どの朝会の発言として記録したか ／ 投稿日＝実際に書き込んだ日時' })),
      summary, out);
    run();
    return { focus: () => input.focus() };
  }

  // ── 話題を探す ─────────────────────────────────────────────────
  function topicsView(box) {
    const input = h('input', { class: 'input input-block', type: 'search', value: st.q, placeholder: 'ことばで探す（全角半角・カナかなの違いは無視）', 'aria-label': '探すことば' });
    const openBtn = h('button', { type: 'button', class: 'chip' + (st.onlyOpen ? ' status-open' : ''), 'aria-pressed': String(st.onlyOpen), on: { click: () => { st.onlyOpen = !st.onlyOpen; openBtn.setAttribute('aria-pressed', String(st.onlyOpen)); openBtn.classList.toggle('status-open', st.onlyOpen); run(); } } }, U.icon('fa-circle-half-stroke'), '未完だけ');
    const out = h('div', { class: 'sr-list' });
    const run = U.debounce(() => {
      st.q = input.value;
      const q = U.normalize(st.q.trim());
      U.clear(out);
      if (!q) { out.append(h('div', { class: 'empty empty-sm', text: 'タイトル・本文（メモ・表）・コメント・宿題から話題を探します。' })); return; }
      const hits = [];
      for (const t of S.all('topics')) {
        if (st.onlyOpen && t.status !== 'open') continue;
        const parts = [{ where: 'タイトル', text: t.title }];
        t.blocks.forEach((b) => { const d = MN.registries.blocks.get(b.type); if (d && d.text) parts.push({ where: d.label, text: (b.title ? b.title + ' ' : '') + d.text(b.data) }); });
        MN.q.commentsOf(t.id).forEach((c) => { if (c.kind !== 'event') parts.push({ where: 'コメント ' + U.fmtDate(c.date), text: c.text }); });
        MN.q.homeworksOf(t.id).forEach((x) => parts.push({ where: '宿題', text: x.text }));
        const found = parts.filter((p) => p.text && U.normalize(p.text).includes(q));
        if (found.length) hits.push({ t, found });
      }
      hits.sort((a, b) => (a.t.date < b.t.date ? 1 : -1));
      out.append(h('div', { class: 'hint', text: hits.length + ' 件の話題が見つかりました（起票日の新しい順）' }));
      hits.slice(0, 60).forEach(({ t, found }) => out.append(h('button', { class: 'sr-item', on: { click: () => MN.nav.openTopic(t.id) } },
        h('div', { class: 'dl-row' }, MN.categoryChip(t), MN.statusChip(t), h('span', { class: 'hint', text: U.fmtDate(t.date) + ' 起票' })),
        h('div', { class: 'dl-title', text: t.title || '（無題の話題）' }),
        found.slice(0, 3).map((f) => h('div', { class: 'sr-snippet' }, h('span', { class: 'chip', text: f.where }), ' ', snippet(f.text, st.q))))));
      if (!hits.length) out.append(h('div', { class: 'empty empty-sm', text: '一致する話題はありません。ことばを短くすると見つかることがあります。' }));
    }, 150);
    input.addEventListener('input', run);
    U.fill(box, input, h('div', { class: 'sr-filters' }, openBtn), out);
    run();
    return { focus: () => input.focus() };
  }

  MN.registries.panels.register({
    id: 'search', label: '検索', title: '探す', icon: 'fa-magnifying-glass', order: 20, group: 'main', kbd: 'Ctrl+K', wide: true,
    hint: 'コメント（コメント日・投稿日）や話題を探す',
    render(body) {
      const tabs = h('div', { class: 'src-tabs' });
      const view = h('div');
      let inst = {};
      const paint = () => {
        U.fill(tabs, seg([['comments', 'コメント'], ['topics', '話題']], st.target, (v) => { st.target = v; paint(); if (inst.focus) inst.focus(); }, '探す対象'));
        inst = st.target === 'comments' ? commentsView(view) : topicsView(view);
      };
      U.fill(body, tabs, view);
      paint();
      // データが変わったら結果を新しくする（ほかの人のコメントも反映）
      const off = MN.bus.on('data:change', U.debounce((e) => {
        if (e.ops.some((o) => o.col === 'comments' || o.col === 'topics') && !body.contains(document.activeElement)) paint();
      }, 400));
      return { focus: () => inst.focus && inst.focus(), destroy: off };
    },
  });
})();
