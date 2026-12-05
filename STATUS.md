# STATUS (updated 2026-12-05)
Side: personal
Stage: 6 ship+docs (art-pulse + quote-vault polish live; device checks pending)

## Now
- master `1c18a04` pushed = origin. Vercel (art-pulse) and GitHub Actions (quote-vault) deployed green.
- art-pulse: mobile nav + Tìm/Lệnh split, perf pass (stable store rows, memo list, lighter stars, idle index), phone UI pass (U1–U7 + review fixes), save-on-leave for fields, undo for tag/person/log/archive, desktop ↑/↓ + heatmap keys. 528 tests, tsc, build green.
- quote-vault: accent-free search, keyboard shortcuts + sheet a11y, undo delete (per spec §6), Discord source link, sentence split, review fixes; sw `qv-5`. 36 tests + Playwright (scratch wrangler dev, 232 real quotes) green.
- Worktrees: `.worktrees/quote-vault` (holds private data, keep) + merged ones `ap-mobile-nav`, `ap-ui`, `qv-search`, `qv-keys`, `qv-actions` (cleanup pending author OK).

## Next
1. Device check on iPhone (open each app twice to pick up the new SW): art-pulse Add sheet top-anchored, selection bar, 20px gutters, undo toasts, phone Tìm Huỷ; quote-vault undo, 44px targets, sheet with keyboard.
2. Desktop check: art-pulse ↑/↓ through the list and ‹ distance, heatmap arrows; quote-vault shortcuts.
3. Remove merged worktrees + `orch/*` branches once the author says yes.
4. RUNBOOK §3 (art-pulse): retire old sources by hand (Cinematic Realm channels, Safe-text messages, notepads/Notion).
5. Optional: reset Neon `dev` from `production`.

## Open
- art-pulse PIN screen (Lock.tsx) is still a div, not a dialog (focus, edge-swipe behind it) — deferred.
- Repo `dtduong30/collect-spb` is PUBLIC. Decide: private repo, or split art-pulse out.
- Discord env vars kept in Vercel on purpose; nothing reads them.
