/* =====================================================================
   daylist.js — その日の話題一覧（出席・この日の話題・継続中の話題）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  let root;

  function statusChip(t) {
    return t.status === 'closed'
      ? h('span', { class: 'chip status-done' }, U.icon('fa-circle-check'), 'クローズ')
      : h('span', { class: 'chip status-open' }, U.icon('fa-circle-half-stroke'), '未完');
  }
  MN.statusChip = statusChip;

  function categoryChip(t) {
    const c = MN.registries.categories.get(t.categoryId) || MN.registries.categories.list()[0];
    return h('span', { class: 'chip chip-cat' }, U.icon(c.icon), c.label);
  }
  MN.categoryChip = categoryChip;

  function item(t, date, continuing) {
    const st = MN.q.topicStats(t, date);
    const selected = t.id === MN.ui.state.topicId;
    const viewers = MN.realtime.viewersOf(t.id);
    const el = h('button', {
      class: 'dl-item' + (selected ? ' is-selected' : '') + (t.status === 'closed' ? ' is-closed' : ''),
      'aria-current': selected ? 'true' : null,
      dataset: { id: t.id },
      on: { click: () => MN.ui.set('topicId', t.id) },
    },
      h('div', { class: 'dl-row' }, categoryChip(t), statusChip(t),
        continuing ? h('span', { class: 'dl-age', title: U.fmtDate(t.date) + ' に起票' }, U.icon('fa-clock-rotate-left'), st.day + '日目') : null),
      h('div', { class: 'dl-title', text: t.title || '（無題の話題）' }),
      h('div', { class: 'dl-meta' },
        MN.person(t.ownerId),
        h('span', { class: 'grow' }),
        st.hwTotal ? h('span', { class: 'dl-stat' + (st.hwOpen ? ' status-open' : ' status-done'), title: '宿題：未完 ' + st.hwOpen + ' 件／全 ' + st.hwTotal + ' 件' }, U.icon('fa-list-check'), (st.hwTotal - st.hwOpen) + '/' + st.hwTotal) : null,
        h('span', { class: 'dl-stat', title: 'コメント ' + st.comments + ' 件（この日 ' + st.commentsOn + ' 件）' }, U.icon('fa-regular fa-comment'), String(st.comments)),
        viewers.length ? h('span', { class: 'avatar-stack', title: '閲覧中' }, viewers.slice(0, 3).map((v) => MN.avatar(v.userId, { size: 'sm', live: true }))) : null)
    );
    return el;
  }

  function attendanceRow(date) {
    const members = MN.q.members({ activeOnly: true });
    const att = MN.q.attendance(date);
    const absent = att.absentIds.filter((id) => members.some((m) => m.id === id));
    const present = members.filter((m) => !absent.includes(m.id));
    const btn = h('button', { class: 'dl-attend', title: '出席を記録する（欠席者を外す）', on: { click: () => openAttendance(btn, date) } },
      U.icon('fa-user-check'),
      h('span', { class: 'dl-attend-text' }, members.length ? '出席 ' + present.length + ' / ' + members.length + ' 名' : 'メンバー未登録'),
      absent.length ? h('span', { class: 'dl-absent', text: '欠席：' + absent.map((id) => MN.q.member(id).name.split(/\s/)[0]).join('、') }) : h('span', { class: 'dl-absent', text: members.length ? '全員出席' : '' }),
      U.icon('fa-pen', 'dl-edit'));
    return btn;
  }

  /** 出席：全員を出席として表示し、欠席者だけをクリックで外す */
  function openAttendance(anchor, date) {
    const box = h('div', { class: 'attend' });
    const paint = () => {
      const att = MN.q.attendance(date);
      const members = MN.q.members({ activeOnly: true });
      U.fill(box, 
        h('div', { class: 'attend-head' }, h('strong', { text: U.fmtDate(date) + ' の出席' }), h('span', { class: 'hint', text: 'クリックで 出席 ⇄ 欠席' })),
        members.length ? h('div', { class: 'attend-grid' }, members.map((m) => {
          const isAbsent = att.absentIds.includes(m.id);
          return h('button', {
            class: 'attend-chip' + (isAbsent ? ' is-absent' : ''), 'aria-pressed': String(!isAbsent), dataset: { id: m.id },
            on: { click: (e) => toggle(m.id, e.currentTarget) },
          }, MN.avatar(m, { size: 'sm' }), h('span', { class: 'attend-name', text: m.name }),
            isAbsent ? h('span', { class: 'attend-state status-danger' }, U.icon('fa-user-xmark'), '欠席') : h('span', { class: 'attend-state status-done' }, U.icon('fa-check'), '出席'));
        })) : h('div', { class: 'empty empty-sm', text: 'メンバーがいません。［メンバー］から登録してください。' }),
        h('div', { class: 'attend-foot' },
          h('button', { class: 'btn btn-sm', on: { click: () => setAll([]) } }, U.icon('fa-users'), '全員出席に戻す'))
      );
    };
    const save = (absentIds) => MN.store.put('attendance', Object.assign({}, MN.q.attendance(date), { absentIds }));
    const toggle = (id) => {
      const cur = MN.q.attendance(date).absentIds.slice();
      const i = cur.indexOf(id);
      if (i >= 0) cur.splice(i, 1); else cur.push(id);
      save(cur);
      paint();
      const el = box.querySelector('[data-id="' + id + '"]');
      MN.flash(el);
    };
    const setAll = (ids) => { save(ids); paint(); };
    paint();
    MN.popover.open(anchor, box, { width: 340 });
  }

  function section(title, icon, list, date, continuing, emptyText, hint) {
    const d = h('details', { class: 'fold dl-section', open: true },
      h('summary', {}, U.icon('fa-chevron-right', 'fold-caret'), U.icon(icon), h('span', { class: 'grow', text: title }), h('span', { class: 'count', text: list.length + ' 件' })),
      hint ? h('div', { class: 'dl-hint', text: hint }) : null,
      list.length ? h('div', { class: 'dl-list' }, list.map((t) => item(t, date, continuing))) : h('div', { class: 'empty empty-sm', text: emptyText }));
    return d;
  }

  function render() {
    const date = MN.ui.state.date;
    U.clear(root);
    if (!MN.ui.state.listOpen) {
      root.classList.add('is-collapsed');
      const { today, continuing } = MN.q.topicsForDate(date);
      root.append(h('button', { class: 'collapsed-strip', title: '話題の一覧を開く', on: { click: () => MN.ui.set('listOpen', true) } },
        U.icon('fa-angles-right'), U.icon('fa-list-ul'), h('span', { class: 'strip-count', text: String(today.length + continuing.length) })));
      return;
    }
    root.classList.remove('is-collapsed');
    const { today, continuing } = MN.q.topicsForDate(date);
    root.append(
      h('div', { class: 'pane-head' }, U.icon('fa-list-ul'), h('span', { class: 'grow', text: U.fmtDate(date) + ' の話題' }),
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '一覧を閉じて本文を広くする', 'aria-label': '一覧を閉じる', on: { click: () => MN.ui.set('listOpen', false) } }, U.icon('fa-angles-left'))),
      attendanceRow(date),
      h('div', { class: 'dl-body scroll', tabindex: '-1' },
        section('この日の話題', 'fa-file-lines', today, date, false, U.isWeekend(date) ? 'この日は休日です。話題はありません。' : 'この日の話題はまだありません。上の［話題を追加］から作れます。'),
        section('継続中', 'fa-arrows-rotate', continuing, date, true, '前日以前から続いている未完の話題はありません。', '前日以前に起票し、まだクローズしていない話題です。'))
    );
  }

  function scrollToSelected() {
    const el = root.querySelector('.dl-item.is-selected');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  MN.daylist = {
    init() {
      root = document.getElementById('daylist');
      render();
      MN.bus.on('ui:change', (e) => { if (['date', 'topicId', 'listOpen', 'userId'].includes(e.key)) { render(); scrollToSelected(); } });
      MN.bus.on('data:change', (e) => {
        render();
        // ほかの人の変更は、どこが変わったかを動きで示す
        if (e.origin === 'remote') e.ops.forEach((o) => { const id = o.col === 'topics' ? o.entity && o.entity.id : o.entity && o.entity.topicId; if (id) MN.flash(root.querySelector('[data-id="' + id + '"]')); });
      });
      MN.bus.on('presence:change', render);
    },
    move(dir) {
      const ids = Array.from(root.querySelectorAll('.dl-item')).map((x) => x.dataset.id);
      if (!ids.length) return;
      const i = ids.indexOf(MN.ui.state.topicId);
      const next = ids[U.clamp(i + dir, 0, ids.length - 1)];
      MN.ui.set('topicId', next);
      const el = root.querySelector('[data-id="' + next + '"]');
      if (el) el.focus();
    },
    flash(id) { MN.flash(root.querySelector('[data-id="' + id + '"]')); },
  };
})();
