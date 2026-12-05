/* =====================================================================
   samples.js — サンプルデータ（パターンごとに登録・読み込み・サンプルだけを消す）
   ・日付は「今日」を基準にした営業日で作るので、いつ開いても新しく見える
   ・id を固定しているので、何度読み込んでも重複しない
   ・画像とスライドは SVG で作る（ネットワーク不要）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const S = MN.store;

  /** 今日（休日なら直前の平日）から n 営業日前 */
  function bd(n) {
    let d = U.todayISO();
    while (U.isWeekend(d)) d = U.addDays(d, -1);
    let k = n;
    while (k > 0) { d = U.addDays(d, -1); if (!U.isWeekend(d)) k--; }
    return d;
  }
  const at = (date, hh, mm) => U.parseISO(date).getTime() + (hh * 60 + mm) * 60000;

  // ── SVG の絵 ─────────────────────────────────────────────────
  const svgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const FONT = 'font-family="Yu Gothic UI, Meiryo, sans-serif"';

  function slideSvg(o) {
    let body = '';
    if (o.bullets) body = o.bullets.map((b, i) => '<circle cx="110" cy="' + (262 + i * 72) + '" r="7" fill="#2f5b96"/><text x="136" y="' + (272 + i * 72) + '" font-size="32" fill="#1c2531" ' + FONT + '>' + esc(b) + '</text>').join('');
    if (o.bars) {
      const max = Math.max(...o.bars.map((b) => b[1]));
      body = o.bars.map((b, i) => {
        const hgt = Math.round(b[1] / max * 300), x = 140 + i * 160;
        return '<rect x="' + x + '" y="' + (560 - hgt) + '" width="96" height="' + hgt + '" rx="6" fill="' + (i === o.bars.length - 1 ? '#c26a14' : '#3d6aa8') + '"/>' +
          '<text x="' + (x + 48) + '" y="' + (548 - hgt) + '" font-size="26" text-anchor="middle" fill="#1c2531" ' + FONT + '>' + b[1] + '</text>' +
          '<text x="' + (x + 48) + '" y="600" font-size="24" text-anchor="middle" fill="#3c4959" ' + FONT + '>' + esc(b[0]) + '</text>';
      }).join('') + '<line x1="120" y1="560" x2="1160" y2="560" stroke="#bac5d3" stroke-width="2"/>';
    }
    if (o.cover) body = '<text x="640" y="380" font-size="64" text-anchor="middle" font-weight="bold" fill="#1b3961" ' + FONT + '>' + esc(o.title) + '</text><text x="640" y="450" font-size="30" text-anchor="middle" fill="#3c4959" ' + FONT + '>' + esc(o.sub || '') + '</text>';
    return svgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">' +
      '<rect width="1280" height="720" fill="#ffffff"/>' +
      (o.cover ? '<rect width="1280" height="720" fill="#eef3fa"/><rect x="0" y="560" width="1280" height="160" fill="#2f5b96"/>' : '<rect width="1280" height="120" fill="#2f5b96"/><text x="70" y="78" font-size="42" font-weight="bold" fill="#ffffff" ' + FONT + '>' + esc(o.title) + '</text>') +
      body +
      '<text x="1210" y="' + (o.cover ? 650 : 690) + '" font-size="22" text-anchor="end" fill="' + (o.cover ? '#ffffff' : '#6a798d') + '" ' + FONT + '>' + o.page + ' / ' + o.total + '　品質保証グループ</text></svg>');
  }

  function shotSvg(kind, label) {
    const head = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" viewBox="0 0 1200 760"><rect width="1200" height="760" fill="#e9eef4"/>';
    const win = (title) => '<rect x="60" y="50" width="1080" height="660" rx="10" fill="#ffffff" stroke="#bac5d3"/><rect x="60" y="50" width="1080" height="54" rx="10" fill="#d7dee8"/><text x="90" y="86" font-size="24" fill="#3c4959" ' + FONT + '>' + esc(title) + '</text>';
    if (kind === 'error') {
      return svgUrl(head + win('業務ポータル - ログイン') +
        '<rect x="300" y="210" width="600" height="320" rx="12" fill="#ffffff" stroke="#b8402f" stroke-width="3"/>' +
        '<circle cx="600" cy="300" r="44" fill="#b8402f"/><path d="M580 280 L620 320 M620 280 L580 320" stroke="#fff" stroke-width="10" stroke-linecap="round"/>' +
        '<text x="600" y="400" font-size="32" text-anchor="middle" fill="#1c2531" font-weight="bold" ' + FONT + '>エラーが発生しました</text>' +
        '<text x="600" y="446" font-size="24" text-anchor="middle" fill="#3c4959" ' + FONT + '>' + esc(label || 'コード E-1024：セッションを確認できません') + '</text>' +
        '<rect x="530" y="470" width="140" height="40" rx="6" fill="#2f5b96"/><text x="600" y="498" font-size="20" text-anchor="middle" fill="#fff" ' + FONT + '>閉じる</text></svg>');
    }
    if (kind === 'graph') {
      const pts = [420, 410, 430, 405, 415, 640, 690, 470, 430, 425, 600, 650, 440].map((y, i) => (140 + i * 75) + ',' + y).join(' ');
      return svgUrl(head + win(label || '監視画面 - 応答時間') +
        [200, 300, 400, 500, 600].map((y) => '<line x1="120" y1="' + y + '" x2="1100" y2="' + y + '" stroke="#e9eef4" stroke-width="2"/>').join('') +
        '<rect x="480" y="150" width="140" height="520" fill="#fdf5e4"/><rect x="900" y="150" width="140" height="520" fill="#fdf5e4"/>' +
        '<polyline points="' + pts + '" fill="none" stroke="#2f5b96" stroke-width="5" stroke-linejoin="round"/>' +
        '<text x="550" y="180" font-size="22" text-anchor="middle" fill="#8d5f08" ' + FONT + '>9:00 前後</text><text x="970" y="180" font-size="22" text-anchor="middle" fill="#8d5f08" ' + FONT + '>13:00 前後</text>' +
        '<text x="130" y="700" font-size="20" fill="#6a798d" ' + FONT + '>8:00</text><text x="1060" y="700" font-size="20" fill="#6a798d" ' + FONT + '>17:00</text></svg>');
    }
    if (kind === 'log') {
      const lines = ['08:58:12 INFO  login ok user=u1043', '09:01:47 WARN  session lookup slow 2310ms', '09:01:49 ERROR E-1024 session not found user=u2210', '09:02:03 ERROR E-1024 session not found user=u0871', '09:02:10 INFO  cache refresh start', '09:02:31 INFO  cache refresh done (21s)', '09:05:02 INFO  login ok user=u2210'];
      return svgUrl(head + win(label || 'サーバーのログ（抜粋）') + '<rect x="90" y="130" width="1020" height="550" rx="6" fill="#1c2531"/>' +
        lines.map((l, i) => '<text x="120" y="' + (190 + i * 64) + '" font-size="26" fill="' + (/ERROR/.test(l) ? '#f19a8c' : /WARN/.test(l) ? '#f2c46b' : '#bccfe9') + '" font-family="Consolas, monospace">' + esc(l) + '</text>').join('') + '</svg>');
    }
    // photo：現場の写真の代わり（棚と箱）
    const hue = { a: '#3d6aa8', b: '#2a8796', c: '#c26a14', d: '#5b7d2a' }[label] || '#3d6aa8';
    return svgUrl('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#dde7f4"/>' +
      '<rect x="0" y="600" width="1200" height="200" fill="#bac5d3"/>' +
      [0, 1, 2].map((r) => '<rect x="150" y="' + (150 + r * 150) + '" width="900" height="14" fill="#6a798d"/>' +
        [0, 1, 2, 3, 4].map((c) => '<rect x="' + (180 + c * 170) + '" y="' + (60 + r * 150) + '" width="130" height="90" rx="4" fill="' + (c === (r + 2) % 5 ? hue : '#8eaed8') + '" opacity=".9"/>').join('')).join('') +
      '<text x="60" y="760" font-size="34" fill="#1c2531" ' + FONT + '>' + esc({ a: '倉庫 A 列（整理前）', b: '倉庫 A 列（整理後）', c: '返品置き場', d: '新しいラベル' }[label] || '写真') + '</text></svg>');
  }

  // ── 作るときの共通部品 ───────────────────────────────────────────
  function builder() {
    const ops = [];
    const put = (col, e) => { ops.push({ col, op: 'put', entity: Object.assign({ isSample: true }, e) }); return e; };
    return {
      ops, put,
      asset: (id, dataUrl, name) => put('assets', { id, mime: 'image/svg+xml', name, dataUrl }).id,
      topic: (o) => put('topics', Object.assign({ status: 'open', closedDate: null, categoryId: 'share', createdAt: at(o.date, 8, 50) }, o)),
      comment: (id, topicId, date, authorId, text, o) => put('comments', Object.assign({ id, topicId, date, authorId, text, kind: 'comment', assetIds: [], createdAt: at(date, 9, 5 + (Number(id.slice(-2)) || 0)) }, o)),
      event: (id, topicId, date, authorId, text, mm) => put('comments', { id, topicId, date, authorId, text, kind: 'event', assetIds: [], createdAt: at(date, 9, mm || 20) }),
      hw: (o) => put('homeworks', Object.assign({ done: false, doneDate: null }, o)),
    };
  }
  const memo = (html, title) => ({ id: U.uid('bk'), type: 'memo', span: 'full', size: null, title: title || '', data: { html } });
  const M = (n) => 'smp_mb_' + n;
  const NAMES = ['佐藤 健', '鈴木 美咲', '高橋 翔', '田中 由紀', '伊藤 大輔', '渡辺 彩', '山本 拓也', '中村 さくら'];

  function members(b) {
    NAMES.forEach((name, i) => b.put('members', { id: M(i + 1), name, active: true, order: i + 1, colorIndex: i }));
  }

  // ── パターン 1：1 週間の朝会 ────────────────────────────────────
  MN.registries.samples.register({
    id: 'week', order: 10, icon: 'fa-calendar-week', label: '1 週間の朝会（基本）',
    description: 'メンバー 8 人・5 日分の出席と、連絡・共有・相談の話題。クローズ済みと継続中が混ざります。',
    build(b) {
      members(b);
      [[4, [M(7)]], [3, []], [2, [M(4), M(8)]], [1, [M(2)]], [0, []]].forEach(([n, abs]) => b.put('attendance', { id: bd(n), date: bd(n), absentIds: abs }));
      b.topic({ id: 'smp_tp_w1', date: bd(4), title: '年末年始の休暇申請の締め切り', categoryId: 'notice', ownerId: M(1), status: 'closed', closedDate: bd(2),
        blocks: [memo('<div>年末年始の休暇申請は<b>' + U.fmtDate(bd(0)) + 'まで</b>に勤怠システムから提出してください。</div><ul><li>代休を使う人は備考欄に振替元の日付を書く</li><li>当番表は来週配ります</li></ul>')] });
      b.comment('smp_cm_w101', 'smp_tp_w1', bd(4), M(5), '当番表はいつ頃出ますか？');
      b.comment('smp_cm_w102', 'smp_tp_w1', bd(4), M(1), '来週の水曜に出します。');
      b.comment('smp_cm_w103', 'smp_tp_w1', bd(2), M(1), '全員の提出を確認できたのでクローズします。');
      b.event('smp_cm_w104', 'smp_tp_w1', bd(2), M(1), '話題をクローズしました', 25);

      b.topic({ id: 'smp_tp_w2', date: bd(4), title: '新人研修の進み具合', categoryId: 'progress', ownerId: M(6), status: 'closed', closedDate: bd(4),
        blocks: [memo('<div>3 週目のうち 2 週目が終わりました。来週から現場での OJT に入ります。</div>')] });
      b.comment('smp_cm_w201', 'smp_tp_w2', bd(4), M(3), 'OJT の担当表、共有フォルダに置きました。');
      b.event('smp_cm_w202', 'smp_tp_w2', bd(4), M(6), '話題をクローズしました');

      b.topic({ id: 'smp_tp_w3', date: bd(2), title: '会議室の予約ルールを見直したい', categoryId: 'consult', ownerId: M(3),
        blocks: [memo('<div>予約したまま使われない会議室が目立ちます。案を出したので意見をください。</div><ul><li>案1：開始 10 分を過ぎても入室がなければ自動で取り消す</li><li>案2：週に 3 回までの上限を設ける</li></ul>')] });
      b.comment('smp_cm_w301', 'smp_tp_w3', bd(2), M(2), '案1 に賛成です。上限は運用が大変そう。');
      b.comment('smp_cm_w302', 'smp_tp_w3', bd(2), M(5), '自動取り消しの前に通知が出るとうれしいです。');
      b.hw({ id: 'smp_hw_w301', topicId: 'smp_tp_w3', text: '総務に自動取り消しの設定ができるか聞く', assigneeId: M(3), due: bd(0), createdDate: bd(2) });
      b.event('smp_cm_w303', 'smp_tp_w3', bd(2), M(3), '宿題を追加：総務に自動取り消しの設定ができるか聞く（担当：高橋 翔）', 30);
      b.comment('smp_cm_w304', 'smp_tp_w3', bd(1), M(3), '総務からの返事待ちです。');
      b.comment('smp_cm_w305', 'smp_tp_w3', bd(2), M(6), '【追記】他部署の運用例を聞いてきました。通知は前日 17 時が多いそうです。', { createdAt: at(bd(1), 13, 30) });

      b.topic({ id: 'smp_tp_w4', date: bd(1), title: '来週のリリース予定', categoryId: 'share', ownerId: M(4),
        blocks: [memo('<div>来週木曜の夜にリリースします。<b>当日 18 時以降の更新作業は止めてください。</b></div>')] });
      b.comment('smp_cm_w401', 'smp_tp_w4', bd(1), M(7), '問い合わせ窓口への案内文は誰が書きますか？');
      b.hw({ id: 'smp_hw_w401', topicId: 'smp_tp_w4', text: '問い合わせ窓口向けの案内文を作る', assigneeId: M(2), due: U.addDays(bd(0), 2), createdDate: bd(1) });

      b.topic({ id: 'smp_tp_w5', date: bd(0), title: '健康診断の日程', categoryId: 'notice', ownerId: M(8),
        blocks: [memo('<div>健康診断の予約枠が公開されました。<b>今月末まで</b>に予約してください。</div>')] });
      b.topic({ id: 'smp_tp_w6', date: bd(0), title: '帳票の印刷で文字が欠ける', categoryId: 'bug', ownerId: M(5),
        blocks: [memo('<div>請求書を PDF にしてから印刷すると、住所の長い取引先で 2 行目が欠けます。</div><ul><li>発生：3 社分（いずれも住所が 40 文字以上）</li><li>回避：画面から直接印刷すれば欠けない</li></ul>', '状況')] });
      b.comment('smp_cm_w601', 'smp_tp_w6', bd(0), M(1), '経理には回避方法を伝えておきます。');
      b.hw({ id: 'smp_hw_w601', topicId: 'smp_tp_w6', text: '帳票の住所欄の文字数の上限を調べる', assigneeId: M(5), due: U.addDays(bd(0), 1), createdDate: bd(0) });
    },
  });

  // ── パターン 2：長引く不具合の追跡 ───────────────────────────────
  MN.registries.samples.register({
    id: 'bug', order: 20, icon: 'fa-bug', label: '長引く不具合の追跡',
    description: '6 営業日前から続く不具合。日をまたぐコメント、期限切れ・完了を含む宿題、画像・ログ・表。',
    build(b) {
      members(b);
      const T = 'smp_tp_b1';
      const a1 = b.asset('smp_as_b1', shotSvg('error'), 'エラー画面');
      const a2 = b.asset('smp_as_b2', shotSvg('graph'), '応答時間のグラフ');
      const a3 = b.asset('smp_as_b3', shotSvg('log'), 'サーバーのログ');
      b.topic({ id: T, date: bd(6), title: 'ログイン後、一部の人にエラー画面（E-1024）が出る', categoryId: 'bug', ownerId: M(3),
        blocks: [
          memo('<h3>症状</h3><div>朝 9 時前後と昼 13 時前後に、ログイン直後に「E-1024」のエラー画面が出る。再読み込みで入れることが多い。</div><h3>再現手順</h3><ol><li>8:55〜9:05 にログインする</li><li>ポータルの「お知らせ」を開く</li></ol>', '状況'),
          { id: 'smp_bk_b2', type: 'images', span: 'full', size: 380, title: 'エラー画面・グラフ・ログ', data: { assetIds: [a1, a2, a3], mode: 'carousel' } },
          { id: 'smp_bk_b3', type: 'table', span: 'full', size: null, title: '発生件数（問い合わせベース）', data: { header: true, widths: null, rows: [
            ['日付', '時間帯', '件数', '主な部署', 'メモ'],
            [U.fmtDate(bd(6)), '9 時台', '12', '営業部', '最初の報告'],
            [U.fmtDate(bd(5)), '9 時台・13 時台', '18', '営業部・経理部', '昼にも発生'],
            [U.fmtDate(bd(4)), '9 時台', '9', '営業部', ''],
            [U.fmtDate(bd(3)), '9 時台', '4', '総務部', 'キャッシュの更新間隔を変更した日'],
            [U.fmtDate(bd(1)), '13 時台', '2', '経理部', ''],
          ] } },
        ] });
      b.comment('smp_cm_b101', T, bd(6), M(3), '営業部から 12 件の問い合わせ。まずは状況を共有します。');
      b.comment('smp_cm_b102', T, bd(6), M(1), 'ほかのシステムでも同じ時間帯に遅くなっていないか確認します。');
      b.hw({ id: 'smp_hw_b1', topicId: T, text: '同じ時間帯のほかのシステムの状況を確認する', assigneeId: M(1), due: bd(5), done: true, doneDate: bd(5), createdDate: bd(6) });
      b.event('smp_cm_b103', T, bd(6), M(3), '宿題を追加：同じ時間帯のほかのシステムの状況を確認する（担当：佐藤 健）', 30);
      b.comment('smp_cm_b501', T, bd(5), M(1), 'ほかのシステムは問題なし。ポータルだけです。', { assetIds: [a2] });
      b.event('smp_cm_b502', T, bd(5), M(1), '宿題を完了：同じ時間帯のほかのシステムの状況を確認する', 22);
      b.comment('smp_cm_b503', T, bd(5), M(7), 'ログを見ると、9 時過ぎにセッションの照会が遅くなっています。', { assetIds: [a3] });
      b.hw({ id: 'smp_hw_b2', topicId: T, text: 'セッション照会が遅くなる原因を調べる', assigneeId: M(7), due: bd(3), done: true, doneDate: bd(3), createdDate: bd(5) });
      // 朝会のあとで書き足したコメント（コメント日と投稿日がずれる例）
      b.comment('smp_cm_b504', T, bd(5), M(3), '【追記】朝会のあと営業部に確認。発生は 9:05〜9:20 に集中していました。', { createdAt: at(bd(5), 16, 42) });
      b.comment('smp_cm_b505', T, bd(5), M(7), '【追記】セッション照会のスロークエリを共有フォルダに置きました。', { createdAt: at(bd(4), 10, 15) });
      b.comment('smp_cm_b301', T, bd(3), M(7), 'キャッシュの一括更新と朝のログインが重なっていました。更新間隔をずらして様子を見ます。');
      b.event('smp_cm_b302', T, bd(3), M(7), '宿題を完了：セッション照会が遅くなる原因を調べる', 24);
      b.hw({ id: 'smp_hw_b3', topicId: T, text: '利用者向けに「再読み込みで入れる」旨を案内する', assigneeId: M(2), due: bd(2), createdDate: bd(3) });
      b.hw({ id: 'smp_hw_b4', topicId: T, text: '1 週間様子を見て、件数が 0 になったか確認する', assigneeId: M(3), due: bd(0), createdDate: bd(3) });
      b.comment('smp_cm_b101x', T, bd(1), M(3), '件数は 2 件まで減りました。昼の発生が残っています。');
      b.comment('smp_cm_b001', T, bd(0), M(2), '案内文、まだ出せていません。今日中に出します。');
    },
  });

  // ── パターン 3：資料を貼った話題 ────────────────────────────────
  MN.registries.samples.register({
    id: 'materials', order: 30, icon: 'fa-person-chalkboard', label: '資料を貼った話題（スライド・表・画像）',
    description: 'パワポ 8 枚のスライド、Excel から貼った表、写真 4 枚を並べた話題。大きさ変更・ページ送り・拡大を試せます。',
    build(b) {
      members(b);
      const T = 'smp_tp_m1';
      const specs = [
        { cover: true, title: '第 3 四半期 品質レポート', sub: '朝会 共有資料' },
        { title: 'まとめ', bullets: ['不具合の件数は前期より 18% 減', '重大な不具合は 0 件', '対応の平均日数は 3.2 日 → 2.4 日', '次の四半期は「再発防止」に注力'] },
        { title: '月別の不具合件数', bars: [['4月', 42], ['5月', 38], ['6月', 35], ['7月', 31], ['8月', 29], ['9月', 33]] },
        { title: '原因の内訳', bars: [['仕様', 24], ['設計', 18], ['実装', 41], ['設定', 12], ['その他', 9]] },
        { title: 'よかったこと', bullets: ['朝会で不具合を毎日共有するようになった', '宿題の期限が守られるようになった', '問い合わせへの初回回答が早くなった'] },
        { title: '課題', bullets: ['同じ原因の不具合が 3 回起きた', '設定変更の記録が残っていない', '夜間の監視の担当があいまい'] },
        { title: '次の四半期の取り組み', bullets: ['設定変更は必ず話題として共有する', '再発した不具合は振り返りを行う', '監視の当番表を作る'] },
        { cover: true, title: 'ご意見をスレッドへ', sub: '質問・要望はこの話題のコメントに' },
      ];
      const slideIds = specs.map((s, i) => b.asset('smp_as_s' + (i + 1), slideSvg(Object.assign({ page: i + 1, total: specs.length }, s)), 'スライド ' + (i + 1)));
      const photoIds = ['a', 'b', 'c', 'd'].map((k) => b.asset('smp_as_p' + k, shotSvg('photo', k), '写真 ' + k));
      b.topic({ id: T, date: bd(0), title: '第 3 四半期 品質レポートの共有', categoryId: 'share', ownerId: M(2),
        blocks: [
          memo('<div>品質レポートを共有します。<b>スライドは ← → でページ送り</b>、右下のつまみで大きさを変えられます。</div>', '概要'),
          { id: 'smp_bk_m2', type: 'slides', span: 'full', size: 760, title: '第 3 四半期 品質レポート（PDF から取り込み）', data: { assetIds: slideIds, source: 'pdf', fileName: '品質レポート_Q3.pdf' } },
          { id: 'smp_bk_m3', type: 'table', span: 'half', size: null, title: '月別の件数（Excel から貼り付け）', data: { header: true, widths: null, rows: [
            ['月', '件数', '重大', '平均対応日数'], ['4月', '42', '0', '3.4'], ['5月', '38', '0', '3.1'], ['6月', '35', '0', '2.9'], ['7月', '31', '0', '2.6'], ['8月', '29', '0', '2.3'], ['9月', '33', '0', '2.2'],
          ] } },
          { id: 'smp_bk_m4', type: 'images', span: 'half', size: 320, title: '倉庫の整理（写真）', data: { assetIds: photoIds, mode: 'grid' } },
          memo('<ul><li>9 月に件数が増えたのは、新しい帳票の追加によるもの</li><li>詳しい数字は共有フォルダの Excel を見てください</li></ul>', '補足'),
        ] });
      b.comment('smp_cm_m101', T, bd(0), M(4), '原因の内訳で「実装」が多いのは、レビューの観点表で減らせそうです。');
      b.comment('smp_cm_m102', T, bd(0), M(6), '倉庫の写真、整理後の方がだいぶ見やすくなりましたね。', { assetIds: [photoIds[1]] });
      b.hw({ id: 'smp_hw_m1', topicId: T, text: 'レビューの観点表に「よくある実装ミス」を足す', assigneeId: M(4), due: U.addDays(bd(0), 5), createdDate: bd(0) });
    },
  });

  // ── パターン 4：クローズ済みの話題 ──────────────────────────────
  MN.registries.samples.register({
    id: 'closed', order: 40, icon: 'fa-box-archive', label: 'クローズ済みの話題（過去）',
    description: '2 週間ほど前の、片付いた話題。過去の日付へ移動したときの表示や、検索の確認に使えます。',
    build(b) {
      members(b);
      [
        ['smp_tp_c1', 9, 'VPN がつながりにくい', 'bug', M(7), 8, 'ルーターの設定を戻して解決。'],
        ['smp_tp_c2', 9, '共有フォルダの整理', 'consult', M(1), 6, '新しいフォルダ構成で合意。'],
        ['smp_tp_c3', 8, '月次報告の様式変更', 'notice', M(8), 8, '来月分から新しい様式。'],
        ['smp_tp_c4', 7, 'お客様アンケートの結果', 'share', M(6), 7, '自由記述は別途まとめます。'],
      ].forEach(([id, n, title, cat, owner, closeN, note], i) => {
        b.topic({ id, date: bd(n), title, categoryId: cat, ownerId: owner, status: 'closed', closedDate: bd(closeN), blocks: [memo('<div>' + note + '</div>')] });
        b.comment(id + '_c1', id, bd(n), M(((i + 2) % 8) + 1), '了解しました。');
        b.event(id + '_e1', id, bd(closeN), owner, '話題をクローズしました');
      });
    },
  });

  // ── 読み込み・消去・同時編集の再現 ──────────────────────────────────
  MN.samples = {
    load(ids) {
      const b = builder();
      ids.forEach((id) => MN.registries.samples.get(id).build(b));
      // 同じ id が何度も出る（メンバーなど）ので後のもので 1 つにまとめる
      const uniq = new Map();
      b.ops.forEach((o) => uniq.set(o.col + ':' + o.entity.id, o));
      const ops = Array.from(uniq.values()).map((o) => {
        const prev = S.get(o.col, o.entity.id);
        return prev ? Object.assign({}, o, { entity: Object.assign({}, o.entity, { version: prev.version }) }) : o;
      });
      S.commit(ops, { reason: 'sample' });
      if (!MN.ui.me()) MN.ui.set('userId', M(1));
      const first = ops.find((o) => o.col === 'topics' && o.entity.date === bd(0)) || ops.find((o) => o.col === 'topics');
      MN.nav.goDate(bd(0), first && first.entity.date === bd(0) ? { topicId: first.entity.id } : null);
      MN.toast.show({ text: 'サンプルを ' + ops.length + ' 件読み込みました（' + U.fmtDate(bd(0)) + ' を表示）' });
    },
    clear() {
      const COLS = ['members', 'topics', 'comments', 'homeworks', 'attendance', 'assets'];
      const sampleTopics = new Set(S.all('topics').filter((t) => t.isSample).map((t) => t.id));
      const del = [];
      let extra = 0;
      COLS.forEach((c) => S.all(c).forEach((e) => {
        const childOfSample = (c === 'comments' || c === 'homeworks') && sampleTopics.has(e.topicId);
        if (e.isSample || childOfSample) { del.push({ col: c, entity: U.clone(e) }); if (!e.isSample) extra++; }
      }));
      if (!del.length) return;
      S.commit(del.map((d) => ({ col: d.col, op: 'del', id: d.entity.id })), { reason: 'sample' });
      if (MN.ui.state.userId && !S.get('members', MN.ui.state.userId)) { const m = MN.q.members()[0]; MN.ui.set('userId', m ? m.id : null); }
      MN.nav.goDate(MN.ui.state.date);
      MN.toast.show({
        text: 'サンプル ' + del.length + ' 件を消しました' + (extra ? '（サンプルの話題に付けたコメント・宿題 ' + extra + ' 件を含む）' : '') + '。自分のデータは残っています。',
        kind: 'warn', undo: () => S.restore(del.map((d) => ({ col: d.col, entity: d.entity }))),
      });
    },
    /** ほかの人が同じ話題を見て、書き込む様子を再現する */
    simulateColleague() {
      const topicId = MN.ui.state.topicId;
      const others = MN.q.members({ activeOnly: true }).filter((m) => m.id !== MN.ui.state.userId);
      if (!topicId || !others.length) return;
      const who = others[Math.floor(Math.random() * others.length)];
      const stop = MN.realtime.simulate(who.id, topicId, { typing: false });
      MN.toast.show({ text: who.name + ' さんがこの話題を開きました', kind: 'info' });
      setTimeout(() => MN.realtime.simulate(who.id, topicId, { typing: true }), 1200);
      setTimeout(() => {
        const texts = ['確認しました。午後に詳しく見てみます。', 'この件、先週も似た問い合わせがありました。', '資料ありがとうございます。2 枚目の数字の出どころを教えてください。', '了解です。担当の件、引き受けます。'];
        const c = { id: U.uid('cm'), topicId, date: MN.ui.state.date, authorId: who.id, kind: 'comment', text: texts[Math.floor(Math.random() * texts.length)], assetIds: [], isSample: true };
        S.put('comments', c);
        MN.realtime.simulate(who.id, topicId, { typing: false });
        setTimeout(() => {
          const el = document.querySelector('#thread [data-id="' + c.id + '"]');
          if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.add('pulse-in'); MN.flash(el); }
          MN.daylist.flash(topicId);
        }, 30);
        MN.toast.show({ text: who.name + ' さんがコメントしました', kind: 'info' });
      }, 3200);
      setTimeout(stop, 12000);
    },
  };
})();
