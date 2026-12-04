// Pure text logic shared by the browser client and the node tests.
// fold(): NFC first, then per char NFD → strip \p{M} → đ/Đ→d → lowercase.
// Output length equals NFC input length (one output char per input char), so
// indexes in the folded string map 1:1 onto the original string.
export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
export function fold(s) {
  const src = String(s).normalize('NFC');
  let out = '';
  for (const ch of src) {
    let t = ch.normalize('NFD').replace(/\p{M}/gu, '');
    if (t === 'đ' || t === 'Đ') t = 'd';
    out += t.toLowerCase();
  }
  return out;
}
export function tokens(q) {
  return fold(q).split(/\s+/).filter(Boolean);
}
export function matches(hay, toks) {
  return toks.every((t) => hay.indexOf(t) !== -1);
}
export function highlight(text, toks) {
  const src = String(text).normalize('NFC');
  const f = fold(src);
  const ranges = [];
  for (const t of toks) {
    if (!t) continue;
    let i = f.indexOf(t);
    while (i !== -1) {
      ranges.push([i, i + t.length]);
      i = f.indexOf(t, i + 1);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) { if (r[1] > last[1]) last[1] = r[1]; }
    else merged.push([r[0], r[1]]);
  }
  let html = '';
  let pos = 0;
  for (const [a, b] of merged) {
    html += esc(src.slice(pos, a)) + '<mark>' + esc(src.slice(a, b)) + '</mark>';
    pos = b;
  }
  html += esc(src.slice(pos));
  return html;
}
// Split a quote: paragraphs, else lines, else sentences (first mode giving ≥ 2 parts).
export function splitParts(text) {
  const s = (text || '').trim();
  if (!s) return { parts: [], mode: 'sentence' };
  for (const [mode, re] of [['para', /\n\s*\n/], ['line', /\n/], ['sentence', /(?<=[.!?…])\s+/]]) {
    const parts = s.split(re).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) return { parts, mode };
  }
  return { parts: [s], mode: 'sentence' };
}
