# quote-vault — design

Date: 2026-11-26 · Branch: `quote-vault` · Folder: `quote-vault/` in collect-spb

## Intent

The author keeps quotes, captions and interesting comments/statuses (captured from many platforms) in a Discord forum (`🧢-tion`, 16 threads, 248 messages). Finding one and copying it means scrolling Discord and selecting text by hand. They want **one place to store them and a button that copies a quote's content in one tap**, usable on web, PC, Android and iOS.

## Goals

- Every quote is a card with a **copy button**: one tap copies the quote's text (no manual selection).
- Quotes grouped into **collections**, plus **hashtags** for finding by situation. Search + filter by collection/tag.
- Works on all devices from one site; installable to the home screen (PWA).
- New quotes keep arriving the way they do now: posted into the Discord forum, then synced automatically.
- **The app is the source of truth.** Discord is a temporary inbox: once a message is synced the author may delete it on Discord; the quote stays in the app.
- Behind a simple password.
- Free: Cloudflare free plan only.

## Non-goals

- No admin page/dashboard. Editing is a few inline actions on a quote card (below).
- No multi-user accounts, sharing, likes, public pages.
- No images in v1 (see Decisions: images).
- No two-way sync: changes in the app never go back to Discord; edits/deletes on Discord after a quote was synced are ignored.

## Anti-goals (failure even if it works)

- Copy needs more than one tap, or copies hashtags/junk along with the quote.
- Quotes readable by anyone with the link.
- Anything that touches or breaks the existing `collect-spb` Worker (`src/`, root `wrangler.toml`) or its cron.
- Any running cost.

## Constraints

- Repo `collect-spb` is **public**: exported data (`quote-vault/data/`, gitignored) and secrets never get committed.
- Cloudflare free plan: Workers 100k req/day, **10 ms CPU and 50 subrequests per invocation**, D1 5M rows read/day, 100k writes/day; a few cron triggers per account (collect-spb uses 1).
- Discord access for sync uses a **bot** in the author's own server (not the user token `collect-spb` uses). Bot needs View Channel, Read Message History, Add Reactions, and the Message Content intent enabled in the developer portal.
- Clipboard API needs HTTPS + a user gesture (workers.dev is HTTPS).

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | One Cloudflare Worker: static assets (plain HTML/JS PWA, no build) + JSON API + D1 + 15-min cron | One platform, one deploy, $0. No framework — not needed for one search/filter/copy page. |
| B | Vercel (Next.js) frontend + Cloudflare Worker/D1 API | Original idea, but two platforms, two deploys, cross-domain auth, nothing gained for a page this simple. |
| C | Like A but store everything as one JSON in KV | Slightly fewer concepts, but every edit rewrites the whole blob; D1 is equally free and simple. Dropped. |

The author picked **A**.

## Design (decided with the author)

### Data flow

```
Discord forum 🧢-tion ──(bot, cron 15 min + "Sync now")──> Worker ──> D1 (truth)
                                                              │
                         PWA (cards, search, copy, edit) <────┘  /api/*  (password cookie)
```

### Mapping Discord → app

- **Collection ← forum thread** through a stored **thread → collection map** (many threads may map to one collection). A thread not in the map yet → new collection named after the thread, added to the map. Later thread renames on Discord are ignored (app is truth).
- **Quote = one message** on import. Message id = quote id (idempotent upserts). Long multi-paragraph messages are split by the author in the app when wanted, not automatically.
- **Hashtags**: only the **trailing run** of `#tag` tokens at the end of a message (`... #tết #tự-trào`) become tags and are stripped; a `#word` mid-sentence stays in the text. The current export has no hashtags at all, so this applies to new messages. A quote has many tags, one collection. A message that is empty after stripping is skipped.
- Discord forum post tags: not used (none applied in the current forum).
- Thread-starter image-only messages are skipped (see images).

### Incremental sync

- D1 keeps a cursor per thread: id of the last synced message (Discord ids grow with time).
- Each run: list forum threads (active + archived) → skip threads whose `last_message_id` ≤ cursor → for the rest fetch `messages?after=<cursor>` → upsert → advance cursor. A thread with no cursor is fetched whole.
- After a message is stored, the bot reacts ✅ on it so the author knows it's safe to delete on Discord.
- Runs every 15 minutes (cron) and on demand via a **"Sync now"** button (`POST /api/sync`).
- Messages edited/deleted on Discord after sync: ignored.

### Editing in the app (option 2, no admin page)

Small actions on each card, behind the same password: **edit text, change collection, edit tags, split, delete** (with confirm). Plus **add a new quote** directly in the app (Discord is not the only way in).
- **Split**: one long message → several quotes, cut between paragraphs/lines chosen by the author; the pieces keep the collection and tags. New quotes made in the app (add or split) get app-generated ids, never colliding with Discord ids.

