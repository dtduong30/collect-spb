'use strict';
// quote-vault client. Port of the approved prototype (Paper / adaptive pill / glass sheets).
const S = { quotes: [], collections: [], q: '', col: 'all', expanded: new Set(), sheet: null };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const colName = (id) => S.collections.find((c) => c.id === id)?.name ?? '';
const byId = (id) => S.quotes.find((q) => q.id === id);
const visible = () => {
  const q = S.q.trim().toLowerCase();
  return S.quotes.filter((x) => (S.col === 'all' || String(x.collection_id) === S.col)
    && (!q || x.text.toLowerCase().includes(q) || x.tags.some((t) => t.includes(q.replace(/^#/, '')))));
};
const long = (t) => t.length > 260 || t.split('\n').length > 6;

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
  S.quotes = data.quotes;
  if (!$('#list')) mountShell();
  renderList(true);
}

// ---------- shell ----------
const ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>`;
const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
const SYNC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 20v-4h-4"/></svg>';
function mountShell() {
  $('#stage').innerHTML = `<header><div class="brand">quote<b>.</b>vault</div><button class="sync" data-act="sync" aria-label="Đồng bộ từ Discord"><span class="sync-ic">${SYNC_ICON}</span><span class="sync-ok">${CHECK}</span><span class="sync-lbl">Đồng bộ</span></button></header><div class="count" id="count"></div>
    <main id="list"></main><div id="more" aria-hidden="true"></div>
    <div class="dock"><div class="chips" id="chips"></div><div class="srow"><input class="search" type="search" placeholder="Tìm câu, #tag…" aria-label="Tìm" value="${esc(S.q)}"><button class="add" data-act="add" aria-label="Thêm câu">+</button></div></div>
    <div class="toast" id="toast" role="status"></div><div id="sheet"></div>`;
}
function showLogin() {
  S.sheet = null;
  $('#stage').innerHTML = `<form class="login" id="login"><div class="brand">quote<b>.</b>vault</div>
    <input id="pw" type="password" placeholder="Mật khẩu" aria-label="Mật khẩu" autocomplete="current-password" required>
    <button class="primary" type="submit">Vào</button></form><div class="toast" id="toast" role="status"></div>`;
  $('#pw').focus();
}
const chipsHtml = () => [['all', 'Tất cả'], ...S.collections.map((c) => [String(c.id), c.name])]
  .map(([k, l]) => `<button class="chip" data-act="col" data-col="${esc(k)}" ${S.col === k ? 'data-on' : ''}>${esc(l)}</button>`).join('');
const textHtml = (x) => `<div class="text ${long(x.text) && !S.expanded.has(x.id) ? 'clamp' : ''}">${esc(x.text)}</div>`
  + (long(x.text) ? `<button class="more" data-act="more" data-id="${esc(x.id)}">${S.expanded.has(x.id) ? 'Thu gọn' : 'Xem thêm'}</button>` : '');
const tagsTxt = (x) => x.tags.map((t) => '#' + t).join(' ');
const item = (x) => `<article class="card item">${textHtml(x)}<div class="foot"><span class="col">${esc(colName(x.collection_id))}${x.tags.length ? ' · ' + esc(tagsTxt(x)) : ''}</span>`
  + `<button class="dots" data-act="menu" data-id="${esc(x.id)}" aria-label="Thêm">⋯</button>`
  + `<button class="copy" data-act="copy" data-id="${esc(x.id)}"><span class="ic" style="display:inline-flex;align-items:center;gap:6px">${ICON}<span class="lbl-c">Copy</span></span><span class="ic ok">${CHECK}</span></button></div></article>`;

// Progressive rendering: draw PAGE cards, add PAGE more when the sentinel nears the viewport.
// Search/filter still run over all quotes in memory. ponytail: data is still loaded whole;
// switch to delta sync (GET /api/quotes?since=) when the vault reaches a few thousand quotes.
// Desktop masonry columns reflow when cards are appended (cards jump columns), so desktop draws
// everything at once; content-visibility keeps that cheap. Phones draw PAGE at a time.
const PAGE = matchMedia('(min-width: 720px)').matches ? Infinity : 40;
let shownList = [];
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
  S.shown += next.length;
  $('#list').insertAdjacentHTML('beforeend', next.map(item).join(''));
  sentinel();
  // a tall screen may still show the sentinel: the observer won't re-fire without a state change
  requestAnimationFrame(() => {
    const m = $('#more');
    if (m && !m.hidden && m.getBoundingClientRect().top < innerHeight + 800) appendMore();
  });
}
// keep=true (after edit/sync/expand) keeps how many cards are drawn so the page doesn't jump.
function renderList(keep = false) {
  if (S.col !== 'all' && !S.collections.some((c) => String(c.id) === S.col)) S.col = 'all';
  shownList = visible();
  S.shown = Math.min(shownList.length, keep ? Math.max(S.shown || 0, PAGE) : PAGE);
  $('#list').innerHTML = shownList.slice(0, S.shown).map(item).join('') || '<p style="padding:24px;opacity:.6">Không có câu nào.</p>';
  sentinel();
  $('#chips').innerHTML = chipsHtml();
  $('#count').textContent = `${shownList.length} câu`;
}
function toast(msg) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.setAttribute('data-show', '');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.removeAttribute('data-show'), 1400);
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
function openSheet(s) { S.sheet = s; renderSheet(); }
function closeSheet() { S.sheet = null; if ($('#sheet')) $('#sheet').innerHTML = ''; }
const allTags = () => [...new Set(S.quotes.flatMap((q) => q.tags))];
const head = (title) => `<div class="sh-head"><h3>${title}</h3><button class="x" data-act="close" aria-label="Đóng">✕</button></div>`;
const peek = (x) => `<p class="peek">${esc(x.text.slice(0, 120))}${x.text.length > 120 ? '…' : ''}</p>`;
const ICO = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
  split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8 7.5L20 18M8 16.5L20 6"/></svg>',
  del: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
};
function renderSheet() {
  const s = S.sheet, x = s.id && byId(s.id);
  let body = '';
  if (s.type === 'menu') body = `${head('Tuỳ chọn')}${peek(x)}
    <div class="acts"><button class="act" data-act="edit" data-id="${esc(x.id)}">${ICO.edit}<span>Sửa<small>Chữ, collection, tag</small></span></button>
    <button class="act" data-act="split" data-id="${esc(x.id)}">${ICO.split}<span>Tách<small>Chia thành nhiều câu</small></span></button>
    <button class="act danger" data-act="del" data-id="${esc(x.id)}">${ICO.del}<span>Xoá</span></button></div>`;
  if (s.type === 'edit' || s.type === 'add') {
    // Inbox is always offered; the server creates it on first use.
    const names = [...new Set([...S.collections.map((c) => c.name), 'Inbox'])];
    const sugg = allTags().filter((t) => !s.tags.includes(t)).slice(0, 8);
    body = `${head(s.type === 'add' ? 'Thêm câu mới' : 'Sửa câu')}
    <label class="lbl" for="f-text">Nội dung</label>
    <textarea id="f-text" placeholder="Dán hoặc gõ câu…">${esc(s.text)}</textarea>
    <div class="lbl">Collection</div>
    <div class="pick">${names.map((c) => `<button class="pc" data-act="pickcol" data-col="${esc(c)}" ${!s.newCol && c === s.col ? 'data-on' : ''}>${esc(c)}</button>`).join('')}
      ${s.newCol ? `<input id="f-newcol" class="pc-in" placeholder="Tên collection mới" value="${esc(s.newColName)}">` : '<button class="pc pc-new" data-act="newcol">+ Mới</button>'}</div>
    <label class="lbl" for="f-tag">Tag</label>
    <div class="tagbox">${s.tags.map((t) => `<span class="tg">#${esc(t)}<button data-act="untag" data-tag="${esc(t)}" aria-label="Bỏ tag ${esc(t)}">✕</button></span>`).join('')}
      <input id="f-tag" placeholder="${s.tags.length ? '' : 'gõ tag rồi Enter'}" autocomplete="off"></div>
    ${sugg.length ? `<div class="sugg">${sugg.map((t) => `<button data-act="addtag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="row"><button class="ghost" data-act="close">Huỷ</button><button class="primary" data-act="save">Lưu</button></div>`;
  }
  if (s.type === 'split') {
    const pieces = pieceTexts(s);
    body = `${head('Tách câu')}<p class="peek">Chạm vào vạch giữa các đoạn để cắt hoặc nối.</p>`
      + s.parts.map((p, i) => `<div class="seg">${esc(p)}</div>` + (i < s.parts.length - 1 ? `<button class="cut" data-act="cut" data-i="${i}" ${s.cuts[i] ? 'data-on' : ''}>${s.cuts[i] ? '✂ cắt tại đây' : 'nối liền'}</button>` : '')).join('')
      + `<div class="row"><button class="ghost" data-act="close">Huỷ</button><button class="primary" data-act="dosplit" ${pieces.length < 2 ? 'disabled' : ''}>Tách thành ${pieces.length} câu</button></div>`;
  }
  if (s.type === 'del') body = `${head('Xoá câu này?')}${peek(x)}<p class="warn">Không hoàn tác được.</p>
    <div class="row"><button class="ghost" data-act="close">Huỷ</button><button class="primary danger-fill" data-act="dodel" data-id="${esc(x.id)}">Xoá</button></div>`;
  const open = $('#sheet .sheet');
  if (open) open.innerHTML = body; // re-render in place: no re-animation
  else $('#sheet').innerHTML = `<div class="backdrop" data-act="close"></div><div class="sheet" role="dialog" aria-modal="true">${body}</div>`;
  grow($('#f-text'));
  if (s.focus) { $(s.focus)?.focus(); s.focus = null; }
}
// Edit textarea auto-grows to its content (capped by CSS max-height).
function grow(ta) { if (!ta) return; ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; }
function addTag(raw) {
  const t = raw.trim().replace(/^#+/, '').toLowerCase();
  if (t && !S.sheet.tags.includes(t)) S.sheet.tags.push(t);
  S.sheet.focus = '#f-tag'; renderSheet();
}
function editState(type, x) {
  const col = x ? colName(x.collection_id) : S.col === 'all' ? 'Inbox' : colName(+S.col);
  return { type, id: x?.id, text: x?.text || '', col, tags: x ? [...x.tags] : [], newCol: false, newColName: '' };
}
function pieceTexts(s) {
  const out = [[]];
  s.parts.forEach((p, i) => { out.at(-1).push(p); if (s.cuts[i]) out.push([]); });
  return out.map((g) => g.join('\n\n'));
}

// ---------- actions ----------
async function save() {
  const sh = S.sheet, pending = $('#f-tag')?.value; if (pending) addTag(pending);
  const text = sh.text.trim(); if (!text) { $('#f-text').focus(); return; }
  const existing = !sh.newCol && S.collections.find((c) => c.name === sh.col);
  const name = sh.newCol ? sh.newColName.trim() : sh.col;
  if (!existing && !name) { $('#f-newcol')?.focus(); return; }
  const body = { text, tags: [...sh.tags], ...(existing ? { collection_id: existing.id } : { collection_name: name }) };
  const q = sh.type === 'add' ? await api('POST', '/api/quotes', body) : await api('PATCH', `/api/quotes/${encodeURIComponent(sh.id)}`, body);
  if (!S.collections.some((c) => c.id === q.collection_id)) {
    S.collections.push({ id: q.collection_id, name });
    S.collections.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  if (sh.type === 'add') S.quotes.unshift(q);
  else S.quotes[S.quotes.findIndex((x) => x.id === sh.id)] = q;
  closeSheet(); renderList(true); toast('Đã lưu');
}
async function doSplit() {
  const s = S.sheet;
  const { quotes } = await api('POST', `/api/quotes/${encodeURIComponent(s.id)}/split`, { pieces: pieceTexts(s) });
  S.quotes.splice(S.quotes.findIndex((q) => q.id === s.id), 1, ...quotes);
  closeSheet(); renderList(true); toast(`Đã tách thành ${quotes.length} câu`);
}
async function doDelete(id) {
  await api('DELETE', `/api/quotes/${encodeURIComponent(id)}`);
  S.quotes = S.quotes.filter((q) => q.id !== id);
  closeSheet(); renderList(true); toast('Đã xoá');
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
    toast(r.added ? `✓ ${r.added} câu mới` : '✓ Đã cập nhật · không có câu mới');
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
  if (e.target.id === 'f-tag') {
    if (['Enter', ',', ' '].includes(e.key)) { e.preventDefault(); addTag(e.target.value); }
    else if (e.key === 'Backspace' && !e.target.value && S.sheet.tags.length) { S.sheet.tags.pop(); S.sheet.focus = '#f-tag'; renderSheet(); }
  }
  if (e.key === 'Escape' && S.sheet) closeSheet();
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
document.addEventListener('wheel', (e) => {
  const c = e.target.closest?.('.chips');
  if (c && !e.deltaX && e.deltaY) { c.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]'); if (!t || !$('#stage').contains(t)) return;
  const a = t.dataset.act, id = t.dataset.id;
  if (a === 'copy') copy(id, t);
  else if (a === 'more') { S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id); renderList(true); }
  else if (a === 'col') { if (dragged) return; S.col = t.dataset.col; renderList(); }
  else if (a === 'sync') run(() => doSync(t));
  else if (a === 'menu') openSheet({ type: 'menu', id });
  else if (a === 'edit') openSheet(editState('edit', byId(id)));
  else if (a === 'add') openSheet(editState('add'));
  else if (a === 'pickcol') { S.sheet.col = t.dataset.col; S.sheet.newCol = false; renderSheet(); }
  else if (a === 'newcol') { S.sheet.newCol = true; S.sheet.focus = '#f-newcol'; renderSheet(); }
  else if (a === 'untag') { S.sheet.tags = S.sheet.tags.filter((g) => g !== t.dataset.tag); renderSheet(); }
  else if (a === 'addtag') addTag(t.dataset.tag);
  else if (a === 'del') openSheet({ type: 'del', id });
  else if (a === 'split') {
    const x = byId(id);
    let parts = x.text.split(/\n\s*\n/); if (parts.length < 2) parts = x.text.split('\n');
    parts = parts.map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) { toast('Câu này chỉ có 1 đoạn'); return; }
    openSheet({ type: 'split', id, parts, cuts: parts.slice(1).map(() => true) });
  }
  else if (a === 'cut') { S.sheet.cuts[+t.dataset.i] ^= 1; renderSheet(); }
  else if (a === 'close') closeSheet();
  else if (a === 'save' || a === 'dosplit' || a === 'dodel') {
    if (t.disabled) return;
    t.disabled = true;
    run(() => (a === 'save' ? save() : a === 'dosplit' ? doSplit() : doDelete(id))).finally(() => { t.disabled = false; });
  }
});

navigator.serviceWorker?.register('/sw.js').catch((e) => console.warn('sw', e));
load().catch((e) => {
  if (e instanceof AuthError) return;
  console.warn(e);
  mountShell(); renderList(); toast('Lỗi, thử lại');
});
