# art-pulse v3.2 quiet UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every screen read like Apple Notes: in-place editing, no labels/helper text, one shared `⋯` menu, system light/dark theme.

**Architecture:** Same components, stripped. One new `components/Menu.tsx` (⋯ popover) reused everywhere. Two pure helpers (`nextStatus`, `rowMark`) carry the only new logic and get unit tests; the rest is markup + CSS checked by build and a manual pass.

**Tech Stack:** Next.js 15, React 19, Dexie, vitest, plain CSS (`app/globals.css`).

**Spec:** `docs/superpowers/specs/2026-11-28-art-pulse-quiet-ui-design.md`

## Global Constraints
- No taglines, helper text or secondary labels; fix the layout instead.
- No data/sync/schema change; existing tests keep passing, never loosened.
- No new dependencies. Colors only as CSS tokens on `:root`, dark values under `@media (prefers-color-scheme: dark)`.
- Touch targets ≥ 44 px; every icon-only button has `aria-label` (Vietnamese).
- Motion < 200 ms, `ease-out`, disabled under `prefers-reduced-motion`.
- Keep Vietnamese copy short: allowed visible words are field values, button verbs, tab names, section names, menu item names.
- Commands: `npx vitest run`, `npx tsc --noEmit`, `npx next build` (stop `next dev` first; they share `.next`).

## Review Focus
1. Blur-save on title/link while the item changes underneath (sync pull): must not revert a newer value → Detail keeps using `update()` fresh-row pattern (`save(fn)`); Task 3 keeps it.
2. Empty title typed → keep old title (never save ""). Task 3 manual check.
3. Link cleared → `url: null`, site kept (`setUrl` test exists in `test/triage.test.ts`).
4. `⋯` menu on phone near screen bottom / inside the sticky bulk bar: must stay on screen and close on outside tap + Escape. Task 2 manual check.
5. Dark/light contrast of dimmed "Đã xem" rows and chips ≥ 4.5:1 for titles, ≥ 3:1 for dim counts. Task 1 manual check.

---

## Session S1: theme, Menu, Detail

### Task 1: Warm system theme

**Files:** Modify `app/globals.css` (`:root` tokens at top; `.chip`, `.btn`, `.row`, `.sec`, `.det`, borders).

**Interfaces:** Produces tokens `--bg --s1 --s2 --line --tx --mu --dim --bd --accent --red` (keep existing names so all rules keep working; add `--accent`, replace uses of `--green` as accent with `--accent`).

- [ ] Light palette (warm paper): `--bg:#fbfaf7 --s1:#f4f2ed --s2:#ece9e2 --line:#e4e0d8 --tx:#1d1b18 --mu:#6e685f --dim:#8a847a --bd:#cfc9be --accent:#d9a400 --red:#d63c3c`.
- [ ] Dark palette under `@media (prefers-color-scheme: dark)`: `--bg:#1c1b19 --s1:#242320 --s2:#2d2b28 --line:#36332f --tx:#ece8e1 --mu:#a39d93 --dim:#8a847a --bd:#57524b --accent:#f2c230 --red:#ff6b6b`. Add `color-scheme: light dark` on `:root`.
- [ ] Remove row borders → 1px `--line` hairline only between rows; `.btn` borderless on `--s2`; focus ring `--accent`.
- [ ] `.chip.fill` (diễn viên: `--s2` bg, no border) and `.chip` (tag: 1px `--bd` outline). Add `.mark` (6 px accent dot) and `.row.done .t{color:var(--dim)}`.
- [ ] Run `npx next build` → succeeds; open localhost in light + dark (system toggle) → readable.

### Task 2: Shared ⋯ Menu

**Files:** Create `components/Menu.tsx`; CSS `.menu`, `.menu-pop` in `app/globals.css`.

