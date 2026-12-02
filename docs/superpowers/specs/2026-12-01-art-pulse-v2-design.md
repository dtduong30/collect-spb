# art-pulse v2: design

Status: draft, 2026-12-01. Replaces the product parts of `2026-11-25-art-pulse-design.md` (v1). v1 sections still in force are named explicitly below; everything else in v1 is superseded.

Mockups (git-ignored, local): `.superpowers/brainstorm/47380-1796099054/content/` — `look-v1.html` is the approved look; `triage.html` is the approved cleanup flow.

## 1. Intent

The author keeps films, clips, sites and notes (SFW and NSFW) scattered across online notepads, a Discord category and a Notion Watch List. v1 gathered them but still felt like Discord: categories were Discord threads, and Quick Add guessed a kind per pasted line and asked the author to correct chips. Adding was unclear and there was no real overview.

v2 makes art-pulse the **only** home for this data, organised by **what the author does with an item** (want to watch, watching, watched) rather than where it came from. It should feel like Linear or Apple Notes: one purpose, simple architecture, simple design, simple implementation. Letterboxd is the reference for the watched diary, half-star ratings and the dark look.

## 2. Goals, non-goals, anti-goals

Goals
- One place for everything: import notepads, Discord and Notion once, then stop writing to them.
- Adding is unambiguous: pick the kind first (Xem / Site / Diễn viên / Note), type one field, save.
- Strong search and filtering: accent-insensitive search, ⌘K palette, saved filters.
- A clear overview: counts per status and kind on the home screen (iPhone) and sidebar (desktop).
- Dead links are found by the machine; the author only reviews what the machine cannot decide.
- A catalog of watching sites (SFW and private), where a site may be only a keyword to search for.
- Equal care on iPhone (Home Screen PWA) and desktop.

Non-goals
- Writing back to Discord or Notion, in any form. Ongoing sync from Notion.
- Posters, thumbnails or any images. TMDB or other metadata services.
- Folders. Grouping is done with status, tags and saved filters.
- Episode tracking for series.
- Linking films to catalog sites ("watch on…"). Films without a link only get "Tìm Google".

Anti-goals (failure even if it works)
- Any screen that needs a tagline, helper text or a secondary label to make sense. Fix the layout instead.
- Anything that draws attention to private content: no "18+", "NSFW" or "adult" text anywhere in the UI.
- Nagging about links the machine could not check. Only confirmed-dead links are marked.
- Another layer of guessing the author has to correct (v1 Quick Add chips).

## 3. Constraints

v1 §3 still applies (free tiers, Vercel Hobby cron at most once a day, iOS PWA storage and sync triggers, Vercel AUP mitigation: login-only, `noindex`, text and links only, nothing hosted or proxied; never commit tokens or `.env`).

Additional:
- The repo is public. `context-art-pulse/raw/notion/` (the Notion export) is git-excluded via `.git/info/exclude`; it must stay out of git. Link-check output is never committed.
- About half of the links cannot be checked from a server (Cloudflare challenge, timeouts, SPA hosts). Measured 2026-12-01 from the author's Mac on 624 links: 258 alive, 49 dead, 317 unknown; 185 of the unknown are `sxyprn` (Cloudflare). From Vercel's datacenter IPs the unknown share will be at least as high.
- A Vercel function has a short time budget, so link checking runs in small chunks.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | Keep the foundation (Next.js + Neon + Vercel, Dexie offline store + `/api/sync`), new data model and an all-new UI. Reuse the parser, importer core, SSRF-guarded fetch, accent folding, auth/PIN. Delete everything Discord. | Instant UI (reads local data), works offline, existing tests carry over. Sync stays (~300 lines). | **Chosen by the author.** |
| B | Rewrite online-only: load all on open, every action calls the API. | One layer less, but every action waits on the network and nothing opens offline. Works against the Apple Notes feel. | Rejected. |
| C | Move to Cloudflare Worker + D1 (like quote-vault). | Removes the Vercel AUP worry, but rewrites backend and tests for no UX gain; schema uses Postgres features. | Rejected. |

## 5. Decided by the author

