# art-pulse runbook

Run these steps by hand, in order. Each step says what it does, the command to run, and how to check it worked. Never paste a connection string, password or token into chat, Discord or git.

## 1. Neon database + Vercel project (setup, 2026-11-26)

Neon is a separate account on purpose: if Vercel ever objects to the content, only the app host moves and the data stays (spec §9).

### 1.1 Create the Neon project
- **Explain:** Free Postgres. Singapore is the closest region to Vietnam.
- **Do:** Sign up at neon.tech (Free plan). Create a project named `art-pulse`, Postgres 17, region **AWS Asia Pacific (Singapore)**. Keep the default database `neondb`.
- **Verify:** In the Neon **SQL Editor**, run `select version();`. It returns a PostgreSQL 17 row.

### 1.2 Copy the connection string
- **Do:** In the Neon dashboard, open **Connect**, turn **Connection pooling** on, and copy the string (`postgresql://…-pooler….neon.tech/neondb?sslmode=require`). Keep it in your clipboard or password manager only.
- **Verify:** The host contains `-pooler`.

### 1.3 Install the Vercel CLI
```zsh
source ~/.nvm/nvm.sh && npm i -g vercel
```
- **Verify:** `vercel --version` prints a version number.

### 1.4 Log in
```zsh
vercel login
```
- **Verify:** `vercel whoami` prints your Vercel username.

### 1.5 Create and link the project
- **Explain:** This creates a Vercel project named `art-pulse` and links this folder to it. Git is **not** connected yet, so pushes to this repo don't trigger Vercel builds. That gets decided at go-live.
```zsh
cd ~/lnt/collect-spb/.worktrees/art-pulse-plan/context-art-pulse   # this branch has the .gitignore rules for .env*/.vercel
vercel link
```
Answer the prompts: set up → yes; scope → your personal account; link to existing project → **no**; project name → `art-pulse`; code directory → `./`.
- **Verify:** `cat .vercel/project.json` shows a `projectId`, and `git check-ignore .vercel/project.json` prints the path (meaning git ignores it).

### 1.6 Add `DATABASE_URL` to Vercel
- **Explain:** The CLI prompts for the value, so the secret never ends up in your shell history. Mark it sensitive if asked.
```zsh
vercel env add DATABASE_URL --environment production    # type: Secret, Neon branch `production`
vercel env add DATABASE_URL --environment development   # type: Config, Neon branch `dev` (a Secret can't be pulled in 1.7)
```
Use **two Neon branches**: production gets the pooled string of the production branch, and development gets the pooled string of the `dev` branch. Local `migrate` / `import --apply` / sync then only ever write to `dev`. The production branch is touched only from Plan Task 18 (go-live). To fix a wrong type: `vercel env rm DATABASE_URL --environment <env>`, then add it again.
- **Verify:** `vercel env ls` shows Production as Secret and Development as Config.

### 1.7 Pull env vars for local development
```zsh
vercel env pull .env.local
```
- **Verify:** `git check-ignore .env.local` prints `.env.local` (ignored), and `grep -c '^DATABASE_URL=' .env.local` prints `1`. Don't `cat` the file.

### 1.8 Done
The real connection test is Plan Task 1 (`npx tsx scripts/migrate.ts` creates the tables). Then the Neon dashboard → **Tables** shows `items`, `people`, and the rest.

Later (Plan Task 18): give **Preview** the `dev` branch string when Git is connected (otherwise preview deploys have no database); the remaining env vars (`APP_PASSWORD_HASH`, `SESSION_SECRET`, `CRON_SECRET`, Discord), the function region `sin1`, the Git connection, import, and backfill.

## 2. Go-live (v2, plan 2026-12-01 Task 15)

Run everything from the `context-art-pulse/` folder of the branch that holds v2 in zsh, after `source ~/.nvm/nvm.sh && npm ci`. Do it on **`dev` first** (sections 2.1–2.4); production (2.5–2.7) only once dev looks right. Secrets go into your clipboard or a prompt, never onto the screen, a file or chat.