**Interfaces:**
- Produces: `export default function Menu({ label, children }: { label: string; children: React.ReactNode })` renders a `⋯` button (`aria-label={label}`, `aria-haspopup="menu"`, `aria-expanded`) and, when open, a popover `role="menu"` containing `children`. Children are `<MenuItem>` and free content (e.g. an input).
- Produces: `export function MenuItem({ onSelect, danger, children }: { onSelect: () => void; danger?: boolean; children: React.ReactNode })` → `role="menuitem"` button; selecting closes the menu.

- [ ] Use the native `popover="auto"` attribute + `popoverTarget` on the trigger (React 19 supports it): light-dismiss and Escape come free. Position with CSS anchoring fallback: `position: fixed`, computed from trigger `getBoundingClientRect()` on `toggle` event, clamped inside viewport (Review Focus 4).
- [ ] Fade/scale-in 150 ms (`@starting-style`), none under reduced motion.
- [ ] `npx tsc --noEmit` clean.

### Task 3: Detail in place

**Files:** Modify `components/Detail.tsx`, `lib/selectors.ts`; Test `test/selectors.test.ts`.

**Interfaces:**
- Consumes: `Menu`, `MenuItem` (Task 2); `setUrl`, `addTagStored`, `markPersonStored` (`lib/triage.ts`, exist); `onDelete` prop (exists, App handles undo).
- Produces: `export function nextStatus(s: Item['status']): Item['status']` in `lib/selectors.ts`.

- [ ] **Test** in `test/selectors.test.ts`:
```ts
it('nextStatus cycles — → Sẽ xem → Đang xem → Đã xem → —', () => {
  expect([null, 'Sẽ xem', 'Đang xem', 'Đã xem'].map((s) => nextStatus(s as never))).toEqual(['Sẽ xem', 'Đang xem', 'Đã xem', null]);
});
```
- [ ] Run `npx vitest run test/selectors.test.ts` → FAIL (not exported). Implement. → PASS.
- [ ] Detail layout, top to bottom, no `<dl>`/`<dt>`:
  1. Top bar: `×` (close, left on phone), `⋯` Menu (right).
  2. Title: `<input className="title">` styled as h2; blur/Enter saves trimmed value, empty → revert (Review Focus 2). Initial value `it.title || it.fetchedTitle || ''`; the separate fetchedTitle line is cut.
  3. Link: `<input>` + `↗` link (`aria-label="Mở link"`, `target=_blank rel=noreferrer noopener`), hidden when no url; blur saves via `save((c) => setUrl(c, url, ctx.sites))`. Code (`it.code`) shown as plain dim text when present.
  4. Diễn viên row: `.chip.fill` per person (tap → `onPerson`; `×` inside chip, `aria-label="Bỏ <name>"`) then `+` button → inline input (Enter/blur adds via `markPersonStored`, Escape cancels).
  5. Tag row: same with `.chip` outline, `addTagStored`.
  6. Status button (watch items only): shows `it.status ?? '—'`, tap → `save({ status: nextStatus(it.status) })`, `aria-label="Trạng thái"`.
  7. Note textarea, placeholder `Ghi chú`, no label.
- [ ] Menu items (in order): Tiến độ (input inside menu), Thread (`<select>` with "Không thread" + `channel › name`), Site (tap → `onSite`, only when site), Đăng Discord (checkbox + target text from `target()`), Nguồn gốc (expands raw sources), Lưu trữ / Khôi phục, Xoá (`danger`, calls `onDelete`).
- [ ] Remove: header dim line (kind · SFW · inbox), Sửa/Xong toggle and its state, labels.
- [ ] `npx vitest run`, `npx tsc --noEmit`, `npx next build` green. Manual: edit title/link/chips/status/thread, delete + Hoàn tác, light + dark, 390 px and desktop.
- [ ] Commit `feat(art-pulse): quiet Detail, shared menu, warm system theme`.

## Session S2: lists, header, Nguồn

### Task 4: Rows

