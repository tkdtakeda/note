/* =====================================================================
   app.js — 起動（保存先を開いてから、各画面を組み立てる）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;

  async function boot() {
    const status = document.getElementById('boot');
    try {
      await MN.store.init();
    } catch (e) {
      console.error(e);
      status.textContent = '保存先を開けませんでした：' + e.message;
    }
    // 前回選んでいた人・話題が消えていたら選び直す
    if (MN.ui.state.userId && !MN.q.member(MN.ui.state.userId)) MN.ui.set('userId', (MN.q.members()[0] || {}).id || null);
    if (!MN.ui.state.userId && MN.q.members().length) MN.ui.set('userId', MN.q.members()[0].id);

    MN.shell.init();
    MN.daylist.init();
    MN.topicView.init();
    MN.threadView.init();
    MN.nav.goDate(MN.ui.state.date);

    // データが空なら、まずはサンプルのパネルを開いて試せるようにする
    if (!MN.q.hasAnyData()) MN.panels.open('samples');
    else if (MN.ui.state.panel) MN.panels.open(MN.ui.state.panel);

    // Font Awesome（CDN）が読めないときは、アイコンの代わりに文字ラベルだけで使えることを知らせる
    setTimeout(() => {
      const probe = document.querySelector('.rail-btn i');
      if (probe && getComputedStyle(probe, '::before').content === 'none') {
        document.documentElement.classList.add('no-icons');
        MN.toast.show({ text: 'アイコンを読み込めませんでした（ネットワークに接続されていない可能性）。文字の表示で操作できます。', kind: 'warn', duration: 8000 });
      }
    }, 2500);
    status.remove();
    MN.realtime.announce();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
