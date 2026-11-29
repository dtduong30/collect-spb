# STATUS (updated 2026-11-29)
Side: personal
Stage: 6 ship+docs (art-pulse on Vercel, quote-vault CI deploys; go-live checks pending)

## Now
- `master` is the one trunk of collect-spb: art-pulse (`context-art-pulse/`) and quote-vault (`quote-vault/`) are both on it.
- art-pulse: S1–S3 quiet UI, Xoá/Đổi tên, delete-with-undo merged. 216 tests, tsc, next build green.
- art-pulse prod: https://sm-art-pulse.vercel.app (redirects to /login). Vercel builds only on changes under `context-art-pulse/` (Ignored Build Step).
- Neon `production` items count is 822 (import --titles done: 193 ok / 37 failed / 12 blocked). Not yet proven to be the production branch.
- quote-vault: CI (`.github/workflows/quote-vault.yml`) tests then migrates D1 and deploys the Worker on master pushes touching `quote-vault/`. Last run green on Node 24 actions.
- thinkory homepage: "Lnt apps" group with art-pulse and Quote Vault cards (pushed to thinkory main, Homepage workflow green).

## Next
1. Open the art-pulse app on the iPhone from the Home Screen (RUNBOOK 2.7): SFW default, PIN/Face ID, 5-minute lock.
2. Check Vercel production settings: Git connected, Root Directory `context-art-pulse`, Ignored Build Step, region sin1, Preview env vars.
3. Discord bot (RUNBOOK section 3) after the app checks out.

## Open
- Repo `dtduong30/collect-spb` is PUBLIC. quote-vault code is already public on master. Decide: private repo, or split art-pulse out.
- Local `master` in `.worktrees/quote-vault` is checked out there; main checkout is on `art-pulse` (old). Hub pointer for collect-spb needs a bump after merges.
- Worktrees to clean: `ap-q1-detail`, `ap-q2-lists`, `ap-q3-add`, `ci-quote-vault` (all merged; removal not yet approved).
- Vercel production DB: confirm the count above is the production branch (compare host with `dev`).