**Files:** Modify `components/ItemList.tsx`, `lib/selectors.ts`, `components/Nguon.tsx` (group rows), `components/Nguoi.tsx` (person rows); Test `test/selectors.test.ts`.

**Interfaces:** Produces `export function rowMark(it: Item): 'watching' | 'done' | null` (`Đang xem` → watching, `Đã xem` → done, else null).

- [ ] **Test**: `rowMark` for each status + null.
- [ ] Item row = checkbox (select mode only) + title + `.mark` dot when watching; `.row.done` when done. Remove ICON span, meta line, right column (status, progress, 18+). Keep `ICON`/`KIND_NAME` exports only if still imported elsewhere; delete otherwise.
- [ ] Group rows (channel, thread, site, folder, person): name + dim count right (number only). Remove emoji icons, domain meta, "link"/"mục" words, inbox ⏳ count.
- [ ] Empty list returns `null` (drop the `empty` prop and its call-site strings).
- [ ] Tests/tsc/build green.

### Task 5: Sections, header, tabs, Nguồn ⋯

**Files:** Modify `components/Header.tsx`, `components/TabBar.tsx`, `components/Xem.tsx`, `components/Nguoi.tsx`, `components/Nguon.tsx`, `components/Filters.tsx`, `components/App.tsx` (search result headings), `app/globals.css`.

- [ ] Section headers: name only, no ` · N`; a section whose list is empty is not rendered. Remove every `.empty` line except one per whole-empty screen (`Trống`).
- [ ] Header: remove `.brand`; search placeholder `Tìm`; `+`; mode button becomes lock icon (`🔒`/`🔓`, `aria-label` "Mở 18+"/"Khoá 18+", accent when adult); sync dot stays.
- [ ] Unlock modal: one line `PIN`; buttons Mở / Face ID / Huỷ (first-time: Đặt).
- [ ] Nguồn thread page: buttons Đổi tên / Xoá thread → `Menu` (`label="Thêm thao tác"`); keep `Chọn` visible. Site page: Đổi tên / Gộp vào… → `Menu`. Back buttons: `←` + parent name only.
- [ ] Xem: drop "xem hết ›" text → section name itself is the button.
- [ ] Tests/tsc/build green; manual pass all tabs light/dark, phone/desktop.
- [ ] Commit `feat(art-pulse): quiet lists, header and Nguồn`.

## Session S3: Quick Add, Hộp thư

### Task 6: Quick Add

**Files:** Modify `components/QuickAdd.tsx`, `app/globals.css`.

**Interfaces:** Consumes `Menu`, `MenuItem`; existing `cycleKind`, `cycleThread`, `destText`.

- [ ] Remove the help line and the textarea example placeholder (placeholder `Dán link…`).
- [ ] Each preview line: title text + thread chip (`name` or `—`, tap cycles) + `Menu` with: Loại (current kind, select cycles via `cycleKind`), the `destText` as a disabled item, people/tags summary.
- [ ] Options row: `Sẽ xem` and `18+` as toggle chips (`aria-pressed`); SFW-mode note removed (18+ chip simply absent in SFW).
- [ ] Footer: Huỷ, Lưu (drop `<kbd>` hint; shortcut still works).
- [ ] Existing `test/quickadd.test.ts` green; tsc/build green.

### Task 7: Hộp thư

**Files:** Modify `components/Inbox.tsx`.

- [ ] Group header = reason text only; remove explanatory paragraphs, counts, "Theo lý do" section title, emoji empty line (whole-empty screen: `Trống`).
- [ ] Suggestion block title `Gộp trùng?` without count.
- [ ] Tests/tsc/build green; manual triage of one group + undo.
- [ ] Commit `feat(art-pulse): quiet Quick Add and Hộp thư`.

## Execution
Sessions run through rex-orchestrate (`fk do`), one worktree per session off `orch/art-pulse-plan`, in order S1 → S2 → S3 (S2/S3 consume `Menu`). The pending uncommitted v3.1 edit/delete work is committed first as the base.
