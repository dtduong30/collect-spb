# STATUS (updated 2026-12-02)
Side: personal
Stage: 6 ship+docs (art-pulse v2 live on production; device checks pending)

## Now
- art-pulse v2 is live at https://sm-art-pulse.vercel.app (master `113af8c`, Vercel build Ready, functions in sin1). 324 tests, tsc, next build green.
- v2 = one home for films/sites/people/notes (Notion Watch List + notepads + Discord imported once, no write-back). Spec `docs/superpowers/specs/2026-12-01-art-pulse-v2-design.md`, runbook `context-art-pulse/RUNBOOK.md` §2.
- Neon production = exact copy of `dev` (scripts/copy-db.ts, verified: items 854, tags 161, people 23, watch_logs 3). v1 production data dropped by design.
- Git: main checkout on `master` (= origin). Only other worktree: `.worktrees/quote-vault` on branch `quote-vault`. lnt hub pointer bumped and pushed.
- quote-vault: unchanged; CI deploys on master pushes touching `quote-vault/`.

## Next
1. RUNBOOK §2.8: open the app on iPhone and Mac (wipes v1 device data, keeps PIN); check lock, offline add/mark, no sideways scroll at phone width.
2. RUNBOOK §3: retire old sources by hand (archive Cinematic Realm channels, delete Safe-text messages, stop writing to notepads/Notion).
3. Optional: reset Neon `dev` from `production` once the test data is no longer needed.

## Open
- Repo `dtduong30/collect-spb` is PUBLIC. Decide: private repo, or split art-pulse out.
- Discord env vars (`DISCORD_BOT_TOKEN`, `DISCORD_CHANNELS`) kept in Vercel on purpose for later; nothing reads them.
