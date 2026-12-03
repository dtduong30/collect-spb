# art-pulse discovery: heatmap, related, memory lane, weighted 🎲 (short design)

Date: 2026-12-03 · Approved by the author in chat ("duyệt").

## Why
The author compared art-pulse with Random Discovery, Similar Content, Memory Lane, Douban-style yearly archive cards with an activity heatmap, and a personal media graph. art-pulse had only a plain 🎲 and year chips. Goal: rediscover what is already saved, with local data only.

## Decisions
- **Stats**: year cards (scroll-snap row, "Tất cả" first) replace year chips. A 53-week heatmap below (Mon-first). Orange shades = watches (1/2/3+), muted gray-blue = only items added that day (prod has 3 watch logs, so watches alone would be empty). Tap a day → that day's items.
- **Liên quan** (Detail): same kind, score = 3 × shared people + 1 × shared tags + 1 same host; top 8 with a short "why". Hopping item to item is the light media graph. Respects the 🔒 gate.
- **Memory Lane** (Home): "Ngày này năm trước" (watches and adds on today's day-month in earlier years, max 10) and "Nằm trong Sẽ xem hơn 1 năm" (3 items, daily deterministic shuffle). Hidden when empty.
- **🎲**: weight = min(3, 1 + months in list / 12). Lists keep picking from the filtered rows; Home gets "🎲 Tối nay xem gì" over Sẽ xem.

## Non-goals
Blur mode for 🔒 items (leaks counts and positions; author agreed to skip). Posters, external metadata, a drawn node-link graph. No migration, no API.

## Same batch, decided later in chat
- **Purge + forgot PIN**: "Xoá vĩnh viễn" in the item ⋯ menu; "Xoá hẳn" on every row of Đã xoá and Lưu trữ, "Xoá hết" on Đã xoá, all behind `confirm()`. "Quên PIN" re-checks the app password via `POST /api/repin` (session-gated, 5 tries/min), then sets a new per-device PIN.
- **Stats layout** (author picked "gọn, dày thông tin", both devices, subtle motion): low year cards, one summary line instead of tiles, full-width heatmap with month labels and a legend, month and star distributions as small column charts, empty sections hidden.
- **Home**: 🎲 became its own full-width card; Thống kê / Đã xoá / Tải lại sit in an even 3-column row.
- **UI/UX audit fixes**: word labels instead of symbol-only `aria-label`s (lock buttons say "Khoá"/"Mở khoá" — copy rule forbids naming private content), 44px round buttons, Memory Lane rows aligned with recent rows, 15px ⋯ menu items, editable title shows a pointer, Review gets a heading and key hints.
