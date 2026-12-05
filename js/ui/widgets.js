/* =====================================================================
   widgets.js — 画面全体で使い回す小さな部品
   通知（取り消し付き）・反映の合図・ポップオーバー・メニュー・アバター・
   メンバー選択・日付欄・入力の流れ・ファイルの受け取り（Ctrl+V／ドロップ／選択）
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;
  const h = U.h;

  // ── 通知（toast） ─────────────────────────────────────────
  const KIND_ICON = { success: 'fa-circle-check', info: 'fa-circle-info', warn: 'fa-triangle-exclamation', error: 'fa-circle-xmark' };
  MN.toast = {
    /** {text, kind, undo:fn, action:{label, fn}, duration} */
    show(o) {
      const host = document.getElementById('toasts');
      const kind = o.kind || 'success';
      let timer = null;
      const close = () => { clearTimeout(timer); el.remove(); };
      const el = h('div', { class: 'toast toast-' + kind },
        U.icon(KIND_ICON[kind]),
        h('div', { class: 'grow', text: o.text }),
        o.undo ? h('button', { class: 'btn btn-sm', on: { click: () => { close(); o.undo(); MN.toast.show({ text: '元に戻しました', kind: 'info', duration: 2000 }); } } }, U.icon('fa-rotate-left'), '元に戻す') : null,
        o.action ? h('button', { class: 'btn btn-sm', on: { click: () => { close(); o.action.fn(); } } }, o.action.label) : null,
        h('button', { class: 'btn btn-sm btn-icon btn-ghost', title: '閉じる', 'aria-label': '閉じる', on: { click: close } }, U.icon('fa-xmark'))
      );
      host.appendChild(el);
      while (host.children.length > 3) host.firstChild.remove();
      timer = setTimeout(close, o.duration || (o.undo ? 7000 : 3500));
      return close;
    },
  };

  /** 反映したことを、その場の短い動きで示す（基本設計 7） */
  MN.flash = function (el) {
    if (!el) return;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1000);
  };

  // ── ポップオーバー（モードレス：開いたままほかの所も操作できる） ─────────────
  let current = null;
  MN.popover = {
    open(anchor, content, opt) {
      MN.popover.close();
      const o = opt || {};
      const el = h('div', { class: 'popover', role: o.role || 'dialog' }, content);
      if (o.width) el.style.width = o.width + 'px';
      document.body.appendChild(el);
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth, hh = el.offsetHeight;
      let left = o.align === 'right' ? r.right - w : r.left;
      let top = r.bottom + 6;
      left = U.clamp(left, 8, window.innerWidth - w - 8);
      if (top + hh > window.innerHeight - 8) top = Math.max(8, r.top - hh - 6);
      el.style.left = left + 'px';
      el.style.top = top + 'px';
      const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) MN.popover.close(); };
      const onKey = (e) => { if (e.key === 'Escape') { MN.popover.close(); anchor.focus(); } };
      setTimeout(() => document.addEventListener('mousedown', onDown), 0);
      document.addEventListener('keydown', onKey);
      current = { el, anchor, onClose: o.onClose, cleanup: () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); } };
      const first = el.querySelector('input, button, [tabindex]');
      if (first && o.focus !== false) first.focus();
      return el;
    },
    close() {
      if (!current) return;
      const c = current;
      current = null;
      c.cleanup();
      c.el.remove();
      if (c.onClose) c.onClose();
    },
    isOpen() { return !!current; },
  };

  /** メニュー：items = [{label, icon, onClick, danger, disabled, reason} | 'sep'] */
  MN.menu = function (anchor, items, opt) {
    const box = h('div', { class: 'menu', role: 'menu' });
    items.forEach((it) => {
      if (it === 'sep') return box.appendChild(h('div', { class: 'menu-sep' }));
      box.appendChild(h('button', {
        class: 'menu-item' + (it.danger ? ' danger' : ''), role: 'menuitem', disabled: !!it.disabled,
        on: { click: () => { MN.popover.close(); it.onClick(); } },
      }, U.icon(it.icon || 'fa-circle', ''), h('span', { text: it.label })));
      if (it.disabled && it.reason) box.appendChild(h('div', { class: 'menu-reason', text: it.reason }));
    });
    return MN.popover.open(anchor, box, Object.assign({ role: 'menu' }, opt));
  };

  // ── アバター ─────────────────────────────────────────────
  MN.memberColor = function (m) {
    if (!m) return null;
    const i = (m.colorIndex != null ? m.colorIndex : Math.abs(hash(m.id))) % 8;
    return 'var(--c-member-' + (i + 1) + ')';
  };
  function hash(s) { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return x; }
  MN.avatar = function (memberOrId, opt) {
    const m = typeof memberOrId === 'string' ? MN.q.member(memberOrId) : memberOrId;
    const o = opt || {};
    const el = h('span', {
      class: 'avatar' + (o.size ? ' avatar-' + o.size : '') + (m ? '' : ' avatar-unknown') + (o.live ? ' avatar-live' : ''),
      title: m ? m.name + (o.title ? '：' + o.title : '') : '（削除されたメンバー）',
      text: m ? m.name.trim().charAt(0) : '?',
    });
    if (m) el.style.background = MN.memberColor(m);
    return el;
  };
  MN.person = function (id, opt) {
    const m = MN.q.member(id);
    return h('span', { class: 'person' }, MN.avatar(m, Object.assign({ size: 'sm' }, opt)), h('span', { class: 'person-name', text: m ? m.name : '（削除）' }));
  };

  // ── メンバー選択（入力しながら探せる：基本設計 6） ───────────────────
  MN.memberPicker = function (opt) {
    const o = Object.assign({ value: null, placeholder: '担当を選ぶ', allowEmpty: true }, opt);
    let value = o.value;
    const btn = h('button', { type: 'button', class: 'btn btn-sm picker-btn', 'aria-haspopup': 'listbox' });
    const paint = () => {
      U.clear(btn);
      if (value && MN.q.member(value)) btn.append(MN.person(value));
      else btn.append(U.icon('fa-user-plus'), h('span', { text: o.placeholder }));
      btn.append(U.icon('fa-caret-down', 'caret'));
    };
    const open = () => {
      const input = h('input', { class: 'input input-block', placeholder: '名前で探す', 'aria-label': '名前で探す' });
      const list = h('div', { class: 'picker-list', role: 'listbox' });
      let sel = -1, items = [];
      const render = () => {
        const q = U.normalize(input.value);
        items = MN.q.members({ activeOnly: true }).filter((m) => !q || U.normalize(m.name).includes(q));
        if (o.allowEmpty && !q) items = [{ id: null, name: o.emptyLabel || '（担当なし）' }].concat(items);
        if (sel < 0) sel = Math.max(0, items.findIndex((m) => m.id === value));
        sel = U.clamp(sel, 0, Math.max(0, items.length - 1));
        U.clear(list);
        if (!items.length) list.append(h('div', { class: 'empty empty-sm', text: '一致するメンバーがいません' }));
        items.forEach((m, i) => list.append(h('button', {
          type: 'button', class: 'menu-item', role: 'option', 'aria-selected': String(i === sel),
          on: { click: () => choose(m.id) },
        }, m.id ? MN.avatar(m, { size: 'sm' }) : U.icon('fa-user-slash'), h('span', { text: m.name }), m.id === value ? U.icon('fa-check') : null)));
      };
      const choose = (id) => {
        value = id; paint(); MN.popover.close(); MN.flash(btn);
        if (o.onChange) o.onChange(id);
        if (o.onDone) o.onDone(); else btn.focus();
      };
      input.addEventListener('input', () => { sel = 0; render(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { sel++; render(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { sel--; render(); e.preventDefault(); }
        else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (items[sel]) choose(items[sel].id); }
      });
      render();
      MN.popover.open(btn, h('div', {}, input, list), { width: 240 });
    };
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); open(); } });
    paint();
    btn.getValue = () => value;
    btn.setValue = (v) => { value = v; paint(); };
    return btn;
  };

  // ── 日付欄：年 4 桁・月日 2 桁で自動で次へ（基本設計 6） ────────────────
  MN.dateField = function (opt) {
    const o = Object.assign({ value: null }, opt);
    const mk = (cls, len, ph, label) => h('input', { class: cls, inputmode: 'numeric', maxlength: String(len), placeholder: ph, 'aria-label': label, autocomplete: 'off' });
    const y = mk('df-y', 4, '年', '年'), m = mk('df-m', 2, '月', '月'), d = mk('df-d', 2, '日', '日');
    const box = h('span', { class: 'datefield', role: 'group', 'aria-label': o.label || '日付' }, y, h('span', { class: 'df-sep', text: '/' }), m, h('span', { class: 'df-sep', text: '/' }), d);
    const set = (iso) => {
      if (!iso) { y.value = m.value = d.value = ''; return; }
      const [yy, mm, dd] = iso.split('-'); y.value = yy; m.value = mm; d.value = dd;
    };
    const get = () => {
      if (!y.value && !m.value && !d.value) return null;
      const yy = Number(y.value), mm = Number(m.value), dd = Number(d.value);
      if (!(yy > 1900 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31)) return undefined;
      const dt = new Date(yy, mm - 1, dd);
      if (dt.getMonth() !== mm - 1) return undefined;
      return U.toISO(dt);
    };
    const fields = [y, m, d];
    const commit = () => {
      const v = get();
      box.dataset.invalid = String(v === undefined);
      if (v !== undefined && o.onChange) o.onChange(v);
    };
    fields.forEach((f, i) => {
      f.addEventListener('input', () => {
        f.value = f.value.replace(/\D/g, '');
        if (f.value.length >= Number(f.maxLength)) {
          if (i < 2) fields[i + 1].focus();
          else { commit(); if (o.onComplete) o.onComplete(get()); }
        }
      });
      f.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !f.value && i > 0) { fields[i - 1].focus(); e.preventDefault(); }
        if (e.key === 'Enter' && !e.isComposing) {
          // 月日を 1 桁で入れたときは 0 を補う
          if (i > 0 && f.value.length === 1) f.value = '0' + f.value;
          commit();
          if (i < 2 && !e.shiftKey) { fields[i + 1].focus(); e.preventDefault(); e.stopPropagation(); }
          else if (i === 2 && o.onComplete && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); o.onComplete(get()); }
        }
      });
      f.addEventListener('blur', () => { if (i > 0 && f.value.length === 1) f.value = '0' + f.value; setTimeout(() => { if (!box.contains(document.activeElement)) commit(); }, 0); });
    });
    set(o.value);
    box.getValue = get;
    box.setValue = set;
    box.focusFirst = () => y.focus();
    return box;
  };

  // ── 入力の流れ（基本設計 6） ───────────────────────────────────
  // ・欄を選んだら中身を全選択する
  // ・[data-flow] の中では Enter で次の欄へ、Shift+Enter で前へ（変換中の Enter は除く）
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t.matches && t.matches('input[type="text"], input:not([type]), input[type="search"], input[type="number"]') && !t.closest('.datefield') && !t.hasAttribute('data-noselect')) {
      setTimeout(() => { if (document.activeElement === t) t.select(); }, 0);
    }
    if (t.closest && t.closest('.datefield') && t.tagName === 'INPUT') setTimeout(() => { if (document.activeElement === t) t.select(); }, 0);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
    const t = e.target;
    const flow = t.closest && t.closest('[data-flow]');
    if (!flow || t.tagName === 'TEXTAREA' || t.isContentEditable || t.tagName === 'BUTTON') return;
    if (t.closest('.datefield')) return;
    const items = Array.from(flow.querySelectorAll('input, select, button[data-flow-stop], .picker-btn, .datefield .df-y')).filter((x) => !x.disabled && x.offsetParent);
    const i = items.indexOf(t);
    if (i < 0) return;
    const next = items[i + (e.shiftKey ? -1 : 1)];
    if (next) { e.preventDefault(); next.focus(); }
  });

  // ── ファイルの受け取り（Ctrl+V・ドラッグ＆ドロップ・ファイル選択） ─────────────
  MN.files = {
    /** <input type=file> を開いて選ばせる */
    pick(accept, multiple) {
      return new Promise((res) => {
        const inp = h('input', { type: 'file', accept: accept || '', multiple: !!multiple, style: { display: 'none' } });
        inp.addEventListener('change', () => { res(Array.from(inp.files || [])); inp.remove(); });
        document.body.appendChild(inp);
        inp.click();
      });
    },
    /** 要素にドロップを受け付ける。onFiles(files, event) */
    dropTarget(el, onFiles) {
      let depth = 0;
      el.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; el.classList.add('is-dragover'); e.preventDefault(); } });
      el.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      el.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) el.classList.remove('is-dragover'); });
      el.addEventListener('drop', (e) => {
        depth = 0; el.classList.remove('is-dragover');
        if (!hasFiles(e)) return;
        e.preventDefault(); e.stopPropagation();
        onFiles(Array.from(e.dataTransfer.files), e);
      });
    },
    /** クリップボードからファイル（画像）を取り出す */
    fromClipboard(e) {
      const out = [];
      const items = (e.clipboardData && e.clipboardData.items) || [];
      for (const it of items) if (it.kind === 'file') { const f = it.getAsFile(); if (f) out.push(f); }
      return out;
    },
    /** 画像ファイルを保存し asset の id を返す */
    async toAssets(files, extra) {
      const ops = [];
      for (const f of files) {
        const dataUrl = await U.readFileAsDataURL(f);
        ops.push({ col: 'assets', op: 'put', entity: Object.assign({ id: U.uid('as'), mime: f.type, name: f.name || '貼り付けた画像', dataUrl }, extra) });
      }
      MN.store.commit(ops);
      return ops.map((o) => o.entity.id);
    },
    isImage(f) { return /^image\//.test(f.type); },
    isPdf(f) { return f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''); },
    isPptx(f) { return /\.(pptx?|ppsx?)$/i.test(f.name || ''); },
    isSheet(f) { return /\.(xlsx?|xlsm|csv)$/i.test(f.name || ''); },
  };
  function hasFiles(e) { return e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'); }

  /** 画像の表示用 URL（asset が消えていれば代わりの絵） */
  MN.assetUrl = function (id) {
    const a = MN.store.get('assets', id);
    if (a) return a.url || a.dataUrl; // サーバーではファイルの URL、ブラウザ保存では data URL
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="#e9eef4"/><text x="50%" y="50%" text-anchor="middle" fill="#6a798d" font-size="14" font-family="sans-serif">画像が見つかりません</text></svg>');
  };

  /** 外部ライブラリを必要になったときだけ読み込む（SRI 付き） */
  const loaded = new Map();
  MN.loadScript = function (src, integrity) {
    if (loaded.has(src)) return loaded.get(src);
    const p = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
      s.onload = () => res();
      s.onerror = () => { loaded.delete(src); rej(new Error('読み込めませんでした（ネットワークに接続されていない可能性があります）')); };
      document.head.appendChild(s);
    });
    loaded.set(src, p);
    return p;
  };
})();
