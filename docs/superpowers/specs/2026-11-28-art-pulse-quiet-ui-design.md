# art-pulse v3.2: quiet UI (design)

Date: 2026-11-28. Builds on `2026-11-28-art-pulse-threads-design.md`.

## Why
Owner wants the app to feel like Apple Notes / Linear: simple purpose, architecture, design, implementation. The v3.1 "Sửa" toggle reads clunky; screens lean on labels and helper text.

Rule: no taglines, helper text or secondary labels. If a screen needs one to make sense, fix the layout instead.

## Decisions (owner, via interview)
1. **Detail edits in place** (no Sửa mode). Title is an input that looks like a heading. Link is an input with a small ↗ that opens it. Saves on blur/Enter.
2. **Chips without labels**: diễn viên row = filled chips, tag row = outline chips; each row ends with `+` (tap → inline input). Chip `×` removes.
3. **Status = one button cycling** `— → Sẽ xem → Đang xem → Đã xem → —`.
4. **Note** stays, no label, no placeholder beyond "Ghi chú".
5. **Everything else goes in `⋯`** (top-right of Detail): Tiến độ, Thread, Site, Đăng Discord, Nguồn gốc, Lưu trữ / Khôi phục, Xoá (soft delete + 8 s Hoàn tác, already built).
6. **Theme follows system** (light + dark), warm Notes palette, warm yellow accent. Fewer borders/boxes.
7. **Motion subtle**: ⋯ menu, chip add/remove, sheet < 200 ms; respects reduced motion.
8. **Lists**: item rows = title only. Đang xem → small accent dot; Đã xem → dimmed title. Channel/thread/site/person rows = name + dim count on the right (no "link" word, no domain meta, no emoji icons).
9. **Section headers**: name only, small and dim, no counts; an empty section is hidden (no "Trống"/"Chưa có…" text). A whole empty screen may show one short line.
10. **Header**: no app name; search (placeholder "Tìm") + small lock icon for 18+ (accent when on) + `+`. **Tab bar**: short words, unchanged set.
11. **Quick Add**: each line shows one chip, the thread; kind and destination move to the line's `⋯`. **Hộp thư**: groups titled by reason, no explanatory copy.
12. Thread page keeps Chọn → bulk bar; Đổi tên / Xoá thread / site Đổi tên / Gộp vào move into that page's `⋯`.

## Non-goals
New features, data changes, keyboard shortcut system, new tabs.

## Constraints
- No data/sync/schema change. Existing tests keep passing; behaviour (save, undo, merge, mode/PIN, sync) unchanged.
- One shared `Menu` (⋯) component reused by Detail, thread/site pages and Quick Add lines; native `<dialog>`/popover where it fits.
- Colors as CSS tokens on `:root` with a `prefers-color-scheme` block; no new dependencies.
- 44 px touch targets; every icon-only button has `aria-label`.

## Acceptance criteria
1. Detail: tap title / link → editable; blur saves; ↗ opens link; no Sửa button; no `<dt>` labels.
2. Detail `⋯` holds Tiến độ, Thread, Site, Discord, Nguồn gốc, Lưu trữ, Xoá; Xoá shows Hoàn tác 8 s and undo restores.
3. Status button cycles 4 states and saves each tap.
4. Diễn viên / tag rows: add via `+`, remove via `×`, visually distinct without labels.
5. Item rows show only the title (+ Đang xem dot, Đã xem dimmed); group rows show name + count.
6. No section counts, no "Trống"/helper lines; empty sections hidden.
7. Light and dark both readable (system setting); header = Tìm + lock + `+`.
8. Quick Add line = text + thread chip + `⋯`; Hộp thư has no explanatory copy.
9. `npm test`, `tsc --noEmit`, `next build` green; manual pass on phone width and desktop.

## Approaches considered
- **Rework in place (picked)**: same components, strip copy, one shared Menu. Smallest diff, keeps tests.
- New design system / component library: too big for the gain.
- Prototype first: owner chose to build straight into the app.

## Left to the builder
Exact palette values, icon glyphs (inline SVG or Unicode), spacing scale.