### Auth

- One password (Worker secret). `POST /api/login` → long-lived signed HttpOnly cookie; enter once per device.
- The static shell has no data; every `/api/*` route requires the cookie. 401 → shell shows the password box.

### Client

- On open, fetch all quotes once (~100 KB), search/filter in the browser → instant, and cached by a service worker so viewing/copying works offline; refreshes when online.
- Copy button: `navigator.clipboard.writeText` with fallback; button turns ✓ briefly; short vibration where supported (Android).

### One-time migration of the existing 248 messages

- Import from the export (`quote-vault/data/tion.json`) through a **mapping table** (thread → collection: keep / rename / merge / drop) that the author reviews and approves before import.
- Import sets each thread's cursor to its last exported message, so the cron continues from there without re-fetching history.
- Mapping semantics persist after import: **merge** = the thread maps to the target collection, so new posts there land in the target; **drop** = the thread's old messages are not imported and new posts land in an **"Inbox"** collection (never silently lost); **rename** = just the collection name.
- **✅ backfill**: imported messages also get the bot's ✅, done by sync in batches under the subrequest cap until all are marked, so the author can delete them on Discord the same way as new ones.

### Placement

- Everything new lives in `quote-vault/` with its own `wrangler.toml` (Worker name `quote-vault`), its own D1 and cron. Root `src/` and `wrangler.toml` are not touched.
- `quote-vault/extract.js` and `fetch-files.mjs` (already committed) remain the manual export tools.

## Decisions made by Claude (author may override)

- **Copied text excludes hashtags.** Tags are stripped from the stored content and kept as tags, so copy gives a clean caption.
- **Trailing-only hashtag rule**, **"Inbox" for dropped threads**, **✅ backfill on imported messages**, **one message = one quote on import** (see Mapping / Migration).
- **Images: dropped in v1.** Data is almost all text; the 18 attachments are mostly thread-starter images with no text. Downloaded copies stay in `quote-vault/data/files/` locally if needed later.
- **Long quotes** (up to ~2,100 chars, "Wall of text") show truncated with an expand toggle; copy always copies the full text.
- **Author** of a message is kept and shown small (two authors exist in the data).
- **Delete is a hard delete.** The cursor prevents re-import, so a deleted quote doesn't come back.
- Collection rename/merge after migration is **not in v1** (do it in the migration mapping).
- Subrequest budget: sync work (Discord calls + ✅ reactions) is capped under the 50-per-invocation limit; anything left continues on the next run.

## Left to the builder

- Exact D1 schema, API shapes, file layout inside `quote-vault/`, cookie signing details, service worker strategy.
- Test approach (logic for hashtag parsing, cursor advance, and the subrequest cap must have a runnable check).

## UI (approved via prototype, 2026-11-26)

**Answer (approved by author):** "Paper" direction, round 3.
- Light warm paper bg `#f5eee8`, cards `#fffdfb`, accent `#a6613c`, serif quote text (Iowan/Palatino/Georgia), system UI font for chrome.
- Compact cards; collection + tags on one small line at the card bottom; long quotes clamp at 6 lines + "Xem thêm" inline expand; copy always copies the full text.
- Search + collection chips + add (+) live in a bottom glass dock (thumb reach). Desktop ≥720px: masonry columns (~300px), dock centered max 640px.
- Copy = **adaptive pill** at the card's bottom-right: touch → always-visible "Copy" pill (38px); mouse → icon-only, label slides in on card hover. Copied → fills accent + ✓, toast, vibrate on Android.
- Sheets (menu, edit/add, split, delete) are glass: bottom sheet on phone, centered modal (max 560px) on desktop; Esc closes.
- Edit: collection picked from chips (+ "Mới" inline), tags as chip input (Enter/space/comma adds, Backspace removes, suggestions from existing tags). Primary button accent, secondary tinted accent, delete red. No black buttons.
- Split: paragraphs with tappable ✂ cut/join lines between them; button shows resulting count.
- Motion: entrance rise, copy ✓ morph, sheet slide/pop, all <300ms ease-out, transform/opacity, off under reduced-motion. Blur only on dock/sheets/toast, never on cards (perf).

**Rejected:**
- Ember (dark glass cards) and Stream (dense tap-row) — author preferred Paper.
- Round 2: Corner icon (top-right: far from thumb, read-then-scroll-up for long quotes, <44px target); Tap-to-copy (conflicts with "Xem thêm", scrolling, selecting on long quotes).
- Round 1 Paper: black copy button (too heavy, off-palette), oversized cards on desktop, native `<select>` dropdowns, full-width edit sheet on desktop with no glass.

**Builder note:** textarea should auto-grow to content on desktop (author saw it as slightly short).

The prototype (`prototypes/quote-vault/`, git-excluded) is the visual reference while building; delete it after the UI ships.
