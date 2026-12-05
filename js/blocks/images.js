/* =====================================================================
   blocks/images.js — 画像ブロック（複数枚・カルーセル／並べて表示・拡大表示）
   と、拡大表示（ライトボックス）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const pos = new Map(); // blockId → 表示中の画像

  // ── 拡大表示（ホイールで拡大・ドラッグで移動・← → で切り替え） ───────────────
  MN.lightbox = {
    open(assetIds, start) {
      if (!assetIds || !assetIds.length) return;
      let i = U.clamp(start || 0, 0, assetIds.length - 1);
      let scale = 1, tx = 0, ty = 0;
      const img = h('img', { class: 'lb-img', alt: '', draggable: false });
      const zoomLabel = h('span', { class: 'lb-zoom' });
      const counter = h('span', { class: 'lb-counter' });
      const strip = h('div', { class: 'lb-strip' });
      const apply = () => { img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')'; zoomLabel.textContent = Math.round(scale * 100) + '%'; };
      const fit = () => { scale = 1; tx = ty = 0; apply(); };
      const zoom = (f, cx, cy) => {
        const ns = U.clamp(scale * f, 0.5, 8);
        const r = stage.getBoundingClientRect();
        const px = (cx == null ? r.width / 2 : cx - r.left) - r.width / 2;
        const py = (cy == null ? r.height / 2 : cy - r.top) - r.height / 2;
        tx = px - (px - tx) * (ns / scale);
        ty = py - (py - ty) * (ns / scale);
        scale = ns;
        apply();
      };
      const show = (n) => {
        i = (n + assetIds.length) % assetIds.length;
        img.src = MN.assetUrl(assetIds[i]);
        counter.textContent = (i + 1) + ' / ' + assetIds.length;
        fit();
        strip.querySelectorAll('button').forEach((b, k) => b.classList.toggle('is-current', k === i));
      };
      const stage = h('div', { class: 'lb-stage' }, img);
      const close = () => { document.removeEventListener('keydown', onKey, true); el.remove(); if (prevFocus) prevFocus.focus(); };
      const btn = (icon, title, fn) => h('button', { class: 'lb-btn', title, 'aria-label': title, on: { click: fn } }, U.icon(icon));
      const multi = assetIds.length > 1;
      const el = h('div', { class: 'lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': '画像の拡大表示' },
        h('div', { class: 'lb-top' }, counter, h('span', { class: 'grow' }),
          btn('fa-magnifying-glass-minus', '縮小 (-)', () => zoom(1 / 1.25)), zoomLabel, btn('fa-magnifying-glass-plus', '拡大 (+)', () => zoom(1.25)),
          btn('fa-compress', '画面に合わせる (0)', fit), btn('fa-xmark', '閉じる (Esc)', close)),
        stage,
        multi ? btn('fa-chevron-left', '前の画像 (←)', () => show(i - 1)) : null,
        multi ? btn('fa-chevron-right', '次の画像 (→)', () => show(i + 1)) : null,
        multi ? strip : null,
        h('div', { class: 'lb-hint', text: 'ホイールで拡大・ドラッグで移動・ダブルクリックで 2 倍／元に戻す' }));
      if (multi) {
        el.querySelectorAll(':scope > .lb-btn')[0].classList.add('lb-prev');
        el.querySelectorAll(':scope > .lb-btn')[1].classList.add('lb-next');
        assetIds.forEach((id, k) => strip.append(h('button', { title: (k + 1) + ' 枚目', on: { click: () => show(k) } }, h('img', { src: MN.assetUrl(id), alt: '' }))));
      }
      stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
      stage.addEventListener('dblclick', (e) => { if (scale > 1.01) fit(); else zoom(2, e.clientX, e.clientY); });
      stage.addEventListener('pointerdown', (e) => {
        if (e.target === stage && scale <= 1.01) { close(); return; } // 背景のクリックで閉じる
        stage.setPointerCapture(e.pointerId);
        const sx = e.clientX - tx, sy = e.clientY - ty;
        stage.classList.add('is-panning');
        const move = (ev) => { tx = ev.clientX - sx; ty = ev.clientY - sy; apply(); };
        const up = () => { stage.removeEventListener('pointermove', move); stage.removeEventListener('pointerup', up); stage.classList.remove('is-panning'); };
        stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', up);
      });
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
        else if (e.key === 'ArrowRight') show(i + 1);
        else if (e.key === 'ArrowLeft') show(i - 1);
        else if (e.key === '+' || e.key === ';') zoom(1.25);
        else if (e.key === '-') zoom(1 / 1.25);
        else if (e.key === '0') fit();
        else return;
        e.preventDefault();
      };
      const prevFocus = document.activeElement;
      document.addEventListener('keydown', onKey, true);
      document.body.append(el);
      show(i);
      el.querySelector('.lb-top .lb-btn:last-child').focus();
    },
  };

  // ── 画像ブロック ──────────────────────────────────────────────
  MN.registries.blocks.register({
    id: 'images', label: '画像', icon: 'fa-images', order: 40, resize: 'height',
    hint: '画像を何枚も貼り、切り替えたり拡大したりする',
    create() { return { assetIds: [], mode: 'carousel' }; },

    render(ctx, body, tools) {
      const data = U.clone(ctx.block.data);
      if (!data.assetIds) data.assetIds = [];
      let index = U.clamp(pos.get(ctx.block.id) || 0, 0, Math.max(0, data.assetIds.length - 1));
      const view = h('div', { class: 'im', tabindex: '0', 'aria-label': '画像（← → で切り替え、Enter で拡大、Ctrl+V で追加）' });

      const save = () => ctx.update({ data: { assetIds: data.assetIds, mode: data.mode } });
      const add = async (files) => {
        const imgs = files.filter(MN.files.isImage);
        if (imgs.length < files.length) MN.toast.show({ text: '画像以外のファイルは入れられません（PDF はスライドブロックへ）', kind: 'info' });
        if (!imgs.length) return;
        const ids = await MN.files.toAssets(imgs);
        data.assetIds = data.assetIds.concat(ids);
        index = data.assetIds.length - ids.length;
        pos.set(ctx.block.id, index);
        save(); paint();
        MN.flash(view);
        MN.toast.show({ text: '画像 ' + ids.length + ' 枚を追加しました（全 ' + data.assetIds.length + ' 枚）' });
      };
      const removeAt = (k) => {
        const prev = data.assetIds.slice();
        data.assetIds.splice(k, 1);
        index = U.clamp(index, 0, Math.max(0, data.assetIds.length - 1));
        save(); paint();
        MN.toast.show({ text: '画像を 1 枚外しました', kind: 'warn', undo: () => { data.assetIds = prev; save(); paint(); } });
      };
      const go = (k) => { if (!data.assetIds.length) return; index = (k + data.assetIds.length) % data.assetIds.length; pos.set(ctx.block.id, index); paint(); };

      /** サムネイル（ドラッグで並べ替え・× で外す） */
      let dragFrom = null;
      const thumb = (id, k, current) => {
        const b = h('div', { class: 'im-thumb' + (current ? ' is-current' : ''), draggable: true, title: (k + 1) + ' 枚目（ドラッグで並べ替え）' },
          h('button', { class: 'im-thumb-btn', 'aria-label': (k + 1) + ' 枚目を表示', on: { click: () => (data.mode === 'grid' ? MN.lightbox.open(data.assetIds, k) : go(k)) } }, h('img', { src: MN.assetUrl(id), alt: '' })),
          h('button', { class: 'im-x', title: 'この画像を外す', 'aria-label': 'この画像を外す', on: { click: () => removeAt(k) } }, U.icon('fa-xmark')));
        b.addEventListener('dragstart', (e) => { dragFrom = k; e.dataTransfer.setData('text/x-image', String(k)); e.dataTransfer.effectAllowed = 'move'; });
        b.addEventListener('dragover', (e) => { if (dragFrom != null) { e.preventDefault(); b.classList.add('drop-before'); } });
        b.addEventListener('dragleave', () => b.classList.remove('drop-before'));
        b.addEventListener('drop', (e) => {
          if (dragFrom == null) return;
          e.preventDefault(); e.stopPropagation();
          const [m] = data.assetIds.splice(dragFrom, 1);
          data.assetIds.splice(dragFrom < k ? k - 1 : k, 0, m);
          dragFrom = null; save(); paint();
        });
        b.addEventListener('dragend', () => { dragFrom = null; });
        return b;
      };
      const addTile = () => h('button', { class: 'im-add', title: '画像を追加（ファイルを選ぶ）', on: { click: async () => add(await MN.files.pick('image/*', true)) } }, U.icon('fa-plus'), h('span', { text: '追加' }));

      const paint = () => {
        U.clear(view);
        const n = data.assetIds.length;
        modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === data.mode)));
        if (!n) {
          view.append(h('div', { class: 'dropzone im-empty' }, U.icon('fa-images'),
            h('div', {}, h('strong', { text: '画像をドロップ、またはここを選んで ' }), h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'V' })),
            h('div', { class: 'hint', text: '何枚でも入れられます。スクリーンショットの貼り付けが便利です。' }),
            h('div', { class: 'empty-actions' }, h('button', { class: 'btn btn-sm', on: { click: async () => add(await MN.files.pick('image/*', true)) } }, U.icon('fa-folder-open'), 'ファイルを選ぶ'))));
          return;
        }
        if (data.mode === 'grid') {
          view.append(h('div', { class: 'im-grid scroll' }, data.assetIds.map((id, k) => thumb(id, k, false)), addTile()));
          return;
        }
        const main = h('div', { class: 'im-main' },
          h('img', { class: 'im-img', src: MN.assetUrl(data.assetIds[index]), alt: (index + 1) + ' / ' + n + ' 枚目', title: 'クリックで拡大', draggable: false, on: { click: () => MN.lightbox.open(data.assetIds, index) } }),
          n > 1 ? h('button', { class: 'sl-nav sl-prev', title: '前の画像 (←)', 'aria-label': '前の画像', on: { click: () => go(index - 1) } }, U.icon('fa-chevron-left')) : null,
          n > 1 ? h('button', { class: 'sl-nav sl-next', title: '次の画像 (→)', 'aria-label': '次の画像', on: { click: () => go(index + 1) } }, U.icon('fa-chevron-right')) : null,
          h('span', { class: 'im-counter', text: (index + 1) + ' / ' + n }),
          h('button', { class: 'im-zoom', title: '拡大して見る (Enter)', 'aria-label': '拡大', on: { click: () => MN.lightbox.open(data.assetIds, index) } }, U.icon('fa-magnifying-glass-plus')));
        const strip = h('div', { class: 'im-strip scroll' }, data.assetIds.map((id, k) => thumb(id, k, k === index)), addTile());
        view.append(main, strip);
        const cur = strip.querySelector('.is-current');
        if (cur) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      };

      view.addEventListener('keydown', (e) => {
        if (e.target !== view) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
        else if (e.key === 'Enter') { e.preventDefault(); MN.lightbox.open(data.assetIds, index); }
      });
      view.addEventListener('paste', (e) => { const f = MN.files.fromClipboard(e); if (f.length) { e.preventDefault(); add(f); } });
      MN.files.dropTarget(view, add);

      const modeBtns = [
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', dataset: { mode: 'carousel' }, title: '1 枚ずつ大きく（カルーセル）', 'aria-label': 'カルーセル', on: { click: () => { data.mode = 'carousel'; save(); paint(); } } }, U.icon('fa-panorama')),
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', dataset: { mode: 'grid' }, title: '並べて表示', 'aria-label': '並べて表示', on: { click: () => { data.mode = 'grid'; save(); paint(); } } }, U.icon('fa-grip')),
      ];
      tools.append(h('span', { class: 'segmented-mini' }, modeBtns), h('button', { class: 'btn btn-sm btn-ghost', title: '画像を追加', on: { click: async () => add(await MN.files.pick('image/*', true)) } }, U.icon('fa-plus'), '追加'));
      body.append(view);
      paint();
      return { focus: () => view.focus() };
    },
    text() { return ''; },
  });
})();
