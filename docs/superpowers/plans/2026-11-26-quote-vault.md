# quote-vault Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A password-protected PWA on one Cloudflare Worker that stores quotes (D1), syncs new ones from a Discord forum every 15 min, and lets the author search, copy, add, edit, split and delete them.

**Architecture:** `quote-vault/` is a separate Worker (own `wrangler.toml`, D1, cron) beside the untouched `collect-spb` Worker. Static assets (`public/`) serve a plain HTML/JS client; `/api/*` hits the Worker, which talks to D1 and the Discord REST API with a bot token. Pure logic (hashtag parsing, auth, sync) lives in small modules tested with `node:test` against a D1 fake built on `node:sqlite`.

**Tech Stack:** Cloudflare Workers + static assets + D1 + cron, plain ES modules, no npm deps (wrangler via `npx`), Node 22 `node:test` + `node:sqlite` for tests.

**Spec:** `docs/superpowers/specs/2026-11-26-quote-vault-design.md` (UI section = approved prototype; visual reference `prototypes/quote-vault/template.html`, git-excluded, local only).

## Global Constraints

- Everything new lives under `quote-vault/`. Never modify root `src/`, root `wrangler.toml`, or `distool/`.
- Repo is **public**: nothing from `quote-vault/data/` and no secret ever committed. Secrets: `QV_PASSWORD`, `QV_SECRET`, `DISCORD_BOT_TOKEN` (via `wrangler secret put`). Vars: `GUILD_ID = "1547165758549925908"`, `FORUM_ID = "1562759428615442453"`.
- Worker name `quote-vault`, D1 database name `quote-vault`, binding `DB`, cron `*/15 * * * *`.
- Free plan per invocation: **≤ 40 Discord calls** (cap under the 50-subrequest limit) and **≤ 20 D1 calls** (D1 free limit 50 queries/invocation) — use `db.batch` for multi-row writes.
- Bot auth header: `Authorization: Bot <DISCORD_BOT_TOKEN>`; API base `https://discord.com/api/v10`.
- Hashtags: only the trailing run of `#tag` tokens; tags lowercased, without `#`; copied/stored text excludes them.
- App-created quote ids: `"a" + crypto.randomUUID()` (never collide with Discord numeric ids).
- UI copy is Vietnamese, as in the prototype.
- Tests: `node --test quote-vault/test/` from the worktree root must pass before every commit.

## Review Focus

1. A message that is only hashtags or only an image → no quote, but the thread cursor still moves past it (sync test `skips empty messages but advances cursor`).
2. Discord 429 or call budget hit mid-thread → cursor stops at the last stored message; next run continues with no duplicates and no gaps (sync test `resumes after budget stop`).
3. Vietnamese tags: `#Tết`, `#tự-trào`, tags on their own last line, `#` mid-sentence (parse tests).
4. Tampered or expired cookie → 401 JSON, never a 500 (auth + api tests).
5. Split with fewer than 2 non-empty pieces → 400 and the original quote untouched (api test).

---

### Task 1: Scaffold, schema, D1 test fake

**Files:**
- Create: `quote-vault/wrangler.toml`, `quote-vault/migrations/0001_init.sql`, `quote-vault/test/d1.mjs`, `quote-vault/test/schema.test.mjs`

**Interfaces:**
- Produces: tables below; `makeDB(): D1Like` in `test/d1.mjs` — `prepare(sql).bind(...args)` with `.all() → {results}`, `.first() → row|null`, `.run() → {meta:{changes}}`, and `batch(stmts) → results[]` (in one transaction); migration applied on creation.

Schema (exact):
```sql
CREATE TABLE collections (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE threads (thread_id TEXT PRIMARY KEY, name TEXT NOT NULL,
  collection_id INTEGER NOT NULL REFERENCES collections(id), cursor TEXT NOT NULL DEFAULT '0');
CREATE TABLE quotes (id TEXT PRIMARY KEY, collection_id INTEGER NOT NULL REFERENCES collections(id),
  text TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', author TEXT, source_at TEXT NOT NULL,
  channel_id TEXT, reacted INTEGER NOT NULL DEFAULT 1, updated_at TEXT);
CREATE INDEX quotes_pending ON quotes(reacted) WHERE reacted = 0;
INSERT INTO collections (name) VALUES ('Inbox');
```
(`channel_id` = Discord thread of a synced message; `reacted = 0` means ✅ still owed.)

