// quote-vault client. Port of the approved prototype (Paper / adaptive pill / glass sheets).
import { esc, fold, tokens, matches, highlight, splitParts } from './text.js';

const S = { quotes: [], collections: [], q: '', col: 'all', expanded: new Set(), sheet: null, opener: null, openerId: null, guildId: null, pendingDelete: null, deleting: new Set() };
const $ = (s) => document.querySelector(s);
const colName = (id) => S.collections.find((c) => c.id === id)?.name ?? '';
const byId = (id) => S.quotes.find((q) => q.id === id);
const long = (t) => t.length > 260 || t.split('\n').length > 6;

// per-quote cache of fold(text + ' ' + collectionName)
const foldCache = new Map();
const foldKey = (x) => fold((x.text || '') + ' ' + (colName(x.collection_id) || ''));
const fillFold = (x) => foldCache.set(x.id, foldKey(x));

const visible = () => {
  const toks = tokens(S.q);
  return S.quotes.filter((x) => (S.col === 'all' || String(x.collection_id) === S.col)
    && (!toks.length || matches(foldCache.get(x.id) || '', toks)));
};

// ---------- API ----------
class AuthError extends Error {}
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401) { showLogin(); throw new AuthError(); }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}`);
  return res.status === 204 ? null : res.json();
}
// Runs a mutation; any non-auth failure → toast.
async function run(fn) {
  try { await fn(); } catch (e) { if (!(e instanceof AuthError)) { console.warn(e); toast('Lỗi, thử lại'); } }
}
async function load() {
  const data = await api('GET', '/api/quotes');
  S.collections = data.collections;
  S.quotes = data.quotes.filter((q) => !S.deleting.has(q.id));
  S.guildId = data.guild_id ?? null;
  S.quotes.forEach(fillFold);
  if (!$('#list')) mountShell();
  renderChips(); renderList(true);
}

// ---------- shell ----------
const ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const SYNC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>';
function mountShell() {
  $('#stage').innerHTML = `<header><div class="brand">quote<b>.</b>vault</div><button class="sync" data-act="sync" aria-label="Đồng bộ từ Discord"><span class="sync-ic">${SYNC_ICON}</span><span class="sync-ok">${CHECK}</span><span class="sync-lbl">Đồng bộ</span></button></header><div class="count" id="count"></div>
    <main id="list"></main><div id="more" aria-hidden="true"></div>
    <div class="dock"><div class="chips" id="chips" role="group" aria-label="Collection"></div><div class="srow"><input class="search" type="search" placeholder="Tìm câu, chủ đề…" aria-label="Tìm" enterkeyhint="search" value="${esc(S.q)}"><kbd class="kbd" aria-hidden="true">/</kbd><button class="add" data-act="add" aria-label="Thêm câu">+</button></div></div>
    <div class="toast" id="toast" role="status"></div><div id="sheet"></div>`;
  // Desktop: mouse wheel scrolls the chip row (touch already swipes it natively).
  // #chips survives renderChips(), so the listener lives for the shell's lifetime.
  $('#chips').addEventListener('wheel', (e) => {
    if (!e.deltaX && e.deltaY) { e.currentTarget.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });
}
function showLogin() {
  S.sheet = null;
  $('#stage').innerHTML = `<form class="login" id="login"><div class="brand">quote<b>.</b>vault</div>
    <input id="pw" type="password" placeholder="Mật khẩu" aria-label="Mật khẩu" autocomplete="current-password" required>
    <button class="primary" type="submit">Vào</button></form><div class="toast" id="toast" role="status"></div>`;
  $('#pw').focus();
}
const chipsHtml = () => [['all', 'Tất cả'], ...S.collections.map((c) => [String(c.id), c.name])]
  .map(([k, l]) => `<button class="chip" data-act="col" data-col="${esc(k)}" ${S.col === k ? 'data-on' : ''} aria-pressed="${S.col === k}">${esc(l)}</button>`).join('');
const renderChips = () => { $('#chips').innerHTML = chipsHtml(); };

const textHtml = (x, toks) => {
  const body = toks.length ? highlight(x.text, toks) : esc(x.text);
  return `<div class="text ${long(x.text) && !S.expanded.has(x.id) ? 'clamp' : ''}">${body}</div>`
    + (long(x.text) ? `<button class="more" data-act="more" data-id="${esc(x.id)}">${S.expanded.has(x.id) ? 'Thu gọn' : 'Xem thêm'}</button>` : '');
};
const item = (x, toks) => `<article class="card item" tabindex="-1" data-id="${esc(x.id)}">${textHtml(x, toks)}<div class="foot"><span class="col">${esc(colName(x.collection_id))}</span>`
  + `<button class="dots" data-act="menu" data-id="${esc(x.id)}" aria-label="Tuỳ chọn">⋯</button>`
  + `<button class="copy" data-act="copy" data-id="${esc(x.id)}" aria-label="Copy"><span class="ic" style="display:inline-flex;align-items:center;gap:6px">${ICON}<span class="lbl-c">Copy</span></span><span class="ic ok">${CHECK}</span></button></div></article>`;

// Card i goes to column i % N, so reading order is left→right, newest first.
// N = how many ≥300px columns (14px gaps, 14px side padding) fit, max 3; phones: 1.
const colN = () => {
  if (innerWidth < 720) return 1;
  const w = Math.min(innerWidth, 1120) - 28;
  return Math.min(3, Math.max(1, Math.floor((w + 14) / 314)));
};

// Progressive rendering: draw PAGE cards, add PAGE more when the sentinel nears the viewport.
// Search/filter still run over all quotes in memory. ponytail: data is still loaded whole;
// switch to delta sync (GET /api/quotes?since=) when the vault reaches a few thousand quotes.
const PAGE = 40;
let shownList = [];
let lastColN = colN();
const moreObs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) appendMore(); }, { rootMargin: '800px 0px' });

// #more sits after the list; hidden when everything is drawn.
function sentinel() {
  const m = $('#more'); if (!m) return;
  m.hidden = S.shown >= shownList.length;
  moreObs.observe(m); // idempotent
}
function appendMore() {
  const next = shownList.slice(S.shown, S.shown + PAGE);
  if (!next.length) return;
  const from = S.shown;
  S.shown += next.length;
  const toks = tokens(S.q), cols = $('#list').querySelectorAll('.colm');
  const parts = Array.from(cols, () => []);
  next.forEach((x, k) => parts[(from + k) % cols.length].push(item(x, toks)));
  cols.forEach((c, k) => parts[k].length && c.insertAdjacentHTML('beforeend', parts[k].join('')));
  sentinel();
  // a tall screen may still show the sentinel: the observer won't re-fire without a state change
  requestAnimationFrame(() => {
    const m = $('#more');
    if (m && !m.hidden && m.getBoundingClientRect().top < innerHeight + 800) appendMore();
  });
}
function drawList() {
  const toks = tokens(S.q);
  const N = colN();
  if (!shownList.length) { $('#list').innerHTML = emptyHtml(); return; }
  const cols = Array.from({ length: N }, () => []);
  for (let i = 0; i < S.shown; i++) cols[i % N].push(item(shownList[i], toks));
  $('#list').innerHTML = cols.map((c) => `<div class="colm">${c.join('')}</div>`).join('');
}
function emptyHtml() {
  if (S.loadError) return '<div class="empty">Không tải được<button data-act="retry">Thử lại</button></div>';
  if (!S.quotes.length) return '<div class="empty">Chưa có câu nào</div>';
  const q = S.q.trim();
  if (!q) return '<div class="empty">Không có câu nào</div>';
  return `<div class="empty">Không thấy câu nào khớp “${esc(q)}”<button data-act="clearq">Xoá tìm kiếm</button></div>`;
}
function countLine(n) {
  let s = `${n} câu`;
  if (S.col !== 'all') s += ` · ${colName(+S.col)}`;
  if (tokens(S.q).length) s += `${S.col !== 'all' ? ' ·' : ''} khớp “${S.q.trim()}”`;
  return s;
}
// keep=true (after edit/sync/expand) keeps how many cards are drawn so the page doesn't jump.
function renderList(keep = false) {
  if (S.col !== 'all' && !S.collections.some((c) => String(c.id) === S.col)) {
    S.col = 'all';
    renderChips();
  }
  shownList = visible();
  S.shown = Math.min(shownList.length, keep ? Math.max(S.shown || 0, PAGE) : PAGE);
  drawList();
  sentinel();
  $('#count').textContent = countLine(shownList.length);
  if (!keep) scrollTo(0, 0);
}
addEventListener('resize', () => {
  const n = colN();
  if (n !== lastColN) { lastColN = n; renderList(true); }
});

const UNDO_TOAST_HTML = 'Đã xoá <button data-act="undo">Hoàn tác</button>';
function toast(msg, { action = false, duration = 1400 } = {}) {
  const t = $('#toast'); if (!t) return;
  // While a delete is pending, a plain toast must not replace the undo toast.
  // If the undo toast is showing, put the plain message in place of the "Đã xoá" text
  // for 1.4 s and restore "Đã xoá", keeping the button and the 5 s timing.
  if (!action && S.pendingDelete && t.hasAttribute('data-show') && t.querySelector('[data-act="undo"]')) {
    t.innerHTML = esc(msg) + ' <button data-act="undo">Hoàn tác</button>';
    clearTimeout(t._undoRestore);
    t._undoRestore = setTimeout(() => { if (S.pendingDelete) t.innerHTML = UNDO_TOAST_HTML; }, 1400);
    return;
  }
  clearTimeout(t._undoRestore);
  if (action) {
    t.innerHTML = msg;
    t.style.pointerEvents = 'auto';
  } else {
    t.textContent = msg;
    t.style.pointerEvents = 'none';
  }
  t.setAttribute('data-show', '');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { t.removeAttribute('data-show'); t.style.pointerEvents = 'none'; }, duration);
}
async function copy(id, el) {
  const x = byId(id);
  try { await navigator.clipboard.writeText(x.text); }
  catch { const ta = document.createElement('textarea'); ta.value = x.text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  navigator.vibrate?.(12);
  el.setAttribute('data-done', ''); setTimeout(() => el.removeAttribute('data-done'), 1200);
  toast('Đã copy');
}

// ---------- sheets ----------
function openSheet(s, opener) {
  if (!S.sheet) { S.opener = opener ?? document.activeElement; if (opener) S.openerId = opener.dataset?.id ?? null; }
  S.sheet = s;
  renderSheet();
}
function closeSheet() {
  S.sheet = null;
  if ($('#sheet')) $('#sheet').innerHTML = '';
  const op = S.opener;
  const opId = S.openerId;
  S.opener = null;
  S.openerId = null;
  if (op?.isConnected) { op.focus(); return; }
  if (opId) {
    const card = document.querySelector(`.item[data-id="${CSS.escape(opId)}"]`);
    if (card) { card.focus({ preventScroll: true }); return; }
  }
  // On touch, focusing the search would open the iPhone keyboard.
  if (!matchMedia('(pointer:coarse)').matches) {
    const search = $('.search');
    if (search) search.focus();
  }
}
const head = (title) => `<div class="sh-head"><h3 id="sh-title">${title}</h3><button class="x" data-act="close" aria-label="Đóng">✕</button></div>`;
const peek = (x) => `<p class="peek">${esc(x.text.slice(0, 120))}${x.text.length > 120 ? '…' : ''}</p>`;
const ICO = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8 7.5L20 18M8 16.5L20 6"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14L21 3"/></svg>',
};
function renderSheet() {
  const s = S.sheet, x = s.id && byId(s.id);
  let body = '';
  if (s.type === 'menu') {
    let extra = '';
    if (x) {
      const d = x.source_at ? new Date(x.source_at) : null;
      const dateStr = d && !isNaN(d.getTime()) ? d.toLocaleDateString('vi-VN') : '';
      const parts = [dateStr, x.author ? esc(x.author) : ''].filter(Boolean);
      if (parts.length) extra += `<p class="meta">Lưu ${parts.join(' · ')}</p>`;
      if (x.channel_id && S.guildId) {
        extra += `<a class="act" href="https://discord.com/channels/${esc(S.guildId)}/${esc(x.channel_id)}/${esc(x.id)}" target="_blank" rel="noopener">${ICO.ext}<span>Mở trên Discord</span></a>`;
      }
    }
    body = `${head('Tuỳ chọn')}${peek(x)}${extra}<div class="acts"><button class="act" data-act="edit" data-id="${esc(x.id)}">${ICO.edit}<span>Sửa<small>Chữ, collection</small></span></button>
    <button class="act" data-act="split" data-id="${esc(x.id)}">${ICO.split}<span>Tách<small>Chia thành nhiều câu</small></span></button>
    <button class="act danger" data-act="del" data-id="${esc(x.id)}">${ICO.del}<span>Xoá</span></button></div>`;
  }
  if (s.type === 'edit' || s.type === 'add') {
    // Inbox is always offered; the server creates it on first use.
    const names = [...new Set([...S.collections.map((c) => c.name), 'Inbox'])];
    body = `${head(s.type === 'add' ? 'Thêm câu mới' : 'Sửa câu')}
    <label class="lbl" for="f-text">Nội dung</label>
    <textarea id="f-text" placeholder="Dán hoặc gõ câu…">${esc(s.text)}</textarea>
    <div class="lbl">Collection</div>
    <div class="pick">${names.map((c) => `<button class="pc" data-act="pickcol" data-col="${esc(c)}" ${!s.newCol && c === s.col ? 'data-on' : ''}>${esc(c)}</button>`).join('')}
      ${s.newCol ? `<input id="f-newcol" class="pc-in" placeholder="Tên collection mới" value="${esc(s.newColName)}">` : '<button class="pc pc-new" data-act="newcol">+ Mới</button>'}</div>
    <div class="row"><button class="ghost" data-act="close">Huỷ</button><button class="primary" data-act="save">Lưu</button></div>`;
  }
  if (s.type === 'split') {
    const pieces = pieceTexts(s);
    body = `${head('Tách câu')}<p class="peek">Chạm vào vạch giữa các đoạn để cắt hoặc nối.</p>`
      + s.parts.map((p, i) => `<div class="seg">${esc(p)}</div>` + (i < s.parts.length - 1 ? `<button class="cut" data-act="cut" data-i="${i}" ${s.cuts[i] ? 'data-on' : ''}>${s.cuts[i] ? '✂ cắt tại đây' : 'nối liền'}</button>` : '')).join('')
      + `<div class="row"><button class="ghost" data-act="close">Huỷ</button><button class="primary" data-act="dosplit" ${pieces.length < 2 ? 'disabled' : ''}>Tách thành ${pieces.length} câu</button></div>`;
  }
  const open = $('#sheet .sheet');
  const fresh = !open || open.dataset.type !== s.type; // in-place re-renders (pick a collection) keep the keyboard down
  if (open) open.innerHTML = body; // re-render in place: no re-animation
  else $('#sheet').innerHTML = `<div class="backdrop" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title">${body}</div>`;
  const sheetEl = $('#sheet .sheet');
  sheetEl.dataset.type = s.type;
  grow($('#f-text'));
  if (s.focus) { $(s.focus)?.focus(); s.focus = null; }
  else if (fresh && (s.type === 'add' || s.type === 'edit')) {
    const ta = $('#f-text');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  } else if (fresh) (sheetEl.querySelector('.act') ?? sheetEl.querySelector('button:not([disabled]):not(.x)'))?.focus();
}
// Edit textarea auto-grows to its content (capped by CSS max-height).
function grow(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; }
function editState(type, x) {
  const col = x ? colName(x.collection_id) : S.col === 'all' ? 'Inbox' : colName(+S.col);
  return { type, id: x?.id, text: x?.text || '', col, newCol: false, newColName: '' };
}
function pieceTexts(s) {
  const out = [[]];
  s.parts.forEach((p, i) => { out.at(-1).push(p); if (s.cuts[i]) out.push([]); });
  return out.map((g) => g.join('\n\n'));
}

