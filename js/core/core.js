/* =====================================================================
   core.js — 名前空間・便利関数・EventBus・登録簿（register）
   すべてのファイルは window.MN に部品を登録する（モジュールは使わない）。
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN = window.MN || {};

  // ── 便利関数 ──────────────────────────────────────────────
  const pad2 = (n) => String(n).padStart(2, '0');
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  let measureCtx = null;

  const U = MN.util = {
    uid(prefix) {
      return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    },

    /** 要素を作る。h('div', {class:'a', on:{click}}, 子, …) */
    h(tag, props, ...kids) {
      const el = document.createElement(tag);
      if (props) {
        for (const [k, v] of Object.entries(props)) {
          if (v == null || v === false) continue;
          if (k === 'class') el.className = v;
          else if (k === 'text') el.textContent = v;
          else if (k === 'html') el.innerHTML = v;
          else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
          else if (k === 'dataset') Object.assign(el.dataset, v);
          else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
          else if (typeof v !== 'string' && k in el) el[k] = v;
          else el.setAttribute(k, v === true ? '' : v);
        }
      }
      U.append(el, kids);
      return el;
    },
    append(el, kids) {
      for (const k of kids.flat(Infinity)) {
        if (k == null || k === false) continue;
        el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
      }
      return el;
    },
    icon(cls, extra) {
      const i = document.createElement('i');
      i.className = (cls.includes('fa-solid') || cls.includes('fa-regular') ? '' : 'fa-solid ') + cls + (extra ? ' ' + extra : '');
      i.setAttribute('aria-hidden', 'true');
      return i;
    },
    clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; },
    /** 中身を入れ替える（配列・null を含んでよい） */
    fill(el, ...kids) { return U.append(U.clear(el), kids); },
    clone(o) { return o == null ? o : (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o))); },
    clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); },
    debounce(fn, ms) {
      let t = null;
      const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
      d.flush = (...a) => { if (t) { clearTimeout(t); t = null; fn(...a); } };
      return d;
    },

    // ── 日付（すべて端末のローカル日付で 'YYYY-MM-DD'） ──
    toISO(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); },
    parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); },
    todayISO() { return U.toISO(new Date()); },
    addDays(iso, n) { const d = U.parseISO(iso); d.setDate(d.getDate() + n); return U.toISO(d); },
    diffDays(a, b) { return Math.round((U.parseISO(b) - U.parseISO(a)) / 86400000); },
    isWeekend(iso) { const w = U.parseISO(iso).getDay(); return w === 0 || w === 6; },
    weekday(iso) { return WEEK[U.parseISO(iso).getDay()]; },
    /** 12/05 (土) */
    fmtDate(iso) { if (!iso) return ''; const d = U.parseISO(iso); return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' (' + WEEK[d.getDay()] + ')'; },
    /** 2026年12月5日 (土) */
    fmtDateLong(iso) { const d = U.parseISO(iso); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 (' + WEEK[d.getDay()] + ')'; },
    fmtTime(ts) { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); },
    /** 今日・昨日などの相対表示（再認しやすくする） */
    relDay(iso) {
      const n = U.diffDays(U.todayISO(), iso);
      if (n === 0) return '今日';
      if (n === -1) return '昨日';
      if (n === 1) return '明日';
      return n < 0 ? (-n) + '日前' : n + '日後';
    },

    /** 検索用の正規化：全角半角・大文字小文字・ひらがなカタカナを同一視（基本設計 6） */
    normalize(s) {
      return String(s || '').normalize('NFKC').toLowerCase()
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    },
    /** 実際のフォントで描いた幅（列幅の自動調整：基本設計 1-10） */
    measureText(text, font) {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      measureCtx.font = font;
      return measureCtx.measureText(String(text || '')).width;
    },
    isNumeric(s) { return /^[-+]?[\d,]*\.?\d+%?$/.test(String(s).trim()) && String(s).trim() !== ''; },

    readFileAsDataURL(file) {
      return new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.readAsDataURL(file);
      });
    },
    stripHtml(html) { const d = document.createElement('div'); d.innerHTML = U.sanitizeHtml(html || ''); return d.textContent || ''; },

    /** 保存・表示する HTML は許可したタグだけに絞る（将来の複数人利用での安全のため） */
    sanitizeHtml(html) {
      const ALLOW = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, BR: 1, P: 1, DIV: 1, UL: 1, OL: 1, LI: 1, H3: 1, H4: 1, SPAN: 1, MARK: 1, CODE: 1 };
      const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
      const walk = (node) => {
        for (const ch of Array.from(node.childNodes)) {
          if (ch.nodeType === 1) {
            if (!ALLOW[ch.tagName]) {
              if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META)$/.test(ch.tagName)) { ch.remove(); continue; }
              walk(ch);
              ch.replaceWith(...Array.from(ch.childNodes));
              continue;
            }
            for (const a of Array.from(ch.attributes)) ch.removeAttribute(a.name);
            walk(ch);
          } else if (ch.nodeType !== 3) ch.remove();
        }
      };
      walk(doc.body);
      return doc.body.innerHTML;
    },
    escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); },
    plural(n, unit) { return n + ' ' + unit; },
  };

  // ── EventBus：部品どうしは購読と通知でつなぐ（基本設計 9） ───────────
  class EventBus {
    constructor() { this.map = new Map(); }
    on(type, fn) {
      if (!this.map.has(type)) this.map.set(type, new Set());
      this.map.get(type).add(fn);
      return () => this.map.get(type) && this.map.get(type).delete(fn);
    }
    emit(type, payload) {
      const set = this.map.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) {
        try { fn(payload); } catch (e) { console.error('[bus]', type, e); }
      }
    }
  }
  MN.EventBus = EventBus;
  MN.bus = new EventBus();

  // ── 登録簿：仲間を足すときは register() するだけ（開放閉鎖の原則） ───────
  MN.createRegistry = function (name) {
    const items = new Map();
    return {
      name,
      register(def) {
        if (!def || !def.id) throw new Error(name + ': id が必要です');
        items.set(def.id, Object.assign({ order: 100 }, def));
        MN.bus.emit('registry:' + name, def);
        return def;
      },
      get(id) { return items.get(id); },
      has(id) { return items.has(id); },
      list() { return Array.from(items.values()).sort((a, b) => a.order - b.order); },
    };
  };
  MN.registries = {
    blocks: MN.createRegistry('blocks'),         // 本文のブロック（メモ・表・スライド・画像 …）
    panels: MN.createRegistry('panels'),         // 脇のパネル（カレンダー・検索 …）
    categories: MN.createRegistry('categories'), // 話題の種別（不具合・連絡 …）
    samples: MN.createRegistry('samples'),       // サンプルデータのパターン
    help: MN.createRegistry('help'),             // 使い方の章
  };

  // 話題の種別（色は付けず、アイコン＋文字で区別する。赤は失敗だけに使う）
  [
    { id: 'share', label: '共有', icon: 'fa-share-nodes', order: 10 },
    { id: 'bug', label: '不具合', icon: 'fa-bug', order: 20 },
    { id: 'notice', label: '連絡', icon: 'fa-bullhorn', order: 30 },
    { id: 'progress', label: '進捗', icon: 'fa-chart-line', order: 40 },
    { id: 'consult', label: '相談', icon: 'fa-comments', order: 50 },
  ].forEach((c) => MN.registries.categories.register(c));
})();
