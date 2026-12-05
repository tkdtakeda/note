/* =====================================================================
   blocks/table.js — 表ブロック（Excel の範囲を Ctrl+V で貼れる）
   ・値だけを扱う（書式・数式はサーバー版で対応予定）
   ・列幅は内容に合わせてカラムごとに自動で決める（基本設計 1-10）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const XLSX_SRC = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
  const XLSX_SRI = 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw';
  const MIN_W = 56, MAX_W = 320;

  // ── 貼り付けデータの読み取り ──────────────────────────────────────
  /** TSV（Excel のコピー）を行列に。"…" で囲まれたセル内の改行・タブにも対応 */
  function parseDelimited(text, sep) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function normalizeRows(rows) {
    const w = Math.max(1, ...rows.map((r) => r.length));
    return rows.map((r) => Array.from({ length: w }, (_, i) => (r[i] == null ? '' : String(r[i]))));
  }
  function parseClipboard(e) {
    const cd = e.clipboardData;
    if (!cd) return null;
    const html = cd.getData('text/html');
    if (html && /<table/i.test(html)) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const trs = Array.from(doc.querySelectorAll('tr'));
      const rows = trs.map((tr) => Array.from(tr.children).map((td) => td.innerText != null ? td.textContent.replace(/\s+\n/g, '\n').trim() : ''));
      if (rows.length && (rows.length > 1 || rows[0].length > 1)) return normalizeRows(rows);
    }
    const text = cd.getData('text/plain');
    if (text && text.includes('\t')) {
      const rows = parseDelimited(text.replace(/\r?\n$/, ''), '\t');
      if (rows.length) return normalizeRows(rows);
    }
    return null;
  }

  // ── 列幅の自動計算：見出し・セルを実際のフォントで測る ──────────────────
  function autoWidths(rows, header) {
    const cs = getComputedStyle(document.documentElement);
    const size = cs.getPropertyValue('--font-size-body').trim() || '14px';
    const pad = parseFloat(cs.getPropertyValue('--table-cell-padding-x')) * 2 + 10;
    const fam = cs.getPropertyValue('--font-family');
    const cols = rows[0] ? rows[0].length : 0;
    const out = [];
    for (let c = 0; c < cols; c++) {
      let w = 0;
      rows.forEach((r, i) => {
        const lines = String(r[c] || '').split('\n');
        lines.forEach((ln) => { w = Math.max(w, U.measureText(ln, (header && i === 0 ? '600 ' : '') + size + ' ' + fam)); });
      });
      out.push(Math.round(U.clamp(w + pad, MIN_W, MAX_W)));
    }
    return out;
  }

  MN.registries.blocks.register({
    id: 'table', label: '表', icon: 'fa-table', order: 20, resize: 'height',
    hint: 'Excel の範囲を貼り付ける・表を作る',
    create() { return { rows: [], header: true, widths: null }; },
    parseClipboard,

    render(ctx, body, tools) {
      let data = U.clone(ctx.block.data);
      if (!data.rows) data.rows = [];
      let cur = { r: 0, c: 0 };
      const wrap = h('div', { class: 'tbl-wrap scroll' });
      const save = U.debounce(() => ctx.update({ data: { rows: data.rows, header: data.header, widths: data.widths } }), 400);
      const info = h('span', { class: 'hint tbl-info' });

      const commitStructure = () => { save.flush(); ctx.update({ data: { rows: data.rows, header: data.header, widths: data.widths } }); draw(); };

      const draw = () => {
        U.clear(wrap);
        info.textContent = data.rows.length ? data.rows.length + ' 行 × ' + data.rows[0].length + ' 列' : '';
        if (!data.rows.length) { wrap.append(emptyState()); return; }
        const widths = autoWidths(data.rows, data.header).map((w, i) => (data.widths && data.widths[i]) || w);
        const table = h('table', { class: 'tbl' + (data.header ? ' has-header' : '') });
        table.append(h('colgroup', {}, h('col', { style: { width: '36px' } }), widths.map((w) => h('col', { style: { width: w + 'px' } }))));
        const tb = h('tbody');
        data.rows.forEach((row, r) => {
          const tr = h('tr', { class: data.header && r === 0 ? 'tbl-head' : '' }, h('th', { class: 'tbl-rownum', text: data.header ? (r === 0 ? '' : String(r)) : String(r + 1) }));
          row.forEach((v, c) => {
            const td = h(data.header && r === 0 ? 'th' : 'td', {
              class: U.isNumeric(v) ? 'num' : '', contenteditable: 'plaintext-only', spellcheck: false, tabindex: '0',
              dataset: { r: String(r), c: String(c) }, title: String(v).length > 40 ? String(v) : null,
            });
            td.textContent = v;
            if (data.header && r === 0) td.append(colHandle(c, widths));
            tr.append(td);
          });
          tb.append(tr);
        });
        table.append(tb);
        table.style.width = (36 + widths.reduce((a, b) => a + b, 0)) + 'px';
        wrap.append(table);
      };

      /** 見出しの右端をドラッグして列幅を変える（ダブルクリックで自動に戻す） */
      const colHandle = (c, widths) => {
        const hd = h('span', { class: 'tbl-colresize', title: 'ドラッグで列幅を変える（ダブルクリックで自動）', contenteditable: 'false' });
        hd.addEventListener('pointerdown', (e) => {
          e.preventDefault(); e.stopPropagation();
          hd.setPointerCapture(e.pointerId);
          const sx = e.clientX, sw = widths[c];
          const col = wrap.querySelectorAll('col')[c + 1];
          const table = wrap.querySelector('table');
          const base = parseFloat(table.style.width) - sw;
          let w = sw;
          const move = (ev) => { w = Math.round(U.clamp(sw + ev.clientX - sx, 40, 800)); col.style.width = w + 'px'; table.style.width = (base + w) + 'px'; };
          const up = () => {
            hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up);
            data.widths = (data.widths || []).slice(); data.widths[c] = w; save();
          };
          hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up);
        });
        hd.addEventListener('dblclick', (e) => { e.stopPropagation(); if (data.widths) { data.widths[c] = null; commitStructure(); } });
        return hd;
      };

      const emptyState = () => {
        const zone = h('div', { class: 'dropzone tbl-empty', tabindex: '0', title: 'ここを選んで Ctrl+V' },
          U.icon('fa-table'),
          h('div', {}, h('strong', { text: 'Excel で範囲をコピーし、ここを選んで ' }), h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'V' })),
          h('div', { class: 'hint', text: 'Excel・CSV ファイルのドロップや選択でも作れます（値だけを取り込みます）' }),
          h('div', { class: 'empty-actions' },
            h('button', { class: 'btn btn-sm', on: { click: () => { data.rows = normalizeRows([['項目', '内容', '備考'], ['', '', ''], ['', '', '']]); commitStructure(); focusCell(1, 0); } } }, U.icon('fa-plus'), '空の表を作る（3 × 3）'),
            h('button', { class: 'btn btn-sm', on: { click: async () => { const f = await MN.files.pick('.xlsx,.xls,.xlsm,.csv', false); if (f[0]) importInto(f[0]); } } }, U.icon('fa-file-excel'), 'ファイルを選ぶ')));
        zone.addEventListener('paste', (e) => { const rows = parseClipboard(e); if (rows) { e.preventDefault(); data.rows = rows; commitStructure(); MN.toast.show({ text: rows.length + ' 行 × ' + rows[0].length + ' 列を貼り付けました' }); } else { MN.toast.show({ text: '表の形のデータではありませんでした。Excel でセル範囲をコピーしてください。', kind: 'info' }); } });
        MN.files.dropTarget(zone, (files) => { if (files[0]) importInto(files[0]); });
        return zone;
      };

      const importInto = async (file) => {
        try {
          const rows = await readSheetFile(file);
          data.rows = rows; data.widths = null;
          commitStructure();
          MN.toast.show({ text: file.name + ' から ' + rows.length + ' 行 × ' + rows[0].length + ' 列を取り込みました（値のみ）' });
        } catch (err) { MN.toast.show({ text: '取り込めませんでした：' + err.message, kind: 'error', duration: 8000 }); }
      };

      const focusCell = (r, c) => {
        const el = wrap.querySelector('[data-r="' + r + '"][data-c="' + c + '"]');
        if (el) el.focus();
      };

      // セルの編集とキーボード操作（Excel と同じ：Tab で右、Enter で下）
      wrap.addEventListener('focusin', (e) => {
        const td = e.target.closest('[data-r]');
        if (!td) return;
        cur = { r: Number(td.dataset.r), c: Number(td.dataset.c) };
        // 変えられる部分（文字）を全選択する。空のセルは先頭にカーソルを置く
        const tn = td.firstChild && td.firstChild.nodeType === 3 ? td.firstChild : null;
        const range = document.createRange();
        if (tn) range.selectNodeContents(tn); else { range.setStart(td, 0); range.collapse(true); }
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(range);
      });
      wrap.addEventListener('input', (e) => {
        const td = e.target.closest('[data-r]');
        if (!td) return;
        data.rows[td.dataset.r][td.dataset.c] = cellText(td);
        td.classList.toggle('num', U.isNumeric(cellText(td)));
        save();
      });
      wrap.addEventListener('keydown', (e) => {
        const td = e.target.closest('[data-r]');
        if (!td || e.isComposing) return;
        const r = Number(td.dataset.r), c = Number(td.dataset.c);
        const R = data.rows.length, C = data.rows[0].length;
        if (e.key === 'Enter' && e.altKey) { e.preventDefault(); document.execCommand('insertText', false, '\n'); return; }
        if (e.key === 'Tab') {
          e.preventDefault();
          if (e.shiftKey) { if (c > 0) focusCell(r, c - 1); else if (r > 0) focusCell(r - 1, C - 1); return; }
          if (c < C - 1) focusCell(r, c + 1);
          else if (r < R - 1) focusCell(r + 1, 0);
          else { save.flush(); data.rows.push(Array(C).fill('')); commitStructure(); focusCell(r + 1, 0); }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (e.shiftKey) { if (r > 0) focusCell(r - 1, c); }
          else if (r < R - 1) focusCell(r + 1, c);
          else { save.flush(); data.rows.push(Array(C).fill('')); commitStructure(); focusCell(r + 1, c); }
        } else if (e.key === 'ArrowDown' && r < R - 1) { e.preventDefault(); focusCell(r + 1, c); }
        else if (e.key === 'ArrowUp' && r > 0) { e.preventDefault(); focusCell(r - 1, c); }
        else if (e.key === 'Escape') td.blur();
      });
      wrap.addEventListener('paste', (e) => {
        const td = e.target.closest('[data-r]');
        if (!td) return;
        const rows = parseClipboard(e);
        if (!rows) return;
        e.preventDefault();
        save.flush();
        const r0 = Number(td.dataset.r), c0 = Number(td.dataset.c);
        const needR = r0 + rows.length, needC = c0 + rows[0].length;
        const C = Math.max(data.rows[0].length, needC);
        data.rows = data.rows.map((row) => row.concat(Array(C - row.length).fill('')));
        while (data.rows.length < needR) data.rows.push(Array(C).fill(''));
        rows.forEach((row, i) => row.forEach((v, j) => { data.rows[r0 + i][c0 + j] = v; }));
        commitStructure();
        MN.toast.show({ text: rows.length + ' 行 × ' + rows[0].length + ' 列を貼り付けました' });
      });

      // 表の操作
      const ops = h('button', { class: 'btn btn-sm btn-ghost', title: '行・列の追加と削除', on: { click: () => {
        const has = data.rows.length > 0;
        const R = data.rows.length, C = has ? data.rows[0].length : 0;
        MN.menu(ops, [
          { label: '下に行を追加', icon: 'fa-arrow-down', disabled: !has, reason: '表がまだありません', onClick: () => { save.flush(); data.rows.splice(cur.r + 1, 0, Array(C).fill('')); commitStructure(); focusCell(cur.r + 1, cur.c); } },
          { label: '右に列を追加', icon: 'fa-arrow-right', disabled: !has, reason: '表がまだありません', onClick: () => { save.flush(); data.rows.forEach((row) => row.splice(cur.c + 1, 0, '')); if (data.widths) data.widths.splice(cur.c + 1, 0, null); commitStructure(); focusCell(cur.r, cur.c + 1); } },
          { label: '選んでいる行を削除（' + (cur.r + 1) + ' 行目）', icon: 'fa-trash-can', danger: true, disabled: R <= 1, reason: '最後の 1 行は消せません', onClick: () => removeAt('row') },
          { label: '選んでいる列を削除（' + (cur.c + 1) + ' 列目）', icon: 'fa-trash-can', danger: true, disabled: C <= 1, reason: '最後の 1 列は消せません', onClick: () => removeAt('col') },
          'sep',
          { label: data.header ? '1 行目を見出しにしない' : '1 行目を見出しにする', icon: 'fa-heading', disabled: !has, onClick: () => { data.header = !data.header; commitStructure(); } },
          { label: '列幅をすべて自動に戻す', icon: 'fa-arrows-left-right', disabled: !has, onClick: () => { data.widths = null; commitStructure(); } },
          { label: '表を空にする', icon: 'fa-eraser', danger: true, disabled: !has, onClick: () => { const prev = U.clone(data.rows); data.rows = []; commitStructure(); MN.toast.show({ text: '表を空にしました', kind: 'warn', undo: () => { data.rows = prev; commitStructure(); } }); } },
        ]);
      } } }, U.icon('fa-table-cells'), '行・列');
      const removeAt = (kind) => {
        save.flush();
        const prev = U.clone(data);
        if (kind === 'row') data.rows.splice(cur.r, 1);
        else { data.rows.forEach((row) => row.splice(cur.c, 1)); if (data.widths) data.widths.splice(cur.c, 1); }
        commitStructure();
        MN.toast.show({ text: (kind === 'row' ? '行' : '列') + 'を削除しました', kind: 'warn', undo: () => { data = prev; commitStructure(); } });
      };
      tools.append(info, ops);
      body.append(wrap);
      draw();
      const onDensity = MN.bus.on('ui:change', (e) => { if (e.key === 'density') draw(); });
      return {
        focus: () => { if (data.rows.length) focusCell(data.header && data.rows.length > 1 ? 1 : 0, 0); else { const z = wrap.querySelector('.tbl-empty'); if (z) z.focus(); } },
        destroy: () => { save.flush(); onDensity(); },
      };
    },

    /** ページにドロップされた Excel・CSV を、新しい表ブロックに取り込む */
    async importFile(topicId, blockId, file) {
      try {
        const rows = await readSheetFile(file);
        MN.topics.updateBlock(topicId, blockId, { data: { rows, header: true, widths: null }, size: null });
        MN.toast.show({ text: file.name + ' から ' + rows.length + ' 行 × ' + rows[0].length + ' 列を取り込みました（値のみ）' });
      } catch (err) { MN.toast.show({ text: '取り込めませんでした：' + err.message, kind: 'error', duration: 8000 }); }
    },
    text(data) { return (data.rows || []).map((r) => r.join(' ')).join(' '); },
  });

  function cellText(td) {
    let s = '';
    td.childNodes.forEach((n) => { if (!(n.classList && n.classList.contains('tbl-colresize'))) s += n.textContent; });
    return s;
  }

  async function readSheetFile(file) {
    if (/\.csv$/i.test(file.name)) {
      const text = await file.text();
      const rows = parseDelimited(text.replace(/^﻿/, '').replace(/\r?\n$/, ''), ',');
      if (!rows.length) throw new Error('中身が空です');
      return normalizeRows(rows);
    }
    const close = MN.toast.show({ text: file.name + ' を読み込んでいます…（Excel 読み込み部品を準備中）', kind: 'info', duration: 20000 });
    try {
      await MN.loadScript(XLSX_SRC, XLSX_SRI);
      const buf = await file.arrayBuffer();
      const wb = window.XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
      if (!rows.length) throw new Error('最初のシートが空です');
      if (wb.SheetNames.length > 1) MN.toast.show({ text: 'シートが ' + wb.SheetNames.length + ' 枚あります。最初の「' + wb.SheetNames[0] + '」だけを取り込みました', kind: 'info' });
      return normalizeRows(rows.slice(0, 2000));
    } finally { close(); }
  }
})();
