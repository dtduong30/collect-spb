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
