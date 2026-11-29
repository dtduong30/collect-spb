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

## 2. Go-live (Plan Task 18)

Run everything from `~/lnt/collect-spb/.worktrees/art-pulse-plan/context-art-pulse` in zsh, after `source ~/.nvm/nvm.sh && npm ci`. Do it on **`dev` first** (sections 2.1–2.4); production (2.5–2.7) only once dev looks right. Secrets go into your clipboard or a prompt, never onto the screen, a file or chat.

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

### 2.2 Create the tables on `dev`
```zsh
npx tsx --env-file=.env.local scripts/migrate.ts          # dry-run: lists 001_init.sql, 002_site_posts_channel.sql
npx tsx --env-file=.env.local scripts/migrate.ts --apply
```
- **Verify:** running the dry-run again prints `would apply: nothing`. In Neon (branch `dev`) → **Tables**: `items`, `people`, `tags`, `sites`, `collections`, `discord_posts`, `person_threads`, `site_posts`, `discord_queue`, `_migrations`.

### 2.3 Import into `dev` (AC 1)
```zsh
npx tsx scripts/import.ts                                         # dry-run, writes raw/import-report.json
npx tsx --env-file=.env.local scripts/import.ts --apply
npx tsx --env-file=.env.local scripts/import.ts --apply           # second run: must add nothing
npx tsx --env-file=.env.local scripts/import.ts --apply --titles  # server title fetch for links without a description
```
- **Verify:** the dry-run prints about 819 items and 445 inbox. In the Neon SQL editor (branch `dev`): `select count(*) from items;` gives the same number after both `--apply` runs. After `--titles`: `select title_fetch, count(*) from items where title_fetch is not null group by 1;` shows `ok` / `failed` / `blocked` counts (AC 9).

### 2.4 Try the app locally against `dev`
```zsh
npm run dev
```
Open `http://localhost:3000` yourself.
- **Verify:** you land on `/login`, the password from 2.1 works, the app opens in **SFW** with the Xem home, and Hộp thư shows reason groups with counts. Set a PIN with the SFW pill and check 18+ content appears (AC 2, 3, 8). Stop with `Ctrl+C`.

### 2.5 Production database
- **Explain:** the production connection string is a Secret, so it can't be pulled. Type it into a hidden prompt so it never lands in a file or your history.
```zsh
read -rs 'DB?Production DATABASE_URL: ' && export DATABASE_URL=$DB && unset DB
npx tsx scripts/migrate.ts && npx tsx scripts/migrate.ts --apply
npx tsx scripts/import.ts --apply && npx tsx scripts/import.ts --apply --titles
unset DATABASE_URL
```
- **Verify:** in Neon (branch `production`), `select count(*) from items;` matches the dev count from 2.3.

### 2.6 Deploy: every merge into `master` builds on Vercel
- **Explain:** Vercel's Git integration builds on every push. `master` is the one trunk for this repo: a push to `master` deploys production, a push to any other branch gives a preview URL. `vercel.json` sets the build command to `npm test && npm run build`, so a failing test stops the deploy. The Worker and `distool` live in the same repo; with Root Directory `context-art-pulse` and the Ignored Build Step on, their commits never start a Vercel build (the Worker still deploys with `wrangler`).
- **Do (dashboard, once)**, Vercel → project `art-pulse` → Settings:
  1. **Build and Deployment → Framework Preset = Next.js**; **Root Directory = `context-art-pulse`**. Leave Build Command empty (vercel.json sets it).
  2. **Functions → Function Region = Singapore (sin1)**, next to the Neon database.
  3. **Git → Connect Git Repository → GitHub → `dtduong30/collect-spb`** (install the Vercel GitHub app on that repo when asked).
  4. **Git → Ignored Build Step → Behavior = Only build if there are changes** (checked against the root directory, so Worker/distool commits are skipped). If the dashboard names differ, the same effect is "skip deployments when nothing changed under `context-art-pulse`".
  5. **Environments → Production → Branch Tracking = `master`**.
  6. **Environment Variables → Preview**: add `DATABASE_URL` (pooled string of Neon branch `dev`), `APP_PASSWORD_HASH`, `SESSION_SECRET`, so preview URLs work. Preview never gets the production database.
