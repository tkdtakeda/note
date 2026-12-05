/* =====================================================================
   blocks/slides.js — スライド（パワポ）ブロック
   ・枠の中でページ送りする。右下のつまみで大きさを変える（縦横比は固定）
   ・今：PDF（パワポで「PDF として保存」したもの）または画像を 1 枚ずつのスライドに変換
   ・将来：サーバー側で .pptx を画像に変換し、同じブロックで表示する
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;
  const PDF_SRC = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
  const PDF_SRI = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';
  const PDF_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const MAX_PAGES = 80;
  const jobs = new Map(); // blockId → 変換の進み具合 {done, total, startedAt, name}
  const pos = new Map();  // blockId → 表示中のページ（描き直しても位置を保つ）

  const def = MN.registries.blocks.register({
    id: 'slides', label: 'スライド', icon: 'fa-person-chalkboard', order: 30, resize: 'width',
    hint: 'パワポ（PDF に保存したもの）や画像をページ送りで見せる',
    create() { return { assetIds: [], source: null, fileName: '' }; },

    render(ctx, body, tools) {
      let data = ctx.block.data;
      /** 変換が終わったら、保存された最新の中身で描き直す */
      const reload = () => {
        const t = MN.store.get('topics', ctx.topicId);
        const b = t && t.blocks.find((x) => x.id === ctx.block.id);
        if (b) data = b.data;
      };
      let index = U.clamp(pos.get(ctx.block.id) || 0, 0, Math.max(0, data.assetIds.length - 1));
      let showThumbs = false;
      const stage = h('div', { class: 'sl-stage', tabindex: '0', role: 'region', 'aria-roledescription': 'スライド', 'aria-label': 'スライド（← → でページ送り）' });
      const counter = h('span', { class: 'sl-counter' });
      const thumbs = h('div', { class: 'sl-thumbs scroll' });
      const bar = h('div', { class: 'sl-bar' });
      const wrap = h('div', { class: 'sl' }, stage, bar, thumbs);

      const go = (i) => {
        if (!data.assetIds.length) return;
        index = U.clamp(i, 0, data.assetIds.length - 1);
        pos.set(ctx.block.id, index);
        paint();
      };
      const paint = () => {
        U.clear(stage); U.clear(bar);
        const job = jobs.get(ctx.block.id);
        if (job) { stage.append(progressView(job)); return; }
        if (!data.assetIds.length) { stage.append(emptyState()); bar.hidden = true; thumbs.hidden = true; return; }
        bar.hidden = false;
        const n = data.assetIds.length;
        stage.append(
          h('img', { class: 'sl-img', src: MN.assetUrl(data.assetIds[index]), alt: 'スライド ' + (index + 1) + ' / ' + n, draggable: false }),
          h('button', { class: 'sl-nav sl-prev', title: '前のスライド (←)', 'aria-label': '前のスライド', disabled: index === 0, on: { click: () => go(index - 1) } }, U.icon('fa-chevron-left')),
          h('button', { class: 'sl-nav sl-next', title: '次のスライド (→)', 'aria-label': '次のスライド', disabled: index === n - 1, on: { click: () => go(index + 1) } }, U.icon('fa-chevron-right')));
        counter.textContent = (index + 1) + ' / ' + n;
        U.append(bar, [
          h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '最初へ (Home)', 'aria-label': '最初へ', disabled: index === 0, on: { click: () => go(0) } }, U.icon('fa-backward-step')),
          h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '前へ (←)', 'aria-label': '前へ', disabled: index === 0, on: { click: () => go(index - 1) } }, U.icon('fa-chevron-left')),
          counter,
          h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '次へ (→)', 'aria-label': '次へ', disabled: index === n - 1, on: { click: () => go(index + 1) } }, U.icon('fa-chevron-right')),
          h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '最後へ (End)', 'aria-label': '最後へ', disabled: index === n - 1, on: { click: () => go(n - 1) } }, U.icon('fa-forward-step')),
          h('div', { class: 'sl-progress', title: (index + 1) + ' / ' + n }, h('span', { style: { width: ((index + 1) / n * 100) + '%' } })),
          data.fileName ? h('span', { class: 'hint sl-file', title: data.fileName }, U.icon('fa-regular fa-file'), ' ' + data.fileName) : null,
          h('button', { class: 'btn btn-sm btn-ghost', 'aria-pressed': String(showThumbs), title: '一覧の表示・非表示', on: { click: () => { showThumbs = !showThumbs; paint(); } } }, U.icon('fa-grip'), '一覧'),
          h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '全画面で見る (F)', 'aria-label': '全画面', on: { click: fullscreen } }, U.icon('fa-expand'))]);
        thumbs.hidden = !showThumbs;
        if (showThumbs) {
          U.append(U.clear(thumbs), data.assetIds.map((id, i) => h('button', {
            class: 'sl-thumb' + (i === index ? ' is-current' : ''), title: (i + 1) + ' 枚目', 'aria-current': i === index ? 'true' : null, on: { click: () => go(i) },
          }, h('img', { src: MN.assetUrl(id), alt: '' }), h('span', { text: String(i + 1) }))));
          const curT = thumbs.querySelector('.is-current');
          if (curT) curT.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      };
      const fullscreen = () => { if (document.fullscreenElement) document.exitFullscreen(); else wrap.requestFullscreen && wrap.requestFullscreen().catch(() => {}); };

      stage.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); go(index + 1); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(index - 1); }
        else if (e.key === 'Home') { e.preventDefault(); go(0); }
        else if (e.key === 'End') { e.preventDefault(); go(data.assetIds.length - 1); }
        else if (e.key === 'f' || e.key === 'F') fullscreen();
      });
      // ホイールでもページ送り（Shift なしの縦スクロールはページのスクロールに残す）
      stage.addEventListener('wheel', (e) => { if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); go(index + ((e.deltaX || e.deltaY) > 0 ? 1 : -1)); } }, { passive: false });
      stage.addEventListener('click', (e) => { if (e.target.classList.contains('sl-img')) stage.focus(); });

      const emptyState = () => {
        const zone = h('div', { class: 'dropzone sl-empty' },
          U.icon('fa-person-chalkboard'),
          h('strong', { text: 'パワポの資料をここにドロップ' }),
          h('div', { class: 'hint' }, 'パワポで［ファイル］→［エクスポート］→［PDF］で保存した PDF、またはスライドの画像（複数可）。', h('br'), h('kbd', { text: 'Ctrl' }), '+', h('kbd', { text: 'V' }), ' で画像を貼ることもできます。'),
          h('div', { class: 'empty-actions' }, h('button', { class: 'btn btn-sm', on: { click: async () => { const f = await MN.files.pick('.pdf,image/*,.pptx', true); if (f.length) def.importInto(ctx.topicId, ctx.block.id, f); } } }, U.icon('fa-folder-open'), 'ファイルを選ぶ')));
        zone.tabIndex = 0;
        zone.addEventListener('paste', (e) => { const f = MN.files.fromClipboard(e); if (f.length) { e.preventDefault(); def.importInto(ctx.topicId, ctx.block.id, f); } });
        return zone;
      };
      MN.files.dropTarget(stage, (files) => def.importInto(ctx.topicId, ctx.block.id, files));

      tools.append(h('button', { class: 'btn btn-sm btn-ghost', title: 'スライドを差し替える・追加する', on: { click: async () => {
        const f = await MN.files.pick('.pdf,image/*,.pptx', true);
        if (f.length) def.importInto(ctx.topicId, ctx.block.id, f, { append: true });
      } } }, U.icon('fa-plus'), '追加'));
      body.append(wrap);
      paint();
      const off = MN.bus.on('slides:job', (id) => { if (id === ctx.block.id) { reload(); paint(); } });
      return { focus: () => stage.focus(), destroy: off };
    },

    /** PDF・画像をスライドに変換して、ブロックに入れる */
    async importInto(topicId, blockId, files, opt) {
      if (files.some(MN.files.isPptx)) def.explainPptx();
      const usable = files.filter((f) => MN.files.isPdf(f) || MN.files.isImage(f));
      if (!usable.length) return;
      const job = { done: 0, total: 0, startedAt: Date.now(), name: usable.map((f) => f.name).join('、'), step: '準備中' };
      jobs.set(blockId, job);
      MN.bus.emit('slides:job', blockId);
      const ids = [];
      try {
        for (const f of usable) {
          if (MN.files.isImage(f)) { job.total++; ids.push(...await MN.files.toAssets([f])); job.done++; MN.bus.emit('slides:job', blockId); }
          else ids.push(...await pdfToAssets(f, job, blockId));
        }
        const t = MN.store.get('topics', topicId);
        const b = t && t.blocks.find((x) => x.id === blockId);
        const prevIds = (b && b.data.assetIds) || [];
        const assetIds = opt && opt.append ? prevIds.concat(ids) : ids;
        jobs.delete(blockId);
        MN.topics.updateBlock(topicId, blockId, { data: { assetIds, source: usable.some(MN.files.isPdf) ? 'pdf' : 'images', fileName: usable[0].name } });
        MN.bus.emit('slides:job', blockId);
        MN.toast.show({ text: 'スライド ' + ids.length + ' 枚を取り込みました（' + ((Date.now() - job.startedAt) / 1000).toFixed(1) + ' 秒）' });
      } catch (err) {
        jobs.delete(blockId);
        MN.bus.emit('slides:job', blockId);
        MN.toast.show({ text: 'スライドを取り込めませんでした：' + err.message, kind: 'error', duration: 9000 });
      }
    },

    explainPptx() {
      MN.toast.show({
        text: 'パワポのファイル（.pptx）は、今はそのまま表示できません。パワポで［ファイル］→［エクスポート］→［PDF］で保存し、その PDF を入れてください（サーバー版で直接表示に対応予定）。',
        kind: 'warn', duration: 12000,
      });
    },
    text(data) { return data.fileName || ''; },
  });

  /** 変換中の表示：枚数・割合・経過・最終更新（基本設計 1-14） */
  function progressView(job) {
    const pct = job.total ? Math.round(job.done / job.total * 100) : null;
    const el = h('div', { class: 'sl-job' },
      U.icon('fa-spinner', 'fa-spin'),
      h('strong', { text: 'スライドに変換しています' }),
      h('div', { class: 'hint', text: job.name }),
      h('div', { class: 'progress', style: { width: '60%' } }, h('span', { style: { width: (pct == null ? 8 : pct) + '%' } })),
      h('div', { class: 'hint', text: (job.total ? job.done + ' / ' + job.total + ' 枚、' + pct + '%、' : '') + '現在：' + job.step + '、経過 ' + Math.round((Date.now() - job.startedAt) / 1000) + ' 秒' }));
    return el;
  }

  async function pdfToAssets(file, job, blockId) {
    job.step = 'PDF 読み込み部品を準備中';
    MN.bus.emit('slides:job', blockId);
    await MN.loadScript(PDF_SRC, PDF_SRI);
    const lib = window.pdfjsLib;
    if (!lib) throw new Error('PDF 読み込み部品を使えません');
    lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
    job.step = 'PDF を開いています';
    MN.bus.emit('slides:job', blockId);
    const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    const n = Math.min(pdf.numPages, MAX_PAGES);
    if (pdf.numPages > MAX_PAGES) MN.toast.show({ text: 'ページが多いため、先頭の ' + MAX_PAGES + ' ページだけを取り込みます', kind: 'warn' });
    job.total += n;
    const ids = [];
    for (let p = 1; p <= n; p++) {
      job.step = p + ' ページ目を画像にしています';
      MN.bus.emit('slides:job', blockId);
      const page = await pdf.getPage(p);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 1600 / vp0.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
      const id = U.uid('as');
      MN.store.put('assets', { id, mime: 'image/jpeg', name: file.name + ' p' + p, dataUrl: canvas.toDataURL('image/jpeg', 0.86) });
      ids.push(id);
      job.done++;
      await new Promise((r) => setTimeout(r, 0)); // 画面を固めない
    }
    return ids;
  }
})();
