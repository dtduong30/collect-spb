# quote-vault polish Implementation Plan

> **For agentic workers:** each task runs as one `fk do` session in its own worktree. Steps use checkbox (`- [ ]`) syntax. Do not commit; the orchestrator reviews and commits.

**Goal:** Ship the 10 items of the polish spec: accent-free multi-word search, less motion, correct desktop column order, no tag UI, keyboard shortcuts, a11y, undo delete, Discord source link, sentence split, quieter card labels.

**Architecture:** Client stays plain JS/CSS with no build step. Pure text logic (fold, match, highlight, split) moves to a new ES module `public/text.js`, which both the browser and the node tests import. `app.js` becomes a module (`<script type="module">`). The server change is limited to returning `channel_id` and `guild_id`.

**Tech Stack:** Vanilla JS (ES modules), CSS, Cloudflare Worker + D1, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-04-quote-vault-polish-design.md` (read it in full; item numbers below refer to it).

## Global Constraints

- All paths below are relative to `quote-vault/`. Test command, run from the worktree root: `node --test 'quote-vault/test/*.test.mjs'`
- No libraries, no webfonts, no build step. Only existing CSS variables (`--accent`, `--mute`, `--line`, `--bg`, `--fg`, `--ease`).
- Keep the desktop chip drag/wheel scroll code (pointerdown/pointermove/wheel handlers, the `dragged` guard on `col` clicks) working.
- Do not add any new animation. Keep the copy feedback, the sheet slide/pop, the toast and the sync spinner.
- Every UI string is Vietnamese with full diacritics, copied exactly from the spec.
- Every behavior must work at 390×844 touch AND 1440×900 mouse.
- Performance: `fold()` is cached per quote; a search keystroke re-renders only `#list` and `#count`.
- Do not touch `public/sw.js`; the orchestrator bumps it at the end.

## Review Focus

1. Text stored in NFD or with mixed `đ`/`Đ`: highlight must still wrap the right original characters. Test: `highlight` on an NFD string (Task 1).
2. A query of only spaces, or a query containing regex/HTML characters (`<b>`, `(`, `*`): no crash, no injected HTML. Test: `highlight('a<b>c', ...)` output stays escaped (Task 1).
3. Resizing the desktop window across the column threshold while cards are drawn: order stays correct and no card is drawn twice. Checked by Playwright (Task 1).
4. Undo after the list was re-filtered or re-synced during the 5 s window: the quote goes back once, never twice. Checked by Playwright (Task 3).
5. Keyboard shortcuts must not fire while typing in the textarea or the new-collection input (`/` typed inside a quote stays text). Checked by Playwright (Task 2).

---

### Task 1: `qv-search` (spec items 1, 2, 3, 4, 10)

**Files:**
- Create: `public/text.js`, `test/text.test.mjs`
- Modify: `public/app.js`, `public/app.css`, `public/index.html` (script tag → `type="module"`)

**Interfaces:**
- Produces (in `public/text.js`, all named exports):
  - `fold(s: string) => string`: NFC first, then for each char: NFD, strip `\p{M}`, map `đ/Đ` to `d`, lowercase. **Output length equals NFC input length** (one output char per input char) so indexes map 1:1.
  - `tokens(q: string) => string[]`: `fold(q).split(/\s+/).filter(Boolean)`.
  - `matches(hay: string, toks: string[]) => boolean`: every token is a substring of `hay` (hay is already folded).
  - `highlight(text: string, toks: string[]) => string`: HTML-escaped `text` (NFC) with every token range wrapped in `<mark>`; overlapping or touching ranges merged into one.
  - `esc(s: string) => string`: moved here from app.js, same behavior.
- `app.js` keeps a per-quote cache `foldCache: Map<id, string>` of `fold(text + ' ' + collectionName)`, rebuilt for a quote when it is saved or split, and fully rebuilt after `load()`.

- [ ] **Step 1: Write `test/text.test.mjs`**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, tokens, matches, highlight } from '../public/text.js';