### 2.1 App secrets in Vercel
- **Explain:** the app needs a login password hash and two random secrets: `SESSION_SECRET` signs the cookie, and `CRON_SECRET` lets Vercel's daily cron call `/api/cron` (Vercel sends it automatically once it is set).
- **Do:** for each value: copy it to the clipboard, add it to **both** environments, paste at the prompt. Production → **Secret**, development → **Config**.
```zsh
read -rs 'PW?App password: ' && printf %s "$PW" | npx tsx scripts/hash-password.ts | pbcopy && unset PW
vercel env add APP_PASSWORD_HASH --environment production
vercel env add APP_PASSWORD_HASH --environment development

openssl rand -hex 32 | pbcopy
vercel env add SESSION_SECRET --environment production
vercel env add SESSION_SECRET --environment development

openssl rand -hex 32 | pbcopy
vercel env add CRON_SECRET --environment production
```
The password must be at least 8 characters. Use a different `SESSION_SECRET` for dev and prod if you like: run the `openssl` line again between the two adds.
- **Verify:** `vercel env ls` lists `APP_PASSWORD_HASH`, `SESSION_SECRET`, `CRON_SECRET` (and `DATABASE_URL`). Then `vercel env pull .env.local` and `grep -c '^SESSION_SECRET=' .env.local` prints `1`.

### 2.2 Schema v2 on `dev`
- **Explain:** `db/010_v2.sql` drops every v1 table (and `011_tag_group.sql` adds the tag group column) (items, people, tags, sites, collections, the Discord tables) and creates the five v2 tables. On `dev` this was run during acceptance (2026-12-01); this step is here so it can be repeated.
```zsh
npx tsx --env-file=.env.local scripts/migrate.ts            # dry-run: lists 010_v2.sql and 011_tag_group.sql, or "nothing" when already applied
npx tsx --env-file=.env.local scripts/migrate.ts --apply
```
- **Verify:** the dry-run now prints `would apply: nothing`. Neon (branch `dev`) → Tables: `items`, `watch_logs`, `people`, `tags`, `saved_filters`, `_migrations` only.

### 2.3 Import into `dev` (AC 1)
- **Explain:** needs `raw/` (notepad + Discord dumps, in git) and `raw/notion/` (the Notion export, **not** in git: copy it from `~/Downloads/Sách/…ExportBlock…` if this machine lacks it). `--check` probes every link once from this Mac (about 10 minutes for ~620 links).
```zsh
ls raw/notion/'Watch List'/*_all.csv                                # 3 files
npx tsx scripts/import.ts                                           # dry-run, writes raw/import-report.json (gitignored)
npx tsx --env-file=.env.local scripts/import.ts --apply --check
npx tsx --env-file=.env.local scripts/import.ts --apply             # second run: must add nothing
```
- **Verify:** the dry-run prints `"items": 854`. In `raw/import-report.json`, `sourceLines + notionRows` equals `items (all kinds) + merged + skippedSecret + personOnly + personLinks` (952 = 952 on the 2026-12-01 data). In the Neon SQL editor (branch `dev`): `select count(*) from items;` is the same after both `--apply` runs, and `select link_state, count(*) from items group by 1;` shows alive / dead / unknown counts.

### 2.4 Try v2 locally against `dev`
```zsh
npm run build && npm start
```
Open `http://localhost:3000` yourself.
- **Verify (AC 2–6, 9–12):** log in; the app opens locked (no private item, count, person or search hit); 🔒 → set a PIN (enter twice) → counts jump (Sẽ xem ~121 → ~690); ⌘K "bo gia" finds "Bố già"; Thêm saves one of each kind with Enter; Đã xem shows the month diary with half stars; Dọn shows a count and keys 1–4 work. Stop with `Ctrl+C`.