`wrangler.toml`: `name`, `main = "src/worker.js"`, `compatibility_date = "2026-11-01"`, `[assets] directory = "public"`, `[[d1_databases]] binding="DB" database_name="quote-vault" database_id="TBD-after-create" migrations_dir="migrations"`, `[triggers] crons = ["*/15 * * * *"]`, `[vars]` GUILD_ID/FORUM_ID.

- [ ] **Step 1:** Write `test/schema.test.mjs`: `makeDB()` → `SELECT name FROM collections` returns `[{name:'Inbox'}]`; inserting two collections with the same name throws.
- [ ] **Step 2:** Run `node --test quote-vault/test/` → FAIL (no `d1.mjs`).
- [ ] **Step 3:** Write migration, `wrangler.toml`, and `test/d1.mjs` (wrap `DatabaseSync(':memory:')`, `exec` the migration file).
- [ ] **Step 4:** Run tests → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): worker scaffold and D1 schema`.

### Task 2: Hashtag parsing

**Files:** Create `quote-vault/src/parse.js`, `quote-vault/test/parse.test.mjs`

**Interfaces:** Produces `parseMessage(content: string) → { text: string, tags: string[] }` (text trimmed; tags unique, lowercased, order kept).

Algorithm: repeatedly strip a trailing token matching `/(?:^|\s)#([\p{L}\p{N}_-]+)\s*$/u` from the trimmed content, collecting tags; stop at the first non-tag token.

- [ ] **Step 1:** Tests:
  - `'Xuân này anh vẫn một mình #tết #tự-trào'` → `{text:'Xuân này anh vẫn một mình', tags:['tết','tự-trào']}`
  - `'hôm nay #tết vui quá'` → text unchanged, `tags: []`
  - `'Dòng 1\nDòng 2\n#Tết #TẾT'` → `{text:'Dòng 1\nDòng 2', tags:['tết']}`
  - `'#chỉ #tag'` → `{text:'', tags:['chỉ','tag']}`
  - `''` → `{text:'', tags:[]}`
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): parse trailing hashtags`.

### Task 3: Data access

**Files:** Create `quote-vault/src/db.js`, `quote-vault/test/db.test.mjs`

**Interfaces (all take `db` = D1 binding; tags stored as JSON text, returned as arrays):**
- `listAll(db) → { collections: {id,name}[], quotes: {id,collection_id,text,tags,author,source_at}[] }` — quotes ordered `source_at DESC, id DESC`; collections by `name`.
- `ensureCollection(db, name: string) → number` (trimmed name; existing id if present).
- `createQuote(db, {text, collection_id, tags}) → quote` (app id, `source_at`=now ISO, `author`=null, `reacted`=1).
- `updateQuote(db, id, {text?, collection_id?, tags?}) → quote | null` (sets `updated_at`).
- `deleteQuote(db, id) → boolean`.
- `splitQuote(db, id, pieces: string[]) → quote[] | null` — one `batch`: delete original, insert pieces with app ids, same collection/tags/author/source_at; returns new quotes in piece order.
- Statement builders for sync batching: `insertQuoteStmt(db, q)` (`INSERT OR IGNORE`, `reacted=0`), `upsertThreadStmt(db, {thread_id,name,collection_id,cursor})`, `markReactedStmt(db, id)`.
- `getThreads(db) → Map<thread_id, {collection_id, cursor}>`, `pendingReactions(db, limit) → {id, channel_id}[]` (oldest first).

- [ ] **Step 1:** Tests on `makeDB()`: create→list shows it with `tags` as array; update changes text/tags and returns the row; `updateQuote` on unknown id → `null`; delete → `true` then `false`; `splitQuote(id, ['a','b'])` → 2 quotes, original gone, same collection; `ensureCollection` twice with `'Ngẫm'` and `' Ngẫm '` → same id; `insertQuoteStmt` twice with same id → one row; `pendingReactions` returns only `reacted=0`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): D1 data access`.