test('fold strips Vietnamese marks, keeps length', () => {
  assert.equal(fold('Người ĐÀ nẵng'), 'nguoi da nang');
  assert.equal(fold('người').length, 'người'.normalize('NFC').length);
  assert.equal(fold('người'), 'nguoi'); // NFD input
});
test('tokens + matches: every word, any order', () => {
  const hay = fold('Người thâm trầm sâu sắc Câu từ hay');
  assert.equal(matches(hay, tokens('tham nguoi')), true);
  assert.equal(matches(hay, tokens('nguoi voz')), false);
  assert.deepEqual(tokens('   '), []);
  assert.equal(matches(hay, []), true);
});
test('highlight wraps original chars and escapes HTML', () => {
  assert.equal(highlight('Người thâm', tokens('nguoi')), '<mark>Người</mark> thâm');
  assert.equal(highlight('a<b>c', tokens('b')), 'a&lt;<mark>b</mark>&gt;c');
  assert.equal(highlight('aaa', tokens('a aa')), '<mark>aaa</mark>');
  assert.equal(highlight('x (y*', tokens('(y*')), 'x <mark>(y*</mark>');
});
```

- [ ] **Step 2: Run** `node --test 'quote-vault/test/*.test.mjs'`. Expected: `text.test.mjs` fails (module not found); the other tests pass.
- [ ] **Step 3: Implement `public/text.js`** with the signatures above. No regex built from user input (use `indexOf` loops).
- [ ] **Step 4: Run the tests again.** Expected: all pass.
- [ ] **Step 5: `app.js` → module.** Change `index.html` to `<script type="module" src="/app.js"></script>`, `import { esc, fold, tokens, matches, highlight } from './text.js'`, drop `'use strict'` and the local `esc`. Add `'/text.js'` to nothing else (the orchestrator updates `sw.js` SHELL).
- [ ] **Step 6: Search (item 1).** `visible()` uses `tokens(S.q)` + `foldCache`. `textHtml` uses `highlight` when there are tokens. Search input: placeholder `Tìm câu, chủ đề…`, `enterkeyhint="search"`; Enter blurs the input. CSS `mark`: `background: rgba(166,97,60,.18); color: inherit; border-radius: 3px; padding: 0 1px;` inheriting font and weight.
- [ ] **Step 7: Motion (item 2).** Delete the `rise` keyframes, the `.item` animation and the `nth-child` delays.
- [ ] **Step 8: Columns (item 3).** `renderList` builds `N` `div.colm` children inside `#list`, with `N = innerWidth < 720 ? 1 : clamp(floor(mainWidth / 300), 1, 3)`. Card `i` goes into column `i % N`, and `appendMore` keeps the rotation going from `S.shown`. `PAGE = 40` everywhere. A `resize` listener re-renders (keep=true) only when `N` changes. Replace the `columns:300px` CSS with `display:flex; gap:14px; align-items:flex-start` on `main` and `flex:1; min-width:0; display:grid; gap:14px` on `.colm`. Keep `content-visibility`.
- [ ] **Step 9: Tag UI out (item 4).** Remove `.tagbox`, `.sugg`, `addTag`, the `untag/addtag` actions, the `f-tag` keydown handling, and the `tags` in `save()`'s body (do not send `tags`). Remove the tags from the card footer. Remove the CSS for `.tagbox .tg .sugg`.
- [ ] **Step 10: Labels, count, empty state (item 10).** `.foot .col`: `text-transform:none; letter-spacing:0; font-size:12px; font-weight:500; color:var(--mute)`. Count copy is exact: `232 câu` / `18 câu · Tộc` / `5 câu khớp “người”` (with both collection and query: `5 câu · Tộc · khớp “người”`). Empty state: `<div class="empty">Không thấy câu nào khớp “x”<button data-act="clearq">Xoá tìm kiếm</button></div>`, or `Chưa có câu nào` when the vault is empty. `clearq` clears `S.q` and the input, then re-renders.
- [ ] **Step 11: Run the tests.** Expected: all pass. Report which of spec acceptance criteria 1–4 and 10 you could not verify without a browser.

### Task 2: `qv-keys` (spec items 5, 7)

**Files:** Modify `public/app.js`, `public/app.css`. Base: Task 1's commit.

**Interfaces:**
- Consumes: Task 1's `#list > .colm > article.item` structure and `S.q`.
- Produces: `openSheet(s, opener?: Element)` stores `S.opener = opener ?? document.activeElement`; `closeSheet()` focuses `S.opener` if it is still connected. Cards render with `tabindex="-1"` and `data-id`.

- [ ] **Step 1: Shortcuts (item 5).** One `keydown` listener. "Typing" = the target is an `input`, a `textarea` or `[contenteditable]`.
  - Not typing and no sheet open: `/`, or `Ctrl/⌘+K` (anywhere, even while typing), focuses `.search` and selects its text.
  - In `.search`: `Esc` clears the text if there is any (re-render), otherwise blurs. `↓` focuses the first card in list order.
  - On a focused `.item`: `↑/↓` moves to the previous/next card **in list order (shownList index, not DOM column order)**, calling `appendMore()` first if the next card is not drawn yet; then `focus({preventScroll:true})` + `scrollIntoView({block:'nearest'})`. `Enter` runs copy; `Esc` focuses `.search`.
  - In a sheet: `Ctrl/⌘+Enter` clicks the sheet's `.primary` button.
  - No shortcut re-renders the list except `Esc` clearing the search.
