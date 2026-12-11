# STATUS (updated 2026-12-11, late)
Side: personal
Stage: 6 ship+docs (amber icon/splash/accent on branch, unmerged; device chec## Now
- master: `a5f3c09` pushed + local `82dc7ec` and this closeout (unpushed); hub `baf588e` + bump unpushed.
- Branch `orch/ap-icon` (worktree `.worktrees/ap-icon`) `39588fd`, NOT merged: "Chữ A" pulse icon on amber #ffa424, maskable + favicon (svg/png32), 11 iOS splash images + manifest background_color amber, OG 1200×630, app accent → #ffa424. 543 tests, build green, screenshots checked.
- Earlier this session (live): phone tab bar, swipe rows, tombstone GC, detail/list polish.
- Prototype `prototypes/ap-icon` (VERDICT.md written); archive it after merge.

## Next
1. Merge `orch/ap-icon` → master, push collect-spb, then hub with `git push --recurse-submodules=check`; remove worktree ap-icon (unlink node_modules first), archive prototype.
2. iPhone check on prod: delete + re-add to home screen (icon is captured at install), see amber splash; tab bar, swipe feel, undo toasts, Mở link on item `i_h8p8qbx0q1sb3ms50kvxz133dz`. Paste link in a chat app → OG preview shows.
3. After 03:00 UTC: check `/api/cron` result in Vercel logs (`purged` count) once.
4. Desktop check: ↑/↓ list, heatmap keys; quote-vault shortcuts.
5. RUNBOOK §3 (art-pulse): retire old sources by hand.
6. Optional: iPad portrait tab-bar cap (~1 CSS line).

) if used.

## Open
- art-pulse PIN screen (Lock.tsx) is still a div, not a dialog — deferred.
- Repo `dtduong30/collect-spb` is PUBLIC. Decide: private repo, or split art-pulse out.
- Discord env vars kept in Vercel on purpose; nothing reads them.