- Home: tiles with counts + "recently added" (iPhone). Desktop: 3 columns like Apple Notes (sidebar with counts, list, detail).
- Organisation: **Sẽ xem / Đang xem / Đã xem** for anything watchable, plus **Site**, **Diễn viên**, **Note**. No folders; "move" = change status, change kind, add/remove tags, in bulk.
- Saved filters replace folders (e.g. "Phim bộ Hàn").
- Add form: one form with a segmented control **Xem · Site · Diễn viên · Note**; the app remembers the last segment. Format (film, series, clip, folder) is inferred for Xem and editable later.
- Items without a link get a "Tìm Google" action.
- Imported private watch items default to **Sẽ xem**, including folder links.
- Dead links: machine checks first, author reviews the rest in a card-by-card **Dọn** screen (Giữ / Đã xem / Chết / Để sau; keys 1–4 on desktop).
- Link check runs automatically (weekly coverage) **and** on demand from ⌘K.
- Site catalog: name, optional keyword, optional link, tags, note. Primary action: link alive → open it; otherwise Google the keyword. Sites listed grouped by tag.
- Films and sites are independent.
- Letterboxd: list rows (no poster grid), diary of watches with rewatches, half-star ratings. Diary lives inside **Đã xem** (grouped by month), not a separate section.
- Each watch logs: date + optional stars + optional short note; rewatches add entries.
- No images at all.
- Always dark, Letterboxd-style; accent **Letterboxd orange**.
- Motion: light, Apple Notes-like — except the anime press reaction on primary actions (below).
- Second visual reference (2026-12-01): finktheartist.tech/sakuga-vfx and its MIT component library Sakuga VFX. Keep dark + orange; take from it: uppercase monospace labels, thin-bordered stat tiles, outlined pill buttons, the anime press reaction, and its tabs and text input, recoloured to our palette.
- Search: a box that filters the current list **and** a ⌘K palette for global search + commands.
- Private mode: PIN lock; entry point is a 🔒 icon only, no text label.
- Person page: name, aliases (mergeable), note, links, and their items split by status.
- No episode tracking.
- One-time import of all three sources; Discord posting removed.

## 6. Design

### 6.1 Domain model

| Entity | Fields (beyond id, timestamps, `deleted_at`, `seq`) |
|---|---|
| **item** | `kind` (`watch` \| `site` \| `note`), `title`, `url?`, `url_canon?`, `private`, `tags[]`, `people[]`, `note` (free text), `archived`, `sources` (jsonb, original lines), `added_at`, link fields (below) |
| — watch only | `format` (`film` \| `series` \| `clip` \| `folder`), `code?` (e.g. `ABC-123`), `status` (`later` \| `watching` \| `done`), `rating?` (int 1–10 = half-stars; 8 = ★★★★) |
| — site only | `keyword?` (Google query; defaults to the title when empty) |
| — note only | `title` is the first line; `note` is the body |
| **watch_log** | `item_id`, `watched_on` (date), `rating?` (1–10), `rewatch` (bool), `note?` |
| **person** | `name`, `aliases[]`, `merged_into?`, `note`, `links[]`, `private` |
| **saved_filter** | `name`, `query` (jsonb: kind, status, format, tags, people, text), `private`, `position` |
| **tag** | `name`, `aliases[]`, `merged_into?`, `grp?` (`genre` \| `country` \| `mood` \| `other`; null = guessed from the name, see below) |

Link fields on item: `link_state` (null \| `alive` \| `dead` \| `unknown`), `link_checked_at`, `link_fail_count`, `fetched_title?`, `review` (bool: in the Dọn queue).