### 2.5 Production database: copy `dev` exactly (irreversible)
- **Explain:** production gets **exactly what `dev` holds now**, every edit made while trying v2 included (tags, tag groups, ratings, Dọn decisions, link states). No re-import. Two steps: (a) give production the v2 schema, which **drops all v1 production data** (author's call, 2026-12-01; `raw/` and the Notion export remain the backup); (b) copy the five tables from `dev` with `scripts/copy-db.ts`, which keeps ids, timestamps and the sync cursor, then checks both sides match. Run from `context-art-pulse/` in zsh. The production string is a Secret: it goes into a hidden prompt and is unset at the end.
```zsh
# 0. the two connection strings, never printed
export FROM_DATABASE_URL="$(grep '^DATABASE_URL=' .env.local | cut -d= -f2- | tr -d '"')"   # dev (Vercel Development)
read -rs 'TO?Production DATABASE_URL: ' && export TO_DATABASE_URL=$TO && unset TO

# a. schema v2 on production
DATABASE_URL=$TO_DATABASE_URL npx tsx scripts/migrate.ts            # dry-run: must list 010_v2.sql and 011_tag_group.sql
DATABASE_URL=$TO_DATABASE_URL npx tsx scripts/migrate.ts --apply    # DROPS v1 tables on production

# b. copy dev → production
npx tsx scripts/copy-db.ts            # dry-run: FROM shows the dev counts, TO shows 0 rows in every table
npx tsx scripts/copy-db.ts --apply    # copies in one transaction, then verifies

unset FROM_DATABASE_URL TO_DATABASE_URL
```
- **Verify:** the `--apply` run prints `verify: TO matches FROM in every table`, and its final listing shows the same rows and max seq per table as FROM (on 2026-12-02: items 854, tags 161, people 23, watch_logs 3). If it prints `MISMATCH`, stop and send the two listings (counts only, no strings). Re-running `--apply` on a filled production is refused; `--apply --replace` empties production's five tables and copies again.
- **Note:** do not edit on localhost (`dev`) between the dry-run and `--apply`, so what you checked is what gets copied.

### 2.6 Discord settings in Vercel: kept
- **Decision (2026-12-02):** v2 has no Discord code, but `DISCORD_BOT_TOKEN` and `DISCORD_CHANNELS` stay in Vercel for later use. Nothing reads them. To remove them later: `vercel link --project art-pulse` from the repo root, then `vercel env rm <NAME> production`.

### 2.7 Deploy: every merge into `master` builds on Vercel
- **Explain:** Vercel's Git integration builds on every push. `master` is the one trunk for this repo: a push to `master` deploys production, a push to any other branch gives a preview URL. `vercel.json` sets the build command to `npm test && npm run build`, so a failing test stops the deploy. The Worker and `distool` live in the same repo; with Root Directory `context-art-pulse` and the Ignored Build Step on, their commits never start a Vercel build (the Worker still deploys with `wrangler`).
- **Do (dashboard, once)**, Vercel → project `art-pulse` → Settings:
  1. **Build and Deployment → Framework Preset = Next.js**; **Root Directory = `context-art-pulse`**. Leave Build Command empty (vercel.json sets it).
  2. **Functions → Function Region = Singapore (sin1)**, next to the Neon database. Done 2026-12-02; it applies from the next deployment.
  3. **Git → Connect Git Repository → GitHub → `dtduong30/collect-spb`** (install the Vercel GitHub app on that repo when asked).
  4. **Git → Ignored Build Step → Behavior = Only build if there are changes** (checked against the root directory, so Worker/distool commits are skipped). If the dashboard names differ, the same effect is "skip deployments when nothing changed under `context-art-pulse`".
  5. **Environments → Production → Branch Tracking = `master`**.
  6. **Environment Variables → Preview**: add `DATABASE_URL` (pooled string of Neon branch `dev`), `APP_PASSWORD_HASH`, `SESSION_SECRET`, so preview URLs work. Preview never gets the production database.
- **Verify (dashboard):** Settings → Git shows the repo connected and Production Branch `master`.
- **First deploy:** the orchestrator fast-forwards `master` to the art-pulse branch and pushes, once you say so. Then Vercel → **Deployments** shows a Production build from `master`; its log shows the test run passing and a `sw-manifest:` line.
- **Verify** (replace `<host>` with the production domain):
```zsh
curl -sI https://<host>/ | head -3                # 307 redirect to /login
curl -sI https://<host>/sw-manifest.js | head -1  # 200, not a redirect (offline install needs it)
curl -s https://<host>/robots.txt                 # Disallow: /
```
Then log in on the phone and on the Mac. Vercel → **Settings → Cron Jobs** lists `/api/cron` daily at 03:00 UTC.
- **From then on:** work on a branch, merge into `master`, push: production deploys by itself. A red build keeps the previous deployment live. `vercel deploy --prod` stays as a manual fallback; run it from the repo root, since Root Directory is now set in the project.

### 2.8 Install on iPhone (AC 2, 3, 10, 12)
- **Do:** on each device that had v1 installed, open the app once: it wipes the v1 data it kept on the device (the PIN stays) and pulls v2. New device: Safari → `https://<host>` → log in → Share → **Add to Home Screen**.
- **Verify:**
  - Opens locked: no private item anywhere, the 🔒 icon is the only hint (AC 2, 3).
  - Airplane mode: mark 2 items Đã xem, add 1 → instant; back online they reach the Mac after its next sync (AC 10).
  - Home tiles at phone width, nothing scrolls sideways, buttons are easy to hit (AC 12).
  - Close the app, airplane mode on, open again: it still opens with your data and the Sakuga buttons still animate (offline cache).

## 3. Retire the old sources (only after section 2 checks out)
- Archive the Discord channels of the Cinematic Realm category (or the whole category) by hand.
- Delete the Safe-text messages (notepad links and password-like lines) by hand; they were not imported (`skippedSecret` in the import report lists them).
- Stop writing to the online notepads and the Notion Watch List; optionally archive the Notion page.
- Optional: reset the Neon `dev` branch from `production` when you no longer need the test data.

## 4. Migration 012: hand edits in Neon reach every device (2026-12-02)
- **Explain:** devices only pull rows whose `seq` moved, and never hear about a row that is gone. `db/012_manual_edits.sql` adds two triggers on the five tables:
  - An `update` that does not set `seq` (a hand edit in the Neon console) gets a new `seq` and `updated_at = now()`.
  - A `delete` becomes a soft delete (`deleted_at`), so devices hide the row instead of keeping a copy that a later edit would push back in.
  - App and server writes always set `seq`, so they are unchanged.
  - For a real purge in SQL: `alter table items disable trigger ap_soft_delete;` … `enable trigger ap_soft_delete;`.
  - Run it once on `dev` and once on `production`, from `context-art-pulse/` in zsh. The connection string goes into a hidden prompt.
```zsh
source ~/.nvm/nvm.sh
read -rs 'U?DATABASE_URL: ' && export DATABASE_URL=$U && unset U
npx tsx scripts/migrate.ts            # dry-run: must list only 012_manual_edits.sql
npx tsx scripts/migrate.ts --apply
unset DATABASE_URL
```
- **Verify** (Neon console → SQL editor, on the same branch):
```sql
select tgrelid::regclass as t, tgname from pg_trigger where tgname like 'ap\_%' order by 1, 2;
```
  It lists 10 rows: `ap_soft_delete` and `ap_touch` on items, people, saved_filters, tags, watch_logs.
- **Then:** after a hand edit, open the app (or ⌘K → Tải lại từ server) and the change shows.


## 5. Migration 013: Playlist format (2026-12-03)
- **Explain:** adds `playlist` to the allowed `items.format` values (YouTube/Spotify playlists).
  - **Run it on production before deploying** the code that uses it. Otherwise the server rejects playlist rows.
  - Same commands as §4, from `context-art-pulse/`. The dry-run must list only `013_playlist.sql`.
```zsh
source ~/.nvm/nvm.sh
read -rs 'U?DATABASE_URL: ' && export DATABASE_URL=$U && unset U
npx tsx scripts/migrate.ts            # dry-run: 013_playlist.sql
npx tsx scripts/migrate.ts --apply
unset DATABASE_URL
```
- **Verify** (Neon SQL editor): `select pg_get_constraintdef(oid) from pg_constraint where conname = 'items_format_check';` shows `'playlist'` in the list.
