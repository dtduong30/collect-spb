# STATUS (updated 2026-12-11)
Side: personal
Stage: 6 ship+docs (art-pulse phone nav + swipe live; device check pending)

## Now
- master `a5f3c09` pushed = origin; Vercel deployed green; hub `bba3f96` pushed.
- art-pulse shipped this session: phone bottom tab bar (header Tìm/＋ removed on phone), history `h` keeps ‹ → Home after tab jumps; tombstone GC in daily cron (60 days) + purge blanks log rating/note; Mở link as primary button, Link label above field on phone, person chips like tag chips, Note placeholder, palette status badges, list rows show person · site, search box accent on focus only, tap active tab → top; swipe rows (left: Đã xem/Xoá). 543 tests, tsc green.
- Worktrees: only `.worktrees/quote-vault` (private data, keep). Prototype archived in `prototypes/_archive/ap-swipe`.

## Next
1. iPhone check on prod (open app twice for the new SW): tab bar, swipe feel in real Safari (vertical scroll vs swipe), undo toasts, Mở link on item `i_h8p8qbx0q1sb3ms50kvxz133dz` (does its Link start with `https://`?).
2. After 03:00 UTC: check `/api/cron` result in Vercel logs (`purged` count) once.
3. Desktop check: ↑/↓ list, heatmap keys; quote-vault shortcuts.
4. RUNBOOK §3 (art-pulse): retire old sources by hand.
5. Optional: iPad portrait gets the phone layout with a full-width tab bar; cap it (~1 CSS line) if used.

## Open
- art-pulse PIN screen (Lock.tsx) is still a div, not a dialog — deferred.
- Repo `dtduong30/collect-spb` is PUBLIC. Decide: private repo, or split art-pulse out.
- Discord env vars kept in Vercel on purpose; nothing reads them.