- **Verify (dashboard):** Settings → Git shows the repo connected and Production Branch `master`.
- **First deploy:** the orchestrator fast-forwards `master` to the art-pulse branch and pushes, once you say so. Then Vercel → **Deployments** shows a Production build from `master`; its log contains `216 passed` and `sw-manifest:`.
- **Verify** (replace `<host>` with the production domain):
```zsh
curl -sI https://<host>/ | head -3                # 307 redirect to /login
curl -sI https://<host>/sw-manifest.js | head -1  # 200, not a redirect (offline install needs it)
curl -s https://<host>/robots.txt                 # Disallow: /
```
Then log in on the phone and on the Mac. Vercel → **Settings → Cron Jobs** lists `/api/cron` daily at 03:00 UTC.
- **From then on:** work on a branch, merge into `master`, push: production deploys by itself. A red build keeps the previous deployment live. `vercel deploy --prod` stays as a manual fallback; run it from the repo root, since Root Directory is now set in the project.

### 2.7 Install on iPhone (AC 2, 3, 4, 7, 12)
- **Do:** Safari → open `https://<host>` → log in → Share → **Add to Home Screen**. Open it from the Home Screen icon.
- **Verify:**
  - It opens in SFW, nothing NSFW on any tab (AC 2). PIN or Face ID unlocks 18+; 5 minutes idle locks it again (AC 3).
  - Airplane mode: add 3 items, change a status, archive 1 → the sync dot shows 5 pending; back online it drops to 0 within about 10 s, and the Mac sees the changes after its next sync (AC 4).
  - Search `malcova`, `vu to`, `fc2 3692007` find their items instantly (AC 7).
  - The bottom tab bar stays fixed and nothing scrolls sideways (AC 12).
  - Close the app, turn on airplane mode, open it again: it still opens with your data.

## 3. Discord bot (after section 2 works)

### 3.1 Create the bot
- **Do:** discord.com/developers/applications → **New Application** `art-pulse` → **Bot** → **Reset Token** → copy it straight into Vercel (it is shown once):
```zsh
vercel env add DISCORD_BOT_TOKEN --environment production   # Secret
```
- **Invite:** in the app's **General Information**, copy the **Application ID**, then open this URL in your browser with `<APP_ID>` replaced and pick the server:
  `https://discord.com/oauth2/authorize?client_id=<APP_ID>&scope=bot&permissions=326417517568`
  (= View Channel, Send Messages, Create Public Threads, Send Messages in Threads, Manage Threads.)
- **Verify:** the bot shows in the server's member list (offline is normal: it only uses REST).

### 3.2 Channel ids
- **Do:** Discord → User Settings → Advanced → **Developer Mode** on. Right-click each forum → **Copy Channel ID**, and build one line of JSON:
  `{"⭐phim-việt-đỉnk-kout":"…","🍿blockbuster-boulevard":"…","pỏn-corn":"…","🔍sites":"…","🔞sites-nsfw":"…"}`
```zsh
vercel env add DISCORD_CHANNELS --environment production   # Config; paste the JSON
vercel deploy --prod
```
- **Verify:** `vercel env ls` lists both Discord vars. Channel ids are not secret, but keep the token only in Vercel.

### 3.3 Backfill the two site forums (AC 10)
```zsh
read -rs 'DB?Production DATABASE_URL: ' && export DATABASE_URL=$DB && unset DB
read -rs 'TK?Discord bot token: ' && export DISCORD_BOT_TOKEN=$TK && unset TK
export DISCORD_CHANNELS='<the JSON from 3.2>'
npx tsx scripts/discord-backfill.ts            # dry-run: lists the planned site posts, no secret items
npx tsx scripts/discord-backfill.ts --apply    # ~1 request/second; safe to stop and re-run
npx tsx scripts/discord-backfill.ts --apply    # second run: creates nothing new
unset DATABASE_URL DISCORD_BOT_TOKEN DISCORD_CHANNELS
```
- **Verify:** `🔍sites` and `🔞sites-nsfw` have one post per site, with the links as messages. The planned count may differ from ~150 (only items the queue would route to a site post are included). Then in the app: create an SFW film with "post to Discord" on → a post appears in the right film forum with its status tag; change its status → the same post updates (AC 11).

## 4. Clean-up on Discord (only after everything above checks out)
- Archive `sites-catalog` and `shadow-archive`.
- Delete the Safe-text messages (notepad links and password-like lines) by hand.
- Optional: turn the Neon `dev` branch off or reset it from `production` when you no longer need it.