- [ ] **Step 2: Hint.** Add a `<kbd class="kbd">/</kbd>` inside the search row, positioned at the right end of the input, shown only under `@media (hover:hover) and (pointer:fine)` and hidden while the input has text or focus.
- [ ] **Step 3: Focus ring.** A single `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` rule; cards get `border-radius` matching. Remove the default `outline:none` on inputs only where they already show the existing focus box-shadow.
- [ ] **Step 4: Sheet a11y (item 7).** The sheet gets `aria-labelledby="sh-title"`, and `head()` renders `<h3 id="sh-title">`. On open, focus the textarea for add/edit, otherwise the first `.act`/button. Tab and Shift+Tab wrap inside `.sheet`. Close returns focus to the opener (spec item 7). Escape keeps closing.
- [ ] **Step 5: Labels (item 7).** The chips row gets `role="group" aria-label="Collection"` and each chip `aria-pressed="true|false"`. The `⋯` button gets `aria-label="Tuỳ chọn"`; the copy button `aria-label="Copy"`.
- [ ] **Step 6: Run the tests** (`node --test 'quote-vault/test/*.test.mjs'`). Expected: all pass. Report what needs a browser check.

### Task 3: `qv-actions` (spec items 6, 8, 9)

**Files:** Modify `public/app.js`, `public/app.css`, `public/text.js`, `src/db.js`, `src/worker.js`, `test/api.test.mjs`, `test/text.test.mjs`. Base: Task 2's commit.

**Interfaces:**
- Consumes: `openSheet/closeSheet` focus handling (Task 2); `foldCache` (Task 1).
- Produces: `GET /api/quotes` → `{ collections, quotes, guild_id }`, and each quote now also has `channel_id: string|null`. `text.js` gains `splitParts(text: string) => { parts: string[], mode: 'para'|'line'|'sentence' }`.

- [ ] **Step 1: Write the tests first.**
  - In `test/api.test.mjs`, a new test `list returns guild_id and channel_id`: env gets `GUILD_ID: 'g1'`; after a POST, `GET /api/quotes` has `json.guild_id === 'g1'` and `json.quotes[0].channel_id === null`.
  - In `test/text.test.mjs`, a new test `splitParts`:
    - `splitParts('a\n\nb')` → `{parts:['a','b'], mode:'para'}`
    - `splitParts('a\nb')` → mode `'line'`
    - `splitParts('Một câu. Hai câu! Ba?')` → `{parts:['Một câu.','Hai câu!','Ba?'], mode:'sentence'}`
    - `splitParts('một câu')` → `{parts:['một câu'], mode:'sentence'}`
- [ ] **Step 2: Run** the tests. Expected: the 2 new tests fail.
- [ ] **Step 3: Server (item 8).** Add `channel_id` to `COLS` in `db.js`; `worker.js` returns `{ ...(await listAll(db)), guild_id: env.GUILD_ID ?? null }`.
- [ ] **Step 4: `splitParts`.** Order: paragraphs (`/\n\s*\n/`), then lines, then sentences (`/(?<=[.!?…])\s+/`), each part trimmed and empties dropped. Use the first mode that yields ≥2 parts, else return `mode: 'sentence'` with one part.
- [ ] **Step 5: Run** the tests. Expected: all pass.
- [ ] **Step 6: Split UI (item 9).** The `split` action uses `splitParts`. Default cuts are all `true` for `para`/`line` and all `false` for `sentence`. If there is 1 part, show the existing toast `Câu này chỉ có 1 đoạn`.
- [ ] **Step 7: Source line (item 8).** In the menu sheet, under the peek: `Lưu 12/11/2026 · <author>` (date `toLocaleDateString('vi-VN')` from `source_at`; omit missing parts). When `channel_id && S.guildId`, add an `<a class="act" href="https://discord.com/channels/${guild}/${channel_id}/${id}" target="_blank" rel="noopener">` row with label `Mở trên Discord`, styled like the other `.act` rows, with a small external-link icon in the same stroke style as `ICO`.
- [ ] **Step 8: Undo delete (item 6).** `Xoá` in the menu closes the sheet and removes the quote from `S.quotes` (remember its index), re-renders keep=true, and shows the toast `Đã xoá` with a `<button data-act="undo">Hoàn tác</button>`. Make the toast `pointer-events:auto` only while it has a button; it stays 5000 ms. After 5000 ms, call `DELETE`; on failure, put the quote back and toast `Lỗi, thử lại`. `undo` cancels the timer and splices the quote back at `min(index, length)` exactly once. A second delete while one is pending flushes the first one immediately. Remove the `del` confirm sheet and its `.warn` CSS.
- [ ] **Step 9: Run the tests.** Expected: all pass. Report what needs a browser check.

### Orchestrator, after each task (not the worker)

- [ ] Review the diff and run the tests in the worktree.
- [ ] Playwright against the scratch `wrangler dev` (232 real quotes) at 390×844 touch and 1440×900 mouse: the spec acceptance criteria for that task's items, plus screenshots; also measure the keystroke cost (< 16 ms of script).
- [ ] Get the author's approval, commit on `orch/<slug>`, and base the next task on it.
- [ ] At the end: in `sw.js`, set `VERSION = 'qv-5'` and add `'/text.js'` to `SHELL`. Run the full check again at both sizes, then merge into the `quote-vault` branch once the author says so.
