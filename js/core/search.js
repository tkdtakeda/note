/* =====================================================================
   search.js — コメントの検索（コメント日・投稿日のどちらでも絞り込み・並べ替え）
   ・サーバーで開いたとき：Rust サーバー（SQLite3 の全文検索）に問い合わせる
   ・ファイルで開いたとき：このブラウザのデータを同じ規則で探す
   どちらも同じ条件・同じ結果の形にそろえる。

   条件 p：
     q        ことば（全角半角・大文字小文字・カナかなは区別しない）
     field    'meeting'（コメント日＝記録した朝会の日付）| 'posted'（投稿日＝書き込んだ日時）
     from,to  期間 'YYYY-MM-DD'（両端を含む。field の日付で判定）
     sort     'desc'（新しい順）| 'asc'（古い順）。field の日付で並べる
     authorId 書いた人（省略で全員）
   結果：{ items: [comment], total, engine, ms }
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const S = MN.store;
  const LIMIT = 200;

  /** その日の 0 時（端末の時刻帯）をミリ秒で */
  const dayStart = (iso) => U.parseISO(iso).getTime();

  MN.FIELD_LABEL = { meeting: 'コメント日', posted: '投稿日' };

  function local(p) {
    const q = U.normalize((p.q || '').trim());
    const byPosted = p.field === 'posted';
    const fromMs = p.from ? dayStart(p.from) : null;
    const toMs = p.to ? dayStart(U.addDays(p.to, 1)) : null;
    let list = S.all('comments').filter((c) => {
      if (c.kind === 'event') return false;
      if (q && !U.normalize(c.text).includes(q)) return false;
      if (p.authorId && c.authorId !== p.authorId) return false;
      if (byPosted) {
        if (fromMs != null && (c.createdAt || 0) < fromMs) return false;
        if (toMs != null && (c.createdAt || 0) >= toMs) return false;
      } else {
        if (p.from && c.date < p.from) return false;
        if (p.to && c.date > p.to) return false;
      }
      return true;
    });
    const dir = p.sort === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (!byPosted && a.date !== b.date) return (a.date < b.date ? -1 : 1) * dir;
      return ((a.createdAt || 0) - (b.createdAt || 0)) * dir;
    });
    return { items: list.slice(0, LIMIT), total: list.length, engine: 'このブラウザ' };
  }

  async function server(p) {
    const params = { field: p.field || 'meeting', sort: p.sort || 'desc', limit: String(LIMIT) };
    if (p.q && p.q.trim()) params.q = p.q.trim();
    if (p.authorId) params.author = p.authorId;
    if (p.field === 'posted') {
      if (p.from) params.posted_from = String(dayStart(p.from));
      if (p.to) params.posted_to = String(dayStart(U.addDays(p.to, 1)));
    } else {
      if (p.from) params.from = p.from;
      if (p.to) params.to = p.to;
    }
    const r = await S.adapter.searchComments(params);
    return {
      items: r.ids.map((id) => S.get('comments', id)).filter(Boolean),
      total: r.total,
      engine: 'サーバー（SQLite3・' + (r.engine === 'fts5' ? '全文検索' : r.engine === 'like' ? '部分一致' : '条件のみ') + '・' + r.tookMs + 'ms）',
    };
  }

  MN.search = {
    async comments(p) {
      const t0 = performance.now();
      const r = S.mode === 'server' ? await server(p) : local(p);
      r.ms = Math.round(performance.now() - t0);
      return r;
    },
    /** 期間の早見（今日・今週・今月）。基準は表示中の日付 */
    ranges(base) {
      const d = U.parseISO(base);
      const monday = U.addDays(base, -((d.getDay() + 6) % 7));
      return [
        { id: 'all', label: 'すべて', from: null, to: null },
        { id: 'day', label: 'この日', from: base, to: base },
        { id: 'week', label: 'この週', from: monday, to: U.addDays(monday, 6) },
        { id: 'month', label: 'この月', from: base.slice(0, 8) + '01', to: U.toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0)) },
      ];
    },
  };
})();