### Task 4: Password auth

**Files:** Create `quote-vault/src/auth.js`, `quote-vault/test/auth.test.mjs`

**Interfaces:**
- `makeCookie(secret: string, now = Date.now()) → Promise<string>` — value `qv=<exp>.<sig>; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`, `exp` = now + 365 days (ms), `sig` = base64url HMAC-SHA256(secret, String(exp)) via `crypto.subtle`.
- `isAuthed(request: Request, secret: string, now = Date.now()) → Promise<boolean>` — parses `qv` from `Cookie`, verifies sig with `crypto.subtle.verify`, checks `exp > now`; any malformed input → `false`.
- `checkPassword(given: string, expected: string) → Promise<boolean>` — compare SHA-256 digests of both (length-independent).

- [ ] **Step 1:** Tests: cookie from `makeCookie` → `isAuthed` true; signature with one char changed → false; `exp` in the past → false; no cookie / `qv=garbage` / `qv=1.2.3` → false; `checkPassword('a','a')` true, `('a','b')` false.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): password cookie auth`.

### Task 5: Discord client and incremental sync

**Files:** Create `quote-vault/src/discord.js`, `quote-vault/src/sync.js`, `quote-vault/test/sync.test.mjs`

**Interfaces:**
- Consumes: `parseMessage` (Task 2); `getThreads`, `ensureCollection`, `insertQuoteStmt`, `upsertThreadStmt`, `pendingReactions`, `markReactedStmt` (Task 3).
- Produces:
  - `class Stop extends Error` — thrown when the call budget is spent or Discord answers 429.
  - `makeDiscord(token, { fetch = globalThis.fetch, limit = 40 } = {})` → `{ activeThreads(guildId) → thread[], messagesAfter(channelId, afterId) → message[] (≤100, sorted ascending by BigInt id), react(channelId, messageId) → 'ok'|'gone' }`. Each HTTP call counts toward `limit`; 404 on react → `'gone'`; other non-2xx → throw `Error`. React path: `PUT /channels/{c}/messages/{m}/reactions/%E2%9C%85/@me`.
  - `runSync(env, discord, db) → { added: number, reacted: number, more: boolean }`.

`runSync` algorithm:
1. `threads = activeThreads(env.GUILD_ID)` filtered by `parent_id === env.FORUM_ID` (posting in an archived thread un-archives it, so active threads cover all new posts).
2. `known = getThreads(db)`. For each thread, skip if known and `BigInt(t.last_message_id ?? 0) <= BigInt(cursor)`. New thread → `collection_id = ensureCollection(db, t.name)`, cursor `'0'`.
3. Page `messagesAfter(t.id, cursor)` until a page has < 100 messages. For each message (types 0 and 19 only): `parseMessage(content)`; non-empty text → `insertQuoteStmt` with `channel_id = t.id`, `author = global_name || username`, `source_at = timestamp`. Cursor = last message id seen (stored or skipped). After each page, `db.batch([...inserts, upsertThreadStmt(...)])` so a later `Stop` never loses a stored page or re-fetches it.
4. With the calls left: `pendingReactions(db, remaining)` → `react` each → `markReactedStmt` (both `'ok'` and `'gone'`), batched once at the end.
5. `Stop` anywhere → finish the pending batch, return `more: true`. Other errors propagate.

- [ ] **Step 1:** Tests with a fake `fetch` (routes by URL, records calls) and `makeDB()`:
  - `imports a new thread into a new collection` — thread "Caption biển" with 2 messages → 2 quotes in collection "Caption biển", cursor = last id, both get ✅ (`reacted` 1), result `{added:2, reacted:2, more:false}`.
  - `reuses collection with the same name` — thread named `Ngẫm` when collection `Ngẫm` exists → no new collection.
  - `skips threads with nothing new` — known thread whose `last_message_id` equals cursor → zero `messages` calls.
  - `routes merged/dropped thread by stored map` — `threads` row maps thread X to collection "Inbox" → new message lands in Inbox.
  - `skips empty messages but advances cursor` — messages `'#a #b'` and type 7 → no quotes, cursor = last id.
  - `strips trailing tags` — `'Câu hay #tết'` → text `'Câu hay'`, tags `['tết']`.
  - `resumes after budget stop` — `limit: 3`, thread with 250 messages (3 pages): first run stores pages before the stop, `more:true`; second run with fresh budget stores the rest; total 250 distinct quotes, no duplicates.
  - `429 stops the run` — fake returns 429 on messages → `more:true`, no throw.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): incremental Discord sync`.

