# STATUS (updated 2026-12-07)
Side: personal
Stage: 6 ship+docs (art-pulse list/search/filter batch live; device checks pending)

## Now
- master `634f29d` pushed = origin; Vercel deployed green. Hub at f5d5e0f.
- art-pulse this session: filter box on site page, palette fuzzy search by site, "+ Tạo site" chip in Add, phone palette search bar fix, search boxes on Sites/Diễn viên, list search matches site name, new Thư mục tab (folder links by service), shared ≡ filter (ListFilter.tsx) on List/Đã xem/Sites/Thư mục. 542 tests, tsc green.
- Worktrees: only `.worktrees/quote-vault` (private data, keep).

## Next
1. Mở link not clickable on desktop for item `i_h8p8qbx0q1sb3ms50kvxz133dz`: ask author if its Link starts with `https://`. Playwright shows https links open fine. If scheme missing: `normLink` in Detail `saveUrl` + href.
2. iPhone check (reopen app twice for new SW): ≡ filter panel scroll, long-press tag regroup, add-site chip, palette search bar; plus older items (Add sheet, selection bar, undo toasts).
3. Desktop check: ↑/↓ through list, heatmap arrows; quote-vault shortcuts.
4. RUNBOOK §3 (art-pulse): retire old sources by hand.
5. Optional: purge soft-deleted rows on prod (recipe in FACTS); reset Neon `dev` from `production`.

## Open
- art-pulse PIN screen (Lock.tsx) is still a div, not a dialog — deferred.
- Repo `dtduong30/collect-spb` is PUBLIC. Decide: private repo, or split art-pulse out.
- Discord env vars kept in Vercel on purpose; nothing reads them.