Tag groups (author's call, 2026-12-01, after trying v2): tags are grouped **Thể loại · Quốc gia · Cảm giác · Khác**, a fixed set. A tag's group is the author's choice (`tags.grp`, migration `011_tag_group.sql`) or, when null, guessed from its name at display time (`lib/tagGroup.ts`: "Phim hàn" → Quốc gia, "Chill" → Cảm giác, "Disney" → Khác, else Thể loại), so imported tags need no backfill. The filter shows one chip row per group; long-press (touch) or right-click (desktop) on a tag picks another group.

Rules
- Displayed rating of a watch = rating of its latest `watch_log` entry, else `item.rating`. Marking **Đã xem** creates a `watch_log` row dated today; stars and note are optional and editable inline. "Xem lại" on a done item adds another row with `rewatch = true`.
- `private` is the only privacy flag (v1 `nsfw` + `secret` vault are merged into it). A person or tag is visible outside private mode only if it has at least one non-private item, or is itself non-private.
- `added_at` orders "recently added" and Sẽ xem.
- IDs: ULID for items, logs, filters; deterministic ids for people and tags as in v1 §7b.

### 6.2 Database

A fresh schema in plain `.sql` migrations (v1 migrations are not carried over). Postgres features as in v1: `text[]` + GIN for tags/people, jsonb, the `change_seq` sequence for the sync cursor, partial unique indexes on `url_canon` and `code` where not deleted. Tables: `items`, `watch_logs`, `people`, `tags`, `saved_filters`. Removed: `collections`, `sites` (sites are items now), `discord_posts`, `person_threads`, `site_posts`, `discord_queue`.

Build and test on the existing Neon **`dev`** branch: drop v1's tables there and apply the v2 migrations. Production is untouched until cutover (see §6.9).

### 6.3 Client and sync

Unchanged from v1 §6.3–6.4 in mechanism: the UI reads only from Dexie; writes go to Dexie + outbox in one transaction; `/api/sync` push/pull with last-write-wins on `updated_at`, paged by `seq`. Tables synced: the five above. **Server-owned columns** (`link_state`, `link_checked_at`, `link_fail_count`, `fetched_title`, `seq`) are ignored when a client pushes a row; only the server writes them, so a stale device row can never undo a link check. `review` is client-writable (Dọn) and server-writable (link check); last write wins. MiniSearch index over title, fetched_title, code, keyword, tags, people names, note; accent folding (`đ→d`); prefix + light fuzzy; boost `later`/`watching`.

### 6.4 Screens

Visual language (all screens)
- Always dark. Tokens: background `#14181c`, panel `#1b2026`, line `#2c3440`, text `#d8e0e8`, dim `#8899aa`, accent `#ff8000` (buttons, stars, selection).
- Type: titles and body in the system sans (SF). **Space Mono** (self-hosted woff2 in `public/fonts/`, SIL OFL, so it works offline) for every label, count, date and button text: uppercase, letter-spacing `.1em`–`.14em`, e.g. group headers `THÁNG 11`, tile labels `SẼ XEM`. Numbers tabular.
- Tiles (iPhone home) and stat-like counts: 1 px `--line` border, radius 6 px, big mono number top-left, small mono uppercase label under it; the Sẽ xem tile's number in `--accent`.
- Secondary buttons and chips: outlined pill (1 px border, radius 999 px), mono uppercase text. Accent-outlined when active.
- Sakuga VFX components, vendored as files (MIT, `LICENSE` kept) from github.com/finktheartist/sakuga-vfx into `public/sakuga-vfx/`: `button.js` (primary actions: Lưu, Đã xem, Xem lại, Mở/Tìm on a site), `tabs.js` (the Thêm segmented control), `input.js` (the Thêm field and list search boxes). Not `rating.js` (whole stars only; ours needs halves) and none of the others. Recolour through `--sk-*` variables on `:root` so they read as part of the dark UI: ink/outline ≈ `--text`, card ≈ `--panel`, offset shadow and accent ≈ `--accent`; final values chosen by screenshot.
- Our half-star `Stars` keeps Sakuga's look: thick outlined stars, filled `--accent`, a CSS spring pop (overshoot cubic-bezier, ~200 ms) on the star that was set.
- No taglines, helper text, placeholders beyond a single word ("Tìm", "Tên hoặc link"), or secondary labels. Rows show title + at most one right-aligned value (stars, count, date).
- Motion 150–250 ms: list→detail slide on iPhone, sheet slide-up for Thêm, fade for ⌘K; springy press (overshoot cubic-bezier) on our own buttons and rows. The Sakuga reaction (squash, burst, sound-effect lettering) only on the Sakuga primary buttons, tabs and input. Honour `prefers-reduced-motion` (Sakuga switches its effects off itself).
- Touch targets ≥ 44 px; no horizontal scroll at 375 px.

Layout
- **Desktop (≥ 900 px):** sidebar | list | detail. Sidebar: art-pulse, ⌘K button, + button; Sẽ xem, Đang xem, Đã xem (counts); gap; Site, Diễn viên, Note (counts); gap; saved filters (counts); 🔒 at the bottom.
- **iPhone:** home = top bar (art-pulse, 🔒, search, +), tiles (Sẽ xem large; Đang xem, Đã xem, Site, Diễn viên, Note), then recently added rows. Tap → list → detail (push navigation). Saved filters appear as extra tiles below.

Lists
- Sẽ xem / Đang xem: rows `title … stars?`, newest first; a search box filters in place; filter chips for format and tags appear only after tapping the filter button (not shown by default).
- Đã xem: diary grouped by month (`THÁNG 11`), row = day, title, ↻ if rewatch, stars. A done item without any log (imported) sits in an "earlier" group at the end.
- Site: grouped by tag (a site with several tags appears in each group; untagged last). Dead-link sites show nothing special in the list — their primary action simply becomes Google.
- Diễn viên: alphabetical; row = name … item count.
- Note: newest first, Apple Notes style (first line as title).
- Confirmed-dead watch items render dimmed. Unknown/unchecked render normally.

Detail
- Watch: title; format; stars (tap to set); primary button by status (`later` → "Đã xem", `done` → "Xem lại"); "Mở link" or "Tìm Google"; ⋯ menu (status, kind, private, archive, delete with undo); tags; people; note; watch log.
- Site: title; primary "Mở" (alive or unchecked link) or "Tìm" (no link or dead → `https://www.google.com/search?q=<keyword or title>`); keyword; link; tags; note.
- Person: name; aliases (merge); links; note; their items split Sẽ xem / Đã xem.
- Note: full-height editor, first line is the title.

Thêm (add)
- Sheet on iPhone, popover/modal on desktop. Segmented **Xem · Site · Diễn viên · Note**, one field, Lưu. Enter saves; the sheet stays open after save for the next entry (⌘Enter saves and closes on desktop). Remembers the last segment.
- Xem: a URL → `url`, title from the slug until fetched; text → title only. Format inferred from the host (folder hosts: mega folder, drive folder, fshare folder, bunkr album, yandex disk, pikpak, terabox → `folder`; known film/series hosts from imported Notion/Discord data → `film`; else `clip`). Status `later`. `private` = current mode.
- Site: text or URL. URL → `url` (+ title from domain); text → title and keyword.
- Diễn viên: the name. Note: the first line; saving opens the note editor for the body.
- Duplicate URL/code → open the existing item instead of creating one (v1 AC 6 rules).

Search
- List search box filters the current list.
- ⌘K (desktop) / search button (iPhone): global search across all kinds (respecting private mode) + commands: Thêm…, Đánh dấu đã xem, Chuyển sang Sẽ xem/Đang xem/Đã xem, Đổi loại, Thêm tag, Gỡ tag, 🔒 (toggle private on the item; shown as the icon only, matched when typing `an` or `khoa`), Lưu bộ lọc, Kiểm tra link, Dọn, Khoá. Commands act on the selection or the open item.

Selection and move
- Desktop: ⌘/Shift-click; iPhone: long-press then tap. A bottom bar shows count + actions: status, tag, kind, private, archive.

Dọn (triage)
- Entry: ⌘K "Dọn", and a row at the top of Sẽ xem showing only a count when `review` items exist (no text beyond the word "Dọn" and the count).
- Queue: items with `review = true`, grouped by host, oldest first.
- Card: title (editable inline), original source line, suggested people (chips from parsed source text), Mở link. Actions: Giữ (review off), Đã xem (status done + log today, review off), Chết (archive), Để sau (next card, review stays). Desktop keys 1–4; iPhone tap or swipe.
- A header action archives all `dead` items in the queue at once.

Archive
- Archived items leave every list and count. They still appear in ⌘K search, dimmed, and the ⋯ menu has "Khôi phục". Thêm with the URL of an archived item restores it and opens it.

Private mode (🔒)
- Locked by default at app start and after 5 minutes idle. 🔒 → PIN pad (no text, digits only) → private content appears everywhere (counts, lists, search) mixed with normal content. 🔒 again locks.
- PIN hash in Dexie `meta`, device-only, as v1 §6.5. Password login unchanged. **PIN only**: the author chose PIN over Face ID, so v1's WebAuthn unlock in `lib/mode.ts` is removed. First unlock on a device sets the PIN (enter twice).

### 6.5 Link check (server)

One routine does both state and title (absorbs v1 title fetch, keeps its SSRF guard and limits).
- GET with browser UA, 15 s timeout, follow redirects (guarded), read ≤ 200 KB, parse `og:title`/`<title>`.
- Classification (from the 2026-12-01 spike, `scratchpad/linkcheck/check.mjs`):
  - `dead`: 404/410; DNS not found / connection refused / bad cert; redirect to a different host's root; 2xx whose title matches removed/disabled/blocked/not found/không tồn tại.
  - `unknown`: Cloudflare/DDoS challenge, 401/403/5xx, timeouts, SPA hosts that always return the same shell (mega.nz), empty title.
  - `alive`: other 2xx.
  - Ongoing checks: a link becomes `dead` only after **2 consecutive** dead results at least a day apart; one alive result resets the count. The cron selects items with `link_fail_count = 1` first, then oldest `link_checked_at`.
  - The import check is the exception: the data is months old, so one dead result there marks `dead` immediately.
  - What enters Dọn after import: an item whose link becomes confirmed `dead` while it is `later`/`watching`, and a new item from Thêm whose first check is `dead`. `unknown` never sets `review` (anti-goal: no nagging). So Dọn is permanent but quiet: the row appears only when there is something to decide.
- Schedule: the daily cron checks the ~90 links with the oldest `link_checked_at` (full pass ≈ weekly at current size). ⌘K "Kiểm tra link" checks the current list/selection now, in chunks of 20 per request, with a quiet progress count.
- New items with a URL are checked after sync (`waitUntil`, ≤ 10).
- `fetched_title` replaces a slug-like title only if the author has not edited the title.

### 6.6 Import (one-time)

`scripts/import.ts`, dry-run by default, `--apply` writes, idempotent (v1 §6.6 mechanics). Sources: `raw/*.txt`, `raw/discord-cinematic-realm.json`, `raw/notion/**`.

| Source | Becomes |
|---|---|
| Notion Movies/films (88) | watch; `format` from Tags (Phim bộ → series, else film); `status` Chưa xem→later, Đang xem→watching, Đã xem→done; `rating` = Rating (1–10, stored as-is); Date Watched → one `watch_log`; Genre + remaining Tags → tags; Link → url |
| Notion Shows, YouTube Videos | watch (series / clip), same status mapping; empty rows skipped |
| Discord film forums (⭐phim-việt…, 🍿blockbuster…) | watch film/series; forum tags → status and tags; thread messages → note |
| Discord `pỏn-corn` performer threads | person, private. Profile/social links (onlyfans, x/twitter, instagram, linktree, fansly, and site model pages such as `sxyprn.net/<Name>` without `/post/`) → `person.links`; every other link → a private watch clip tagged with the person |
| Discord `sites-catalog`, notepad site lines | site (private per channel/thread, "Lành mạnh" = not private) |
| Notepad video/clip lines, codes | watch clip (code kept), private, status later |
| Notepad/Discord folder links | watch folder, private, status later |
| "Context tìm sau" / query lines | watch clip with no url (title only), private, later |
| Note lines | note |
| Safe-text, notepad URLs, password-like lines | **not imported**; listed in the import report |

- Dedup: `url_canon`, then `code`, then kind + folded title (so "Bố già" in Notion and Discord merge; Notion fields win on conflict, sources concatenate).
- Every imported watch with a URL gets an initial link check (local run from the importer, same classifier) and `review = true` unless `alive` with a usable title.
- Report: counts per source → kind/status, merges, skipped secrets, link states.

### 6.7 Removed from v1

Discord sync (`lib/discord*.ts`, `discord-queue.ts`, backfill script, their tests, bot secrets), Quick Add multi-line paste and kind chips, Hộp thư (inbox) and its reasons, Nguồn tab, collections/threads, the secret vault, tag groups, Settings beyond: logout, change PIN, export JSON backup.

### 6.8 Kept from v1 (reuse, adapt)

`lib/parse.ts` rules and tests, `lib/fold.ts`, `lib/search.ts` (re-fielded), `lib/auth.ts` + login/logout routes, `lib/sync-*` + `lib/local.ts` (new tables), `lib/title-fetch.ts` SSRF guard (inside link check), service worker / manifest, the `npm test && npm run build` Vercel gate.

### 6.9 Cutover

Author's call (2026-12-01): v1 production data is **dropped**, nothing carried over. Everything is built, imported and accepted on `dev` first. Only when all acceptance criteria pass on `dev`: a hand-run runbook drops v1 tables on `production`, applies v2 migrations, runs the import with `--apply`, and deploys. No rollback to v1 data (the raw sources remain the backup). Devices with a v1 Dexie store clear it on first v2 load (schema version bump). Archiving the old Discord channels and the Notion page is part of the same hand-run runbook, not code.

## 7. Acceptance criteria

1. Import dry-run on the real data reconciles: every source line/row is accounted for as an item, a merge, a person or person link, or a skipped secret; the 88 Notion films are mapped with status/rating/tags; link states are reported. `--apply` twice yields the same row counts.
2. Fresh install opens locked: no private item, person, site, tag or count is visible anywhere, including search and ⌘K.
3. 🔒 + correct PIN shows private content in all counts, lists and search; 5 minutes idle or a reload locks again. No UI string contains "18", "NSFW", "adult", "người lớn" or "riêng tư"; the private toggle (⋯ menu, selection bar, ⌘K) is the 🔒 icon only.
4. Thêm: each of the 4 segments saves with one field + Enter; the segment is remembered across opens; a known URL opens the existing item.
5. Marking a later item Đã xem creates a dated log; "Xem lại" adds a rewatch log; Đã xem lists them by month with ↻ and half-stars.
6. Site with a dead or missing link: primary action opens a Google search for its keyword (or title); with an alive/unchecked link it opens the link.
7. Link classifier unit tests: 404, NXDOMAIN, soft-404 titles ("Video Disabled", "Link blocked"), challenge page, mega shell, redirect-to-home, 2-strike rule. SSRF guard tests from v1 still pass.
8. Cron run checks ≤ 90 oldest links and stays within the function time limit; ⌘K "Kiểm tra link" on a 40-item list completes in chunks and updates states.
9. Dọn: keys 1–4 apply Giữ / Đã xem / Chết / Để sau and advance; bulk-archive of dead items works; counts update live.
10. Bulk select of 10 items → change status / add tag in one action; works offline and syncs (v1 AC 4–5 sync behaviour holds for the new tables).
11. Search finds "Bố Già" from `bo gia`, a code from `abc 123`, a person by alias, a site by keyword, in < 50 ms on iPhone for the full data.
12. Layout: desktop 3 columns at ≥ 900 px; iPhone home tiles at 375 px with no horizontal scroll and ≥ 44 px targets; reduced-motion disables slides.
13. Copy audit: no screen contains taglines, helper paragraphs or secondary labels beyond the patterns in §6.4.
14. No Discord code, table, env var or test remains; `npm test` and `next build` are green.

## 8. Left to the builder

- Component structure, CSS approach (plain CSS with the tokens above is enough), ⌘K implementation (no library needed for this size).
- Exact host lists for format inference, and title-cleanup regexes.
- Windowing for long lists.
- Whether `watch_logs` rows for Notion "Đã xem" without a date are created (suggest: no log, item still `done`).

## 9. Open risks

- Vercel AUP (v1 §9) unchanged; fallback is moving only the app host.
- Most private links stay `unknown` forever (Cloudflare). Acceptable by design: unknown is shown as normal, and Dọn is where the author decides.
- v1 production edits are discarded at cutover (author accepted).