### Task 6: Worker router (API + cron)

**Files:** Create `quote-vault/src/worker.js`, `quote-vault/test/api.test.mjs`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `export default { fetch(request, env, ctx), scheduled(event, env, ctx) }`. `scheduled` → `ctx.waitUntil(runSync(env, makeDiscord(env.DISCORD_BOT_TOKEN), env.DB))`.

API (JSON in/out; every route except login requires `isAuthed`, else `401 {error:'auth'}`):

| Method & path | Body | Success |
|---|---|---|
| `POST /api/login` | `{password}` | `204` + `Set-Cookie` from `makeCookie`; wrong → wait 1000 ms, `401 {error:'auth'}` |
| `GET /api/quotes` | — | `200` `listAll` |
| `POST /api/quotes` | `{text, collection_id?, collection_name?, tags?}` | `201` quote (`collection_name` → `ensureCollection`; neither → Inbox) |
| `PATCH /api/quotes/:id` | any of `{text, collection_id, collection_name, tags}` | `200` quote; unknown → `404 {error:'not_found'}` |
| `DELETE /api/quotes/:id` | — | `204`; unknown → `404` |
| `POST /api/quotes/:id/split` | `{pieces: string[]}` | `200 {quotes}`; < 2 non-empty trimmed pieces → `400 {error:'pieces'}` |
| `POST /api/sync` | — | `200` `runSync` result |

Validation: `text` trimmed non-empty (else `400 {error:'text'}`); `tags` = array of strings, normalised like `parseMessage` tags (strip `#`, lowercase, unique). Unknown `/api/*` → `404`. Bad JSON → `400 {error:'json'}`.

- [ ] **Step 1:** Tests calling `worker.fetch(new Request(...), env)` with `env = {DB: makeDB(), QV_PASSWORD:'pw', QV_SECRET:'s'}`: login wrong → 401, right → 204 + cookie; `GET /api/quotes` without cookie → 401, with tampered cookie → 401; create with `collection_name:'Caption biển', tags:['#Tết']` → 201, tags `['tết']`; create with `text:'  '` → 400; patch unknown → 404; split `['a','  ']` → 400 and original still listed; split `['a','b']` → 2 quotes; delete → 204 then 404.
- [ ] **Step 2–4:** FAIL → implement → PASS (stub the 1000 ms wait in tests via an exported `sleep` the test can replace, or accept the delay).
- [ ] **Step 5:** Commit `feat(quote-vault): JSON API and cron entry`.

### Task 7: One-time import from the export

**Files:** Create `quote-vault/scripts/import.mjs`, `quote-vault/test/import.test.mjs`

**Interfaces:**
- Consumes: `parseMessage` (Task 2).
- Produces:
  - `node quote-vault/scripts/import.mjs init <export.json> <mapping.json>` → writes a mapping `{ "<thread name>": "keep" }` for every thread (author edits it; values: `"keep"`, `"drop"`, or `{"to": "<collection name>"}`).
  - `node quote-vault/scripts/import.mjs sql <export.json> <mapping.json> > <out.sql>` → SQL for `wrangler d1 execute --file`.
  - Exported `toSql(exportData, mapping) → string` for tests.

