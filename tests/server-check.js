const { chromium } = require('playwright');
const fs = require('fs');
/* =====================================================================
   server-check.js — サーバー版をブラウザ 2 つで動かして確かめる
   使い方：
     1) サーバーを起動：server/target/release/asa-note-server --port 8099 --data <空のフォルダ>
     2) BASE_URL=http://localhost:8099/ DATA_DIR=<同じフォルダ> LIB_DIR=<CDN の代わり> node tests/server-check.js
   確かめること：全データの読み込み・画像のフォルダ保存・WebSocket 同期・
     コメント検索（コメント日／投稿日）・スレッドの並び替え・競合・サンプルだけを消す
   ===================================================================== */
const path = require('path');
const SP = process.env.LIB_DIR || path.join(__dirname, 'lib');
const URL = process.env.BASE_URL || 'http://localhost:8080/';
const DATA = process.env.DATA_DIR || '';
const OUT = process.env.OUT_DIR || path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const assetFiles = () => (DATA ? fs.readdirSync(path.join(DATA, 'assets')).filter((f) => !f.startsWith('.')).length : '(DATA_DIR 未指定)');
const MAP = [
  ['https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.5.1/', SP + '/fa/package/'],
  ['https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/', SP + '/pj/package/'],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch();
  const mk = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await ctx.route('https://cdn.jsdelivr.net/**', (route) => {
      const u = route.request().url(); const m = MAP.find(([p]) => u.startsWith(p));
      if (!m || !fs.existsSync(SP)) return m ? route.continue() : route.abort();
      const f = m[1] + u.slice(m[0].length);
      route.fulfill({ path: f, headers: { 'access-control-allow-origin': '*', 'content-type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'application/javascript' : 'font/woff2' } });
    });
    const p = await ctx.newPage();
    p.errors = [];
    p.on('console', (m) => { if (m.type() === 'error') p.errors.push(name + ': ' + m.text()); });
    p.on('pageerror', (e) => p.errors.push(name + ' pageerror: ' + e.message));
    await p.goto(URL); await sleep(1200);
    return p;
  };
  const a = await mk('A');
  console.log('mode A', await a.evaluate(() => MN.store.mode));
  await a.click('text=すべてのパターンを読み込む'); await sleep(1500);
  const b = await mk('B');
  console.log('B topics', await b.evaluate(() => MN.store.all('topics').length), 'A topics', await a.evaluate(() => MN.store.all('topics').length));
  console.log('assets on disk', assetFiles());
  console.log('asset url sample', await a.evaluate(() => (MN.store.all('assets')[0] || {}).url));
  // realtime: A adds comment, B sees it
  const tid = await a.evaluate(() => MN.store.all('topics').find((t) => t.id === 'smp_tp_w3').id);
  await a.evaluate((tid) => MN.store.commit([{ col: 'comments', op: 'put', entity: { id: 'cm_rt1', topicId: tid, date: MN.ui.state.date, authorId: 'smp_mb_1', kind: 'comment', text: 'リアルタイム同期テスト ぎじろく', assetIds: [] } }]), tid);
  await sleep(1000);
  console.log('B got realtime comment', await b.evaluate(() => !!MN.store.get('comments', 'cm_rt1')));
  // server search API both fields
  const api = async (qs) => (await (await fetch(URL + 'api/comments/search?' + qs)).json());
  const r1 = await api('q=' + encodeURIComponent('追記') + '&field=meeting&sort=asc');
  const r2 = await api('q=' + encodeURIComponent('追記') + '&field=posted&sort=asc');
  console.log('meeting order', r1.engine, r1.ids, '\nposted order ', r2.engine, r2.ids);
  const r3 = await api('q=' + encodeURIComponent('ギジロク'));
  console.log('kana-normalized search', r3.engine, r3.ids);
  // UI search panel
  await b.keyboard.press('Control+k'); await sleep(400);
  await b.fill('.src-form input[type=search]', '追記'); await sleep(800);
  console.log('panel summary:', await b.textContent('.src-summary'));
  await b.click('.src-form .segmented button:has-text("投稿日")'); await sleep(800);
  console.log('panel summary posted:', await b.textContent('.src-summary'));
  await b.screenshot({ path: OUT + '/srv-1-search.png' });
  await b.click('.src-item >> nth=0'); await sleep(800);
  await b.keyboard.press('Escape'); await sleep(300);
  await b.screenshot({ path: OUT + '/srv-2-focus.png' });
  console.log('other-date chips in thread', await b.locator('.cm-other').count());
  await b.click('.th-title button:has-text("投稿日順")'); await sleep(400);
  console.log('posted-mode day labels', await b.locator('.cm-day-label').allTextContents());
  await b.screenshot({ path: OUT + '/srv-3-posted-order.png' });
  // conflict: B edits stale version
  const res = await b.evaluate(async () => {
    const t = MN.store.get('topics', 'smp_tp_w3');
    const stale = Object.assign({}, t, { title: 'Bの古い編集', version: t.version });
    const r = await fetch('/api/ops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId: 'x', ops: [{ col: 'topics', op: 'put', entity: stale }] }) });
    return r.json();
  });
  console.log('stale put -> conflicts', res.conflicts.length, 'applied', res.applied.length);
  // clear samples from A, B follows
  await a.evaluate(() => MN.samples.clear()); await sleep(1500);
  console.log('after clear A/B topics', await a.evaluate(() => MN.store.all('topics').length), await b.evaluate(() => MN.store.all('topics').length));
  await sleep(500);
  console.log('assets on disk after clear', assetFiles());
  console.log('ERRORS', [...a.errors, ...b.errors]);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