// ---------- actions ----------
async function save() {
  const sh = S.sheet;
  const text = sh.text.trim(); if (!text) { $('#f-text').focus(); return; }
  const existing = !sh.newCol && S.collections.find((c) => c.name === sh.col);
  const name = sh.newCol ? sh.newColName.trim() : sh.col;
  if (!existing && !name) { $('#f-newcol')?.focus(); return; }
  const body = { text, ...(existing ? { collection_id: existing.id } : { collection_name: name }) };
  const q = sh.type === 'add' ? await api('POST', '/api/quotes', body) : await api('PATCH', `/api/quotes/${encodeURIComponent(sh.id)}`, body);
  if (!S.collections.some((c) => c.id === q.collection_id)) {
    S.collections.push({ id: q.collection_id, name });
    S.collections.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  if (sh.type === 'add') S.quotes.unshift(q);
  else S.quotes[S.quotes.findIndex((x) => x.id === sh.id)] = q;
  fillFold(q);
  if (sh.type === 'add') {
    renderList(true);
  } else {
    // P2: edit of an existing quote replaces that one card's element in place
    // when its collection still matches the current filter; otherwise full re-render.
    const toks = tokens(S.q);
    const stillVisible = (S.col === 'all' || String(q.collection_id) === S.col) && (!toks.length || matches(foldCache.get(q.id) || '', toks));
    if (stillVisible) {
      const card = document.querySelector(`.item[data-id="${CSS.escape(q.id)}"]`);
      if (card) {
        const i = shownList.findIndex((x) => x.id === q.id);
        if (i !== -1) shownList[i] = q;
        card.outerHTML = item(q, toks);
      }
    } else {
      renderList(true);
    }
  }
  closeSheet(); toast('Đã lưu');
}
async function doSplit() {
  const s = S.sheet;
  const { quotes } = await api('POST', `/api/quotes/${encodeURIComponent(s.id)}/split`, { pieces: pieceTexts(s) });
  S.quotes.splice(S.quotes.findIndex((q) => q.id === s.id), 1, ...quotes);
  quotes.forEach(fillFold);
  renderList(true); closeSheet(); toast(`Đã tách thành ${quotes.length} câu`);
}
async function doDelete(id) {
  const x = byId(id);
  const idx = S.quotes.findIndex((q) => q.id === id);
  if (idx === -1) return;
  if (S.pendingDelete) flushPendingDelete();
  const p = S.pendingDelete = { quote: x, index: idx, timer: null };
  S.quotes.splice(idx, 1);
  // P2: remove that one card's element; keep shownList/S.shown consistent with the DOM.
  // card i sits in column i % N: removing one card only keeps the order with a single column
  if (colN() > 1) renderList(true);
  else {
    document.querySelector(`.item[data-id="${CSS.escape(id)}"]`)?.remove();
    shownList = shownList.filter((x) => x.id !== id);
    S.shown = Math.max(0, S.shown - 1);
    $('#count').textContent = countLine(shownList.length);
  }
  closeSheet();
  toast(UNDO_TOAST_HTML, { action: true, duration: 5000 });
  p.timer = setTimeout(() => sendDelete(p), 5000);
}
// Shared by the timer path (5 s elapses) and the flush path (a second delete flushes
// the first). Clears S.pendingDelete before the DELETE resolves and tracks the id in
// S.deleting while the request is in flight; settles the quote on failure.
function sendDelete(p) {
  if (S.pendingDelete !== p) return; // a later delete or undo must not see this one
  S.pendingDelete = null;
  S.deleting.add(p.quote.id);
  api('DELETE', `/api/quotes/${encodeURIComponent(p.quote.id)}`).then(
    () => { S.deleting.delete(p.quote.id); },
    (e) => {
      S.deleting.delete(p.quote.id);
      if (e instanceof AuthError) return;
      restoreDelete(p);
    }
  );
}
// Shared failure handler: put the quote back at its index and report, unless a load()
// brought it back meanwhile.
function restoreDelete(p) {
  if (!S.quotes.some((q) => q.id === p.quote.id)) {
    S.quotes.splice(Math.min(p.index, S.quotes.length), 0, p.quote);
    fillFold(p.quote);
    renderList(true);
  }
  toast('Lỗi, thử lại');
}
function flushPendingDelete() {
  if (!S.pendingDelete) return;
  const p = S.pendingDelete;
  clearTimeout(p.timer);
  sendDelete(p);
  // The undo toast is no longer useful once the DELETE is on its way.
  const t = $('#toast');
  if (t && t.hasAttribute('data-show')) { t.removeAttribute('data-show'); t.style.pointerEvents = 'none'; }
}
async function doSync(btn) {
  if (btn.hasAttribute('data-busy')) return;
  btn.setAttribute('data-busy', ''); btn.disabled = true;
  btn.querySelector('.sync-lbl').textContent = 'Đang đồng bộ…';
  navigator.vibrate?.(8);
  let ok = false;
  try {
    const r = await api('POST', '/api/sync');
    await load();
    ok = true;
    const more = r.more ? ' · còn nữa, bấm lại' : '';
    toast(r.added ? `✓ ${r.added} câu mới${more}` : `✓ Đã cập nhật · không có câu mới${more}`);
  } catch (err) {
    if (!(err instanceof AuthError)) toast('Đồng bộ lỗi, thử lại');
  } finally {
    const b = document.querySelector('.sync') || btn; // load() re-renders the header
    b.removeAttribute('data-busy'); b.disabled = false;
    b.querySelector('.sync-lbl').textContent = 'Đồng bộ';
    if (ok) { b.setAttribute('data-done', ''); setTimeout(() => b.removeAttribute('data-done'), 1400); }
  }
}

// ---------- events ----------
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'login') return;
  e.preventDefault();
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
    if (res.status === 204) { $('#stage').innerHTML = ''; await load(); return; }
    toast(res.status === 401 ? 'Sai mật khẩu' : 'Lỗi, thử lại');
  } catch (err) { if (!(err instanceof AuthError)) toast('Lỗi, thử lại'); }
  if (btn.isConnected) { btn.disabled = false; $('#pw').select(); }
});
document.addEventListener('input', (e) => {
  if (e.target.classList.contains('search')) { S.q = e.target.value; renderList(); }
  if (e.target.id === 'f-text') { S.sheet.text = e.target.value; grow(e.target); }
  if (e.target.id === 'f-newcol') S.sheet.newColName = e.target.value;
});
document.addEventListener('keydown', (e) => {
  const inSearch = e.target?.classList?.contains('search');
  // Touch: Enter in search closes the keyboard
  if (inSearch && e.key === 'Enter' && matchMedia('(pointer:coarse)').matches) e.target.blur();

  const isTyping = e.target?.matches?.('input') || e.target?.matches?.('textarea') || e.target?.matches?.('[contenteditable]');
  const sheetOpen = !!S.sheet;

  // ── Ctrl/⌘+K: anywhere but a sheet ───────────────────────────────
  if (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !sheetOpen) {
    e.preventDefault();
    const s = $('.search');
    if (s) { s.focus(); s.select(); }
    return;
  }

  // ── Sheet open ─────────────────────────────────────────────────
  if (sheetOpen) {
    // Ctrl/⌘+Enter clicks the primary button
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      const primary = $('#sheet .primary:not(:disabled)');
      if (primary) primary.click();
      return;
    }
    // Focus trap: Tab cycles within .sheet
    if (e.key === 'Tab') {
      e.preventDefault();
      const focusable = Array.from($('#sheet').querySelectorAll(
        'button:not([disabled]), [href], input, textarea, select, [tabindex]:not([tabindex="-1"])'
      ));
      if (!focusable.length) return;
      const idx = focusable.indexOf(document.activeElement);
      const next = e.shiftKey
        ? focusable[idx <= 0 ? focusable.length - 1 : idx - 1]
        : focusable[idx >= focusable.length - 1 ? 0 : idx + 1];
      if (next) next.focus();
      return;
    }
    // Esc closes
    if (e.key === 'Escape') { closeSheet(); return; }
    // Other keys: let through (typing, etc.)
    return;
  }

  // ── In .search input ────────────────────────────────────────────
  if (inSearch) {
    if (e.key === 'Escape') {
      if (S.q) { S.q = ''; e.target.value = ''; renderList(); }
      else e.target.blur();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const first = $('#list .item');
      if (first) first.focus({ preventScroll: true });
      return;
    }
    return;
  }

  // ── / focus ô tìm (chỉ khi không đang gõ và không có sheet mở)
  if (e.key === '/' && !isTyping) {
    e.preventDefault();
    const s = $('.search');
    if (s) { s.focus(); s.select(); }
    return;
  }

  // ── On a focused card ──────────────────────────────────────────
  const focusedCard = document.activeElement?.closest?.('.item');
  if (focusedCard) {
    if (e.key === 'Escape') { $('.search')?.focus(); return; }
    if (e.key === 'Enter' && document.activeElement === focusedCard) { // Enter on ⋯/Copy keeps its own click
      const id = focusedCard.dataset.id;
      copy(id, focusedCard.querySelector('.copy'));
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const id = focusedCard.dataset.id;
      const idx = shownList.findIndex((x) => x.id === id);
      if (idx === -1) return;
      const nextIdx = e.key === 'ArrowDown' ? idx + 1 : idx - 1;
      if (nextIdx < 0 || nextIdx >= shownList.length) return;
      if (nextIdx >= S.shown) appendMore();
      const target = document.querySelector(`.item[data-id="${CSS.escape(shownList[nextIdx].id)}"]`);
      if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' }); }
      return;
    }
    return;
  }
}, true);
// Desktop: mouse wheel and drag scroll the chip row (touch already swipes it natively).
let drag = null, dragged = false;
document.addEventListener('pointerdown', (e) => {
  dragged = false;
  const c = e.pointerType === 'mouse' && e.button === 0 && e.target.closest('.chips');
  drag = c ? { c, x: e.clientX, left: c.scrollLeft } : null;
});
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (Math.abs(dx) > 4) dragged = true;
  if (dragged) drag.c.scrollLeft = drag.left - dx;
});
document.addEventListener('pointerup', () => { drag = null; });
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]'); if (!t || !$('#stage').contains(t)) return;
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'copy') copy(id, t);
  else if (a === 'more') {
    // P2: toggle .clamp and the button label on that one card only.
    S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id);
    const expanded = S.expanded.has(id);
    const card = t.closest('.item');
    card?.querySelector('.text')?.classList.toggle('clamp', !expanded);
    t.textContent = expanded ? 'Thu gọn' : 'Xem thêm';
  }
  else if (a === 'col') {
    if (dragged) return;
    S.col = t.dataset.col;
    renderList();
    // U4: update data-on/aria-pressed on the existing chip buttons instead of
    // rebuilding them with renderChips().
    document.querySelectorAll('#chips .chip').forEach((b) => {
      const on = b.dataset.col === S.col;
      if (on) b.setAttribute('data-on', ''); else b.removeAttribute('data-on');
      b.setAttribute('aria-pressed', String(on));
    });
  }
  else if (a === 'sync') run(() => doSync(t));
  else if (a === 'menu') openSheet({ type: 'menu', id }, t);
  else if (a === 'edit') openSheet(editState('edit', byId(id)), t);
  else if (a === 'add') openSheet(editState('add'), t);
  else if (a === 'pickcol') { S.sheet.col = t.dataset.col; S.sheet.newCol = false; renderSheet(); }
  else if (a === 'newcol') { S.sheet.newCol = true; S.sheet.focus = '#f-newcol'; renderSheet(); }
  else if (a === 'del') doDelete(id);
  else if (a === 'split') {
    const x = byId(id);
    const { parts, mode } = splitParts(x.text);
    if (parts.length < 2) { toast('Câu này chỉ có 1 đoạn'); return; }
    openSheet({ type: 'split', id, parts, mode, cuts: parts.slice(1).map(() => mode !== 'sentence') });
  }
  else if (a === 'cut') { S.sheet.cuts[+t.dataset.i] ^= 1; renderSheet(); }
  else if (a === 'close') closeSheet();
  else if (a === 'clearq') { S.q = ''; const si = $('.search'); if (si) si.value = ''; renderList(); }
  else if (a === 'retry') {
    S.loadError = false;
    load().catch((e) => {
      if (e instanceof AuthError) return;
      console.warn(e);
      S.loadError = true;
      renderList(true);
    });
  }
  else if (a === 'undo') {
    if (!S.pendingDelete) return;
    clearTimeout(S.pendingDelete.timer);
    const q = S.pendingDelete.quote;
    const idx = Math.min(S.pendingDelete.index, S.quotes.length);
    if (!S.quotes.some((qq) => qq.id === q.id)) {
      S.quotes.splice(idx, 0, q);
      fillFold(q);
    }
    S.pendingDelete = null;
    // P2: undo — if one column (phone), insert the card element at its index;
    // with more columns, full renderList(true) is acceptable.
    const to = $('#toast');
    if (to) { to.removeAttribute('data-show'); to.style.pointerEvents = 'none'; }
    if (colN() === 1) {
      shownList = visible();
      const pos = shownList.findIndex((x) => x.id === q.id);
      if (pos >= 0 && pos <= S.shown) {
        const toks = tokens(S.q);
        const colm = document.querySelector('#list .colm');
        const ref = colm?.querySelectorAll('.item')[pos];
        if (ref) ref.insertAdjacentHTML('beforebegin', item(q, toks));
        else colm?.insertAdjacentHTML('beforeend', item(q, toks));
        S.shown = Math.min(S.shown + 1, shownList.length);
        $('#count').textContent = countLine(shownList.length);
      } else if (pos >= 0) {
        // Undone quote is beyond the drawn window: just update count.
        $('#count').textContent = countLine(shownList.length);
      } else {
        // Undone quote is filtered out: full re-render to update count etc.
        renderList(true);
      }
    } else {
      renderList(true);
    }
  }
  else if (a === 'save' || a === 'dosplit') {
    if (t.disabled) return;
    t.disabled = true;
    run(() => (a === 'save' ? save() : doSplit())).finally(() => { t.disabled = false; });
  }
});

navigator.serviceWorker?.register('/sw.js').catch((e) => console.warn('sw', e));
load().catch((e) => {
  if (e instanceof AuthError) return;
  console.warn(e);
  S.loadError = true;
  if (!$('#list')) mountShell();
  renderList();
});