SQL rules: `INSERT OR IGNORE INTO collections(name)` for each target name (keep → thread name, `to` → that name, drop → `Inbox`); one `threads` row per thread (`collection_id` via sub-select by name, `cursor` = last message id in the export); quotes only for non-dropped threads, via `parseMessage`, empty text skipped, `reacted = 0`, `channel_id` = thread id; strings escaped by doubling `'`. Missing mapping entry → exit 1 naming the thread.

- [ ] **Step 1:** Tests: `toSql` output executed on `makeDB()` with a 3-thread sample (keep / `{to:'Ngẫm'}` / drop) → keep thread's quotes in its own collection, merged thread's quotes in "Ngẫm", dropped thread has no quotes but a `threads` row pointing to Inbox; a text containing `'` survives; image-only message skipped; every cursor = that thread's last id.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(quote-vault): one-time import script`.

### Task 8: Client PWA

**Files:** Create `quote-vault/public/index.html`, `public/app.css`, `public/app.js`, `public/sw.js`, `public/manifest.webmanifest`, `public/icon.svg`

**Interfaces:** Consumes the Task 6 API only.

Port the approved prototype (`prototypes/quote-vault/template.html`, Paper / `r-pill` classes + round-3 sheet styles; drop Ember/Stream/Corner/Tap CSS, the picker and the state readout). Differences from the prototype:
- Data from `GET /api/quotes`; 401 → login screen (one password field + accent button, same glass card style), `POST /api/login`, then reload data.
- Mutations call the API, then update local state from the response; failure → toast `Lỗi, thử lại`.
- Collection chips use `{id,name}`; "+ Mới" sends `collection_name`.
- "Đồng bộ" → `POST /api/sync` → toast `Đã đồng bộ · N câu mới`, reload list.
- Edit textarea auto-grows to its content (spec builder note).
- `sw.js`: cache-first for the shell files; network-first with cache fallback for `GET /api/quotes`; bump a `VERSION` const to invalidate. Registered from `app.js`.
- `manifest.webmanifest`: name `quote-vault`, `display: standalone`, `theme_color` `#a6613c`, `background_color` `#f5eee8`, icon `icon.svg`.

- [ ] **Step 1:** Write the files.
- [ ] **Step 2:** Local run (needs author's OK to create `quote-vault/.dev.vars` with test-only values `QV_PASSWORD=test`, `QV_SECRET=dev`, `DISCORD_BOT_TOKEN=x`; root `.gitignore` already ignores `.dev.vars`): `cd quote-vault && npx wrangler d1 migrations apply quote-vault --local && npx wrangler dev --local`.
- [ ] **Step 3:** Headless-Chrome smoke at 500×900 and 1280×800 against `http://localhost:8787`: login, add a quote with tag, edit, split, delete, copy button turns ✓; no console errors. Screenshots compared to the prototype.
- [ ] **Step 4:** Commit `feat(quote-vault): PWA client`.

### Task 9: Runbook

**Files:** Create `quote-vault/README.md`

Step-by-step (explain → command → verify), run by the author by hand: create the Discord app + bot, enable **Message Content Intent**, invite with permissions `66624` (View Channel + Read Message History + Add Reactions) to guild `1547165758549925908`; `npx wrangler d1 create quote-vault` → paste id into `wrangler.toml`; `migrations apply --remote`; `secret put` ×3; import (`init` → author edits mapping → `sql` → `d1 execute --remote --file`); `npx wrangler deploy` from `quote-vault/`; verify login, sync button, ✅ appearing on Discord over the next runs. Note: deploy uses the same Cloudflare account as `collect-spb` (`.env` at repo root).

- [ ] **Step 1:** Write README.
- [ ] **Step 2:** Run every local-safe command (`init`, `sql`, `d1 execute --local --file`, `migrations apply --local`) in a scratch copy in interactive zsh; fix anything that breaks.
- [ ] **Step 3:** Commit `docs(quote-vault): deploy runbook`.
