/* =====================================================================
   e2e-check.js — ブラウザで実際に動かして確かめる（本体とは別：基本設計 13）
   使い方：node tests/e2e-check.js
     ・Playwright が必要です（require('playwright')）。
     ・ネットにつながらない環境では、環境変数 LIB_DIR に次のフォルダを置くと、
       CDN の代わりにそこから読み込みます。
         LIB_DIR/fa/package/  … @fortawesome/fontawesome-free@6.5.1
         LIB_DIR/pj/package/  … pdfjs-dist@3.11.174
         LIB_DIR/xl/package/  … xlsx@0.18.5（テスト用の xlsx 作成にも使う）
     ・スクリーンショットは OUT_DIR（既定：tests/out）に保存します。
   ===================================================================== */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SP = process.env.LIB_DIR || path.join(__dirname, 'lib');
const OUT = process.env.OUT_DIR || path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const INDEX = 'file://' + path.resolve(__dirname, '..', 'index.html');
const MAP = [
  ['https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.5.1/', SP + '/fa/package/'],
  ['https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/', SP + '/pj/package/'],
  ['https://cdn.jsdelivr.net/npm/xlsx@0.18.5/', SP + '/xl/package/'],
];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  await ctx.route('https://cdn.jsdelivr.net/**', async (route) => {
    const u = route.request().url();
    const m = MAP.find(([p]) => u.startsWith(p));
    if (!m || !fs.existsSync(SP)) return m && !fs.existsSync(SP) ? route.continue() : route.abort();
    const f = m[1] + u.slice(m[0].length);
    const ct = f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'application/javascript' : f.endsWith('.woff2') ? 'font/woff2' : 'font/ttf';
    route.fulfill({ path: f, headers: { 'access-control-allow-origin': '*', 'content-type': ct } });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(INDEX);
  await page.waitForTimeout(800);
  await page.screenshot({ path: OUT + '/01-empty.png' });
  await page.click('text=すべてのパターンを読み込む');
  await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/02-loaded.png' });
  await page.click('.side-close');
  await page.click('.dl-item:has-text("品質レポート")');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/03-materials.png' });
  await page.click('.sl-stage'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.screenshot({ path: OUT + '/04-slide3.png' });
  await page.click('.dl-item:has-text("E-1024")');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/05-bug.png' });
  // 宿題を追加する流れ
  await page.fill('.hw-add input.input', 'テスト用の宿題');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // ピッカーを開く
  await page.keyboard.press('Enter'); // 先頭を選ぶ
  await page.keyboard.type('20261210');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  // コメント
  await page.fill('.composer-text', 'テストのコメントです');
  await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/06-after-input.png' });
  // 拡大表示
  await page.click('.im-img');
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/07-lightbox.png' });
  await page.keyboard.press('Escape');
  // 新しい話題
  await page.click('#cta');
  await page.keyboard.type('新しい話題のテスト');
  await page.keyboard.press('Enter');
  await page.keyboard.type('本文のメモです');
  await page.waitForTimeout(600);
  await page.screenshot({ path: OUT + '/08-new-topic.png' });
  // パネル
  for (const id of ['日付', '宿題', 'メンバー', '使い方']) {
    await page.click('.rail-btn:has-text("' + id + '")');
    await page.waitForTimeout(250);
    await page.screenshot({ path: OUT + '/09-panel-' + id + '.png' });
  }
  await page.click('.rail-btn:has-text("検索")');
  await page.keyboard.type('えらー');
  await page.waitForTimeout(400);
  await page.screenshot({ path: OUT + '/10-search.png' });
  // 出席
  await page.click('.side-close');
  await page.click('.dl-attend');
  await page.waitForTimeout(200);
  await page.screenshot({ path: OUT + '/11-attend.png' });
  await page.keyboard.press('Escape');
  // サンプルだけを消す
  await page.click('.rail-btn:has-text("サンプル")');
  await page.click('text=/サンプル \\d+ 件を消す/');
  await page.waitForTimeout(500);
  const left = await page.evaluate(() => ({ topics: MN.store.count('topics'), samples: MN.q.sampleCount(), titles: MN.store.all('topics').map(t => t.title) }));
  console.log('after clear', JSON.stringify(left));
  await page.screenshot({ path: OUT + '/12-cleared.png' });
  console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
