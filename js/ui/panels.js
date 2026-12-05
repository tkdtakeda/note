/* =====================================================================
   panels.js — 脇のパネル（機能アイコン列から開く）
   並び：作業の順（日付を選ぶ → 探す → 宿題 → メンバー）┃ サンプル・表示・使い方
   新しいパネルは MN.registries.panels.register() で足す。
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const S = MN.store;
  const P = MN.registries.panels;

  // ── カレンダー ──────────────────────────────────────────────
  P.register({
    id: 'calendar', label: '日付', title: 'カレンダー', icon: 'fa-calendar-days', order: 10, group: 'main', hint: '日付を選ぶ',
    render(body) {
      let month = MN.ui.state.date.slice(0, 7);
      const paint = () => {
        const counts = MN.q.dateCounts();
        const [y, m] = month.split('-').map(Number);
        const first = new Date(y, m - 1, 1);
        const start = U.addDays(U.toISO(first), -first.getDay());
        const sel = MN.ui.state.date, today = U.todayISO();
        const grid = h('div', { class: 'cal-grid', role: 'grid' }, ['日', '月', '火', '水', '木', '金', '土'].map((w, i) => h('div', { class: 'cal-wd' + (i === 0 ? ' is-sun' : i === 6 ? ' is-sat' : ''), text: w })));
        for (let k = 0; k < 42; k++) {
          const d = U.addDays(start, k);
          const n = counts.get(d) || 0;
          const inMonth = d.slice(0, 7) === month;
          grid.append(h('button', {
            class: 'cal-day' + (inMonth ? '' : ' is-out') + (d === sel ? ' is-selected' : '') + (d === today ? ' is-today' : '') + (U.isWeekend(d) ? ' is-weekend' : ''),
            title: U.fmtDateLong(d) + (n ? '：話題 ' + n + ' 件' : ''), 'aria-pressed': String(d === sel),
            on: { click: () => MN.nav.goDate(d) },
          }, h('span', { text: String(Number(d.slice(8))) }), n ? h('span', { class: 'cal-count', text: String(n) }) : null));
        }
        const recent = Array.from(counts.keys()).sort().reverse().slice(0, 6);
        U.fill(body, 
          h('div', { class: 'cal-head' },
            h('button', { class: 'btn btn-sm btn-icon', title: '前の月', 'aria-label': '前の月', on: { click: () => { month = U.toISO(new Date(y, m - 2, 1)).slice(0, 7); paint(); } } }, U.icon('fa-chevron-left')),
            h('strong', { class: 'grow', text: y + '年 ' + m + '月' }),
            h('button', { class: 'btn btn-sm', on: { click: () => { month = today.slice(0, 7); MN.nav.goDate(today); } } }, '今日'),
            h('button', { class: 'btn btn-sm btn-icon', title: '次の月', 'aria-label': '次の月', on: { click: () => { month = U.toISO(new Date(y, m, 1)).slice(0, 7); paint(); } } }, U.icon('fa-chevron-right'))),
          grid,
          h('div', { class: 'hint cal-legend' }, h('span', { class: 'cal-count', text: '3' }), ' その日に起票した話題の数'),
          h('div', { class: 'side-section' }, h('h3', { text: '最近の日付' }),
            recent.length ? h('div', { class: 'menu' }, recent.map((d) => h('button', { class: 'menu-item', 'aria-selected': String(d === sel), on: { click: () => MN.nav.goDate(d) } },
              U.icon('fa-calendar-day'), h('span', { class: 'grow', text: U.fmtDate(d) + '（' + U.relDay(d) + '）' }), h('span', { class: 'count', text: counts.get(d) + ' 件' })))) : h('div', { class: 'empty empty-sm', text: 'まだ話題がありません' })));
      };
      paint();
      const offs = [MN.bus.on('ui:change', (e) => { if (e.key === 'date') { month = MN.ui.state.date.slice(0, 7); paint(); } }), MN.bus.on('data:change', paint)];
      return { destroy: () => offs.forEach((f) => f()) };
    },
  });

  // ── 検索 ────────────────────────────────────────────────────
  P.register({
    id: 'search', label: '検索', title: '話題・コメントを探す', icon: 'fa-magnifying-glass', order: 20, group: 'main', kbd: 'Ctrl+K', wide: true,
    render(body) {
      const input = h('input', { class: 'input input-block', type: 'search', placeholder: 'ことばで探す（全角半角・カナかなの違いは無視）', 'aria-label': '検索語' });
      let onlyOpen = false;
      const openBtn = h('button', { class: 'chip', 'aria-pressed': 'false', on: { click: () => { onlyOpen = !onlyOpen; openBtn.setAttribute('aria-pressed', String(onlyOpen)); openBtn.classList.toggle('status-open', onlyOpen); run(); } } }, U.icon('fa-circle-half-stroke'), '未完だけ');
      const out = h('div', { class: 'sr-list' });
      const run = U.debounce(() => {
        const q = U.normalize(input.value.trim());
        U.clear(out);
        if (!q) { out.append(h('div', { class: 'empty empty-sm', text: 'タイトル・本文（メモ・表）・コメント・宿題から探します。' })); return; }
        const hits = [];
        for (const t of S.all('topics')) {
          if (onlyOpen && t.status !== 'open') continue;
          const parts = [{ where: 'タイトル', text: t.title }];
          t.blocks.forEach((b) => { const d = MN.registries.blocks.get(b.type); if (d && d.text) parts.push({ where: d.label, text: (b.title ? b.title + ' ' : '') + d.text(b.data) }); });
          MN.q.commentsOf(t.id).forEach((c) => { if (c.kind !== 'event') parts.push({ where: 'コメント ' + U.fmtDate(c.date), text: c.text }); });
          MN.q.homeworksOf(t.id).forEach((x) => parts.push({ where: '宿題', text: x.text }));
          const found = parts.filter((p) => p.text && U.normalize(p.text).includes(q));
          if (found.length) hits.push({ t, found });
        }
        hits.sort((a, b) => (a.t.date < b.t.date ? 1 : -1));
        out.append(h('div', { class: 'hint', text: hits.length + ' 件の話題が見つかりました' }));
        hits.slice(0, 60).forEach(({ t, found }) => out.append(h('button', { class: 'sr-item', on: { click: () => MN.nav.openTopic(t.id) } },
          h('div', { class: 'dl-row' }, MN.categoryChip(t), MN.statusChip(t), h('span', { class: 'hint', text: U.fmtDate(t.date) })),
          h('div', { class: 'dl-title', text: t.title || '（無題の話題）' }),
          found.slice(0, 3).map((f) => h('div', { class: 'sr-snippet' }, h('span', { class: 'chip', text: f.where }), ' ', snippet(f.text, input.value.trim()))))));
        if (!hits.length) out.append(h('div', { class: 'empty empty-sm', text: '一致する話題はありません。ことばを短くすると見つかることがあります。' }));
      }, 150);
      input.addEventListener('input', run);
      U.fill(body, input, h('div', { class: 'sr-filters' }, openBtn), out);
      run();
      return { focus: () => input.focus() };
    },
  });
  function snippet(text, q) {
    const n = U.normalize(text), nq = U.normalize(q);
    const i = n.indexOf(nq);
    const s = Math.max(0, i - 20);
    const frag = h('span', { class: 'sr-text' });
    frag.append((s > 0 ? '…' : '') + text.slice(s, i), h('mark', { text: text.slice(i, i + q.length) }), text.slice(i + q.length, i + q.length + 40) + (i + q.length + 40 < text.length ? '…' : ''));
    return frag;
  }

  // ── 宿題の一覧 ───────────────────────────────────────────────
  P.register({
    id: 'homeworks', label: '宿題', title: '宿題の一覧', icon: 'fa-list-check', order: 30, group: 'main', wide: true,
    hint: 'すべての話題の宿題を期限順に',
    badge: () => { const n = MN.q.openHomeworkCount(MN.ui.state.userId); return n || null; },
    render(body) {
      let who = 'me', state = 'open';
      const paint = () => {
        const today = MN.ui.state.date;
        let list = S.all('homeworks').filter((x) => (state === 'open' ? !x.done : x.done) && (who === 'all' || x.assigneeId === MN.ui.state.userId));
        list.sort((a, b) => ((a.due || '9999') < (b.due || '9999') ? -1 : 1));
        const groups = state === 'open'
          ? [['期限切れ', 'fa-circle-exclamation', 'status-danger', (x) => x.due && x.due < today], ['今日まで', 'fa-hourglass-half', 'status-open', (x) => x.due === today], ['今後', 'fa-regular fa-calendar', '', (x) => x.due && x.due > today], ['期限なし', 'fa-regular fa-calendar', '', (x) => !x.due]]
          : [['完了', 'fa-circle-check', 'status-done', () => true]];
        const seg = (val, cur, label, set) => h('button', { 'aria-pressed': String(val === cur), on: { click: () => { set(val); paint(); } } }, label);
        U.fill(body, 
          h('div', { class: 'hw-filters' },
            h('div', { class: 'segmented' }, seg('me', who, '自分の', (v) => { who = v; }), seg('all', who, '全員の', (v) => { who = v; })),
            h('div', { class: 'segmented' }, seg('open', state, '未完', (v) => { state = v; }), seg('done', state, '完了', (v) => { state = v; }))),
          who === 'me' && !MN.ui.me() ? h('div', { class: 'notice notice-warn' }, U.icon('fa-user'), '右上で自分を選ぶと「自分の」宿題を表示できます。') : null,
          h('div', { class: 'hint', text: list.length + ' 件（' + U.fmtDate(today) + ' 時点）' }));
        groups.forEach(([label, icon, cls, fn]) => {
          const items = list.filter(fn);
          if (!items.length) return;
          body.append(h('div', { class: 'side-section' }, h('h3', { class: cls }, U.icon(icon), ' ' + label + '（' + items.length + '）'),
            items.map((x) => {
              const t = S.get('topics', x.topicId);
              return h('div', { class: 'hwl' + (x.done ? ' is-done' : '') },
                h('button', { class: 'hw-check', role: 'checkbox', 'aria-checked': String(!!x.done), title: x.done ? '未完に戻す' : '完了にする', on: { click: () => MN.homework.toggle(x.id) } }, U.icon(x.done ? 'fa-circle-check' : 'fa-regular fa-circle')),
                h('button', { class: 'hwl-main', title: '話題を開く', on: { click: () => t && MN.nav.openTopic(t.id) } },
                  h('div', { class: 'hwl-text', text: x.text }),
                  h('div', { class: 'hw-meta' }, MN.person(x.assigneeId), MN.dueChip(x)),
                  h('div', { class: 'hwl-topic' }, U.icon('fa-regular fa-file-lines'), ' ' + (t ? t.title || '（無題）' : '（削除された話題）'))));
            })));
        });
        if (!list.length) body.append(h('div', { class: 'empty empty-sm' }, U.icon('fa-mug-hot'), h('div', { text: state === 'open' ? '未完の宿題はありません' : '完了した宿題はまだありません' })));
      };
      paint();
      const offs = [MN.bus.on('data:change', (e) => { if (e.ops.some((o) => o.col === 'homeworks' || o.col === 'topics')) paint(); }), MN.bus.on('ui:change', (e) => { if (e.key === 'userId' || e.key === 'date') paint(); })];
      return { destroy: () => offs.forEach((f) => f()) };
    },
  });

  // ── メンバー（マスタ） ─────────────────────────────────────────
  P.register({
    id: 'members', label: 'メンバー', title: 'メンバー（出席・担当の候補）', icon: 'fa-users', order: 40, group: 'main',
    render(body) {
      const input = h('input', { class: 'input grow', placeholder: '名前（例：山田 太郎）', 'aria-label': '追加するメンバーの名前' });
      const add = () => {
        const name = input.value.trim();
        if (!name) return;
        if (MN.q.members().some((m) => m.name === name)) { MN.toast.show({ text: '「' + name + '」はすでに登録されています', kind: 'warn' }); input.select(); return; }
        const list = MN.q.members();
        const m = { id: U.uid('mb'), name, active: true, order: list.length ? Math.max(...list.map((x) => x.order || 0)) + 1 : 1, colorIndex: list.length % 8 };
        S.put('members', m);
        if (!MN.ui.state.userId) MN.ui.set('userId', m.id);
        input.value = '';
        input.focus();
        setTimeout(() => MN.flash(body.querySelector('[data-id="' + m.id + '"]')), 20);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
      const listBox = h('div', { class: 'mb-list' });
      const paint = () => {
        const list = MN.q.members();
        U.clear(listBox);
        if (!list.length) { listBox.append(h('div', { class: 'empty empty-sm', text: 'まだ誰もいません。名前を入れて Enter で追加します（続けて入力できます）。' })); return; }
        list.forEach((m) => {
          const name = h('input', { class: 'mb-name', value: m.name, 'aria-label': m.name + 'の名前', on: { change: (e) => { const v = e.target.value.trim(); if (v) { S.patch('members', m.id, { name: v }); MN.flash(e.target); } else e.target.value = m.name; }, keydown: (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); } } });
          const more = h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '操作', 'aria-label': m.name + 'の操作', on: { click: () => MN.menu(more, [
            { label: m.active === false ? '朝会の対象に戻す' : '朝会の対象から外す（異動など）', icon: m.active === false ? 'fa-user-check' : 'fa-user-minus', onClick: () => S.patch('members', m.id, { active: m.active === false }) },
            'sep',
            { label: '削除する', icon: 'fa-trash-can', danger: true, onClick: () => { const snap = S.snapshot('members', [m.id]); S.del('members', m.id); MN.toast.show({ text: m.name + ' を削除しました（過去の記録の名前は「削除」と表示されます）', kind: 'warn', undo: () => S.restore(snap) }); } },
          ], { align: 'right' }) } }, U.icon('fa-ellipsis-vertical'));
          listBox.append(h('div', { class: 'mb-item' + (m.active === false ? ' is-inactive' : ''), dataset: { id: m.id } },
            MN.avatar(m), name,
            m.active === false ? h('span', { class: 'chip', title: '出席や担当の候補に出ません' }, U.icon('fa-user-minus'), '対象外') : null,
            m.id === MN.ui.state.userId ? h('span', { class: 'chip chip-cat', text: '自分' }) : null,
            m.isSample ? h('span', { class: 'chip', title: 'サンプルのデータです', text: 'サンプル' }) : null,
            more));
        });
      };
      U.fill(body, 
        h('div', { class: 'mb-add' }, input, h('button', { class: 'btn btn-primary', on: { click: add } }, U.icon('fa-plus'), '追加')),
        h('div', { class: 'hint', text: 'Enter で追加し、そのまま次の人を入力できます。出席は全員が出席の扱いで、欠席者だけを外します。' }),
        listBox);
      paint();
      const off = MN.bus.on('data:change', (e) => { if (e.ops.some((o) => o.col === 'members') && !listBox.contains(document.activeElement)) paint(); });
      return { focus: () => input.focus(), destroy: off };
    },
  });

  // ── サンプルデータ ─────────────────────────────────────────────
  P.register({
    id: 'samples', label: 'サンプル', title: 'サンプルデータ', icon: 'fa-flask', order: 80, group: 'util', wide: true,
    hint: '動作を確かめる',
    render(body) {
      const paint = () => {
        const n = MN.q.sampleCount();
        U.fill(body, 
          h('div', { class: 'notice' }, U.icon('fa-circle-info'), h('div', {}, 'サンプルを読み込むと、今日を基準にした日付で話題・コメント・宿題が入ります。自分で作ったデータはそのまま残ります。')),
          h('div', { class: 'side-section' }, h('h3', { text: '読み込むパターン' }),
            MN.registries.samples.list().map((s) => h('div', { class: 'smp' },
              h('div', { class: 'smp-icon' }, U.icon(s.icon)),
              h('div', { class: 'smp-main' }, h('strong', { text: s.label }), h('div', { class: 'hint', text: s.description })),
              h('button', { class: 'btn btn-sm', on: { click: () => MN.samples.load([s.id]) } }, U.icon('fa-download'), '読み込む'))),
            h('button', { class: 'btn btn-primary btn-block', style: { marginTop: '8px' }, on: { click: () => MN.samples.load(MN.registries.samples.list().map((s) => s.id)) } }, U.icon('fa-download'), 'すべてのパターンを読み込む')),
          h('div', { class: 'side-section' }, h('h3', { text: '同時編集を体験する' }),
            h('div', { class: 'hint', text: 'ほかのメンバーが同じ話題を見て、コメントを書き込む様子を再現します。別のタブでこの画面を開いても、即時に同期します。' }),
            h('button', { class: 'btn btn-block', style: { marginTop: '8px' }, disabled: !MN.ui.state.topicId || MN.q.members().length < 2, on: { click: () => MN.samples.simulateColleague() } }, U.icon('fa-user-group'), 'ほかの人の書き込みを再現する'),
            !MN.ui.state.topicId || MN.q.members().length < 2 ? h('div', { class: 'hint', text: '話題を選び、メンバーが 2 人以上いると使えます。' }) : null),
          h('div', { class: 'side-section' }, h('h3', { text: 'サンプルだけを消す' }),
            h('button', { class: 'btn btn-block btn-danger', disabled: !n, on: { click: () => MN.samples.clear() } }, U.icon('fa-broom'), n ? 'サンプル ' + n + ' 件を消す' : 'サンプルはありません'),
            h('div', { class: 'hint', text: '消した直後は［元に戻す］で戻せます。' })));
      };
      paint();
      const offs = [MN.bus.on('data:change', paint), MN.bus.on('ui:change', (e) => { if (e.key === 'topicId') paint(); })];
      return { destroy: () => offs.forEach((f) => f()) };
    },
  });

  // ── 表示設定 ─────────────────────────────────────────────────
  P.register({
    id: 'settings', label: '表示', title: '表示と操作する人', icon: 'fa-sliders', order: 90, group: 'util',
    render(body) {
      const paint = () => {
        const seg = (key, val, label) => h('button', { 'aria-pressed': String(MN.ui.state[key] === val), on: { click: () => { MN.ui.set(key, val); paint(); } } }, label);
        U.fill(body, 
          h('div', { class: 'side-section' }, h('h3', { text: '表示の密度' }),
            h('div', { class: 'segmented' }, seg('density', 'compact', 'コンパクト'), seg('density', 'standard', '標準'), seg('density', 'comfortable', 'ゆったり')),
            h('div', { class: 'hint', text: '文字の大きさと余白を一緒に切り替えます。' })),
          h('div', { class: 'side-section' }, h('h3', { text: '日付の送り（← →）' }),
            h('div', { class: 'segmented' }, seg('skipWeekend', true, '土日を飛ばす'), seg('skipWeekend', false, '毎日'))),
          h('div', { class: 'side-section' }, h('h3', { text: '操作する人（体験用）' }),
            h('div', { class: 'hint', text: 'コメントや宿題は、ここで選んだ人の名前で記録されます。サーバー版ではログインに置き換えます。' }),
            h('div', { class: 'menu', style: { marginTop: '6px' } }, MN.q.members({ activeOnly: true }).map((m) => h('button', { class: 'menu-item', 'aria-selected': String(m.id === MN.ui.state.userId), on: { click: () => { MN.ui.set('userId', m.id); paint(); } } },
              MN.avatar(m, { size: 'sm' }), h('span', { class: 'grow', text: m.name }), m.id === MN.ui.state.userId ? U.icon('fa-check') : null))),
            !MN.q.members().length ? h('div', { class: 'empty empty-sm', text: '先に［メンバー］を登録してください。' }) : null),
          h('div', { class: 'side-section' }, h('h3', { text: '保存と同期' }),
            h('div', { class: 'hint' }, '保存先：' + (S.adapter ? S.adapter.label : '—')),
            h('div', { class: 'hint' }, '同期：' + (MN.realtime.mode === 'tab' ? '同じ PC の別タブと即時同期（サーバー版では全員と同期）' : 'このブラウザでは同期できません'))));
      };
      paint();
      const off = MN.bus.on('data:change', (e) => { if (e.ops.some((o) => o.col === 'members')) paint(); });
      return { destroy: off };
    },
  });

  // ── 使い方 ──────────────────────────────────────────────────
  P.register({
    id: 'help', label: '使い方', title: '使い方', icon: 'fa-circle-question', order: 100, group: 'util', wide: true,
    render(body) {
      const KEY = 'asa-note-help';
      const chapters = MN.registries.help.list();
      let cur = localStorage.getItem(KEY) || chapters[0].id;
      const input = h('input', { class: 'input input-block', type: 'search', placeholder: 'ことばで章を探す', 'aria-label': '章を探す' });
      const toc = h('div', { class: 'help-toc' });
      const page = h('article', { class: 'help-page' });
      const paint = () => {
        const q = U.normalize(input.value.trim());
        const list = chapters.filter((c) => !q || U.normalize(c.title + c.body.join(' ')).includes(q));
        U.append(U.clear(toc), list.map((c) => h('button', { class: 'chip' + (c.id === cur ? ' chip-cat' : ''), on: { click: () => { cur = c.id; try { localStorage.setItem(KEY, cur); } catch (e) { /* 覚えられなくても表示は続ける */ } paint(); } } }, c.title)));
        if (!list.length) toc.append(h('span', { class: 'hint', text: '一致する章はありません' }));
        const c = MN.registries.help.get(cur) || chapters[0];
        U.append(U.clear(page), [h('h2', { text: c.title }), c.body.map((p) => h('p', { html: p }))]);
      };
      input.addEventListener('input', paint);
      U.fill(body, input, toc, page);
      paint();
    },
  });

  // 使い方の章（機能を足したら、ここにも足す）
  [
    { id: 'quick', order: 1, title: '3 分で使う', body: [
      '<b>1.</b> 左の［メンバー］で朝会の参加者を登録します（名前を入れて Enter、続けて次の人）。',
      '<b>2.</b> 右上の<b>［話題を追加］</b>で、共有したい話題（不具合・連絡など）を 1 ページ作ります。資料は本文にブロックとして貼ります。',
      '<b>3.</b> 朝会で共有したら、右の<b>スレッド</b>にコメントを書き、必要なら<b>宿題</b>（担当・期限）を付けます。',
      '<b>4.</b> 片付いたら<b>［クローズする］</b>。未完の話題は翌日以降も一覧の「継続中」に出続けます。',
      'まず試すなら、左下の［サンプル］から読み込むのが早道です。サンプルだけを消すこともできます。'] },
    { id: 'days', order: 2, title: '日付と話題', body: [
      '話題は<b>起票した日</b>に属します。前日以前に起票してまだクローズしていない話題は、その日の一覧の<b>「継続中」</b>に「○日目」と一緒に表示されます。',
      '日付の移動：上部の <kbd>←</kbd> <kbd>→</kbd> ボタン（<kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd>）、日付をクリックして年月日を入力、または左の［日付］のカレンダー。',
      'コメントは<b>表示中の日付</b>の発言として記録され、スレッドでは日付ごとに区切られます。'] },
    { id: 'blocks', order: 3, title: '資料を貼る（ブロック）', body: [
      '<b>メモ</b>：自由に書けます。「- 」で箇条書き。',
      '<b>表</b>：Excel で範囲をコピーし <kbd>Ctrl</kbd>+<kbd>V</kbd>。Tab で右、Enter で下へ。列幅は内容に合わせて自動で決まり、見出しの右端をドラッグで変えられます。Excel・CSV ファイルのドロップでも作れます（値のみ）。',
      '<b>スライド</b>：パワポを［ファイル］→［エクスポート］→［PDF］で保存し、その PDF をドロップ。枠の中で <kbd>←</kbd> <kbd>→</kbd> でページ送り、右下のつまみで大きさを変えられます。',
      '<b>画像</b>：何枚でも貼れます。カルーセル（1 枚ずつ）と並べて表示を切り替え、クリックで拡大（ホイールで拡大・ドラッグで移動）。',
      'ブロックは左端の <i class="fa-solid fa-grip-vertical"></i> をつかんで並べ替え、<i class="fa-solid fa-table-columns"></i> で半分の幅にして横に並べられます。'] },
    { id: 'thread', order: 4, title: 'スレッドと宿題', body: [
      'コメントは文字と画像（<kbd>Ctrl</kbd>+<kbd>V</kbd>・ドロップ・選択）で書けます。<kbd>Ctrl</kbd>+<kbd>Enter</kbd> で送信。',
      '宿題は「内容 → 担当 → 期限 → 追加」の順に Enter で進みます。期限は年 4 桁・月日 2 桁で自動で次の欄へ移ります。',
      '宿題がすべて完了すると、話題をクローズするか案内します。クローズ・宿題の追加や完了は、スレッドに記録として残ります。',
      '左の［宿題］では、すべての話題の宿題を期限順（期限切れ・今日まで・今後）に確認できます。'] },
    { id: 'attend', order: 5, title: '出席', body: [
      '一覧の上の「出席 ○ / ○ 名」を押し、<b>欠席した人だけ</b>をクリックで外します。全員出席なら何もしなくて構いません。'] },
    { id: 'together', order: 6, title: '複数人で使う', body: [
      'この試作では、同じ PC で別のタブを開くと、変更が即時に同期します。話題を見ている人は顔アイコンで表示されます。',
      'サーバー版では、保存先をサーバーに、同期を WebSocket に差し替えて、全員でリアルタイムに編集できるようにする予定です。'] },
    { id: 'keys', order: 7, title: 'キーボード操作', body: [
      '<kbd>Alt</kbd>+<kbd>N</kbd>：話題を追加 ／ <kbd>Ctrl</kbd>+<kbd>K</kbd>：検索 ／ <kbd>Alt</kbd>+<kbd>←</kbd>/<kbd>→</kbd>：前後の日 ／ <kbd>Alt</kbd>+<kbd>Home</kbd>：今日',
      '一覧では <kbd>↑</kbd> <kbd>↓</kbd> で話題を切り替え。パネルは <kbd>Esc</kbd> で閉じます。'] },
  ].forEach((c) => MN.registries.help.register(c));
})();
