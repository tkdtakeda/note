/* =====================================================================
   blocks/memo.js — メモ（自由に書ける文章）ブロック
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;

  MN.registries.blocks.register({
    id: 'memo', label: 'メモ', icon: 'fa-align-left', order: 10, resize: 'none',
    hint: '文章を自由に書く（太字・箇条書き・見出し）',
    create() { return { html: '' }; },

    render(ctx, body, tools) {
      const ed = h('div', {
        class: 'memo', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'メモ',
        'data-placeholder': 'ここに書く（Excel の表を貼ると表ブロック、画像を貼ると画像ブロックになります）',
      });
      ed.innerHTML = U.sanitizeHtml(ctx.block.data.html || '');
      const save = U.debounce(() => ctx.update({ data: { html: U.sanitizeHtml(ed.innerHTML) } }), 400);
      ed.addEventListener('input', save);
      ed.addEventListener('blur', () => save.flush());

      // 強調は <mark> で囲む（保存時に style 属性は外すため）
      const highlight = () => {
        const sel = window.getSelection();
        if (!sel.rangeCount || sel.isCollapsed || !ed.contains(sel.anchorNode)) { MN.toast.show({ text: '強調したい文字を選んでから押してください', kind: 'info' }); return; }
        const txt = sel.toString().replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
        document.execCommand('insertHTML', false, '<mark>' + txt + '</mark>');
        save();
      };
      // 書式（よく使うものだけ。Ctrl+B なども使える）
      const fmt = (cmd, val) => { ed.focus(); document.execCommand(cmd, false, val); save(); };
      tools.append(
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '太字 (Ctrl+B)', 'aria-label': '太字', on: { mousedown: (e) => e.preventDefault(), click: () => fmt('bold') } }, U.icon('fa-bold')),
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '箇条書き', 'aria-label': '箇条書き', on: { mousedown: (e) => e.preventDefault(), click: () => fmt('insertUnorderedList') } }, U.icon('fa-list-ul')),
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '見出し', 'aria-label': '見出し', on: { mousedown: (e) => e.preventDefault(), click: () => fmt('formatBlock', document.queryCommandValue('formatBlock') === 'h3' ? 'div' : 'h3') } }, U.icon('fa-heading')),
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '強調（黄色の印）', 'aria-label': '強調', on: { mousedown: (e) => e.preventDefault(), click: () => highlight() } }, U.icon('fa-highlighter'))
      );

      // 貼り付け：画像 → 画像ブロック、Excel の範囲 → 表ブロック、それ以外は書式を外した文字
      ed.addEventListener('paste', (e) => {
        const files = MN.files.fromClipboard(e);
        if (files.length) { e.preventDefault(); ctx.routeFiles(files); return; }
        const rows = MN.registries.blocks.get('table').parseClipboard(e);
        if (rows) {
          e.preventDefault();
          ctx.insertAfter('table', { rows, header: true, widths: null }, { title: '貼り付けた表' });
          MN.toast.show({ text: 'Excel の範囲を表ブロックとして貼り付けました（' + rows.length + ' 行 × ' + rows[0].length + ' 列）' });
          return;
        }
        const text = e.clipboardData.getData('text/plain');
        if (text) { e.preventDefault(); document.execCommand('insertText', false, text); }
      });
      // 「- 」「* 」で箇条書きを始める
      ed.addEventListener('keyup', (e) => {
        if (e.key !== ' ') return;
        const sel = window.getSelection();
        const node = sel.anchorNode;
        if (node && node.nodeType === 3 && /^[-*・]\s$/.test(node.textContent.slice(0, sel.anchorOffset))) {
          node.textContent = node.textContent.slice(2);
          document.execCommand('insertUnorderedList');
          save();
        }
      });
      body.append(ed);
      return { focus: () => { ed.focus(); placeCaretEnd(ed); }, destroy: () => save.flush() };
    },

    /** 検索用の文字（検索パネルが使う） */
    text(data) { return U.stripHtml(data.html); },
  });

  function placeCaretEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
})();
