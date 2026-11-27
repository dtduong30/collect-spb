# art-pulse v3.1 (threads, archive, site merge, thread suggestion) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner browse items by Discord channel → thread, bulk-edit a thread, see archived items, merge duplicate sites, and get a visible thread suggestion in Quick Add.

**Architecture:** Collections (= threads) gain a `channel`; pure selectors/helpers in `lib/` (unit-tested, vitest), thin React views in `components/`. Site merge reuses the person/tag merge pattern. All code under `context-art-pulse/`; run commands from there.

**Tech Stack:** Next.js, React, Dexie (device store), Neon Postgres, vitest, TypeScript.

**Spec:** `docs/superpowers/specs/2026-11-28-art-pulse-threads-design.md`

## Sessions (Rex workers)
- **S1 data:** Task 1 → Task 2. Must merge before S2/S3 start.
- **S2 Nguồn:** Task 3 → Task 4 → Task 5.
- **S3 Quick Add:** Task 6 → Task 7. Parallel with S2 (S3 touches only `lib/quickadd.ts`, `components/QuickAdd.tsx`, `test/quickadd.test.ts`).

## Global Constraints
- User-visible copy is Vietnamese. "Người" as a label for people becomes **"Diễn viên"** everywhere it is shown (tab, headings, back button, Detail `<dt>`, Quick Add chip and dest text, search results heading, Inbox merge row). Type/route names (`'nguoi'`, `Dest` value `'Người mới'`) stay; only displayed strings change.
- Items list look = today's `ItemList` (no new card style).
- Mode visibility: every new list takes mode-visible `items` (callers already pass `vis`); never show an NSFW/secret name in SFW.
- Secret items never appear outside the vault; deleted items appear nowhere.
- Gates: `npm test`, `npx tsc --noEmit`, `npm run build` green before each commit batch.
- No new dependencies.

## Review Focus
1. Quick Add of a URL whose site was merged away must land on the winner site and must NOT recreate the loser (commit's "site missing or deleted → write site" branch). Test in Task 2.
2. A thread name that exists in two channels (e.g. `Migrate`) shares one collection id (ids stay `collectionId(name)` so existing rows keep their ids); its channel is the first seen. `ponytail:` comment names this ceiling. Test in Task 1.
3. SFW mode: channel/thread counts and thread suggestions must only count visible items, so an NSFW-only thread never shows in SFW. Tests in Tasks 3 and 6.
4. Undo after a bulk "move to thread" / "add tag" restores exactly the fields changed, not a stale full row (a sync pull may land in between). Test in Task 5.
5. Archived secret items stay out of Lưu trữ (vault only). Test in Task 3.

---

### Task 1 (S1): `collections.channel` end to end

**Files:**
- Create: `db/003_threads_sites.sql`
- Modify: `lib/types.ts` (Collection, Site, COLUMNS), `lib/local.ts` (Dexie `version(2)`), `lib/parse.ts` (Draft.channel, set in `parseLine`), `lib/build.ts` (collections carry channel), `scripts/import.ts` (backfill channel on existing rows)
- Test: `test/build.test.ts`, `test/parse.test.ts`, `test/import.test.ts`

**Interfaces:**
- Produces: `Collection = Row & { id; name; channel: string }`; `Site` gains `aliases: string[]; mergedInto: string | null`; `Draft.channel: string`.

- [ ] **Step 1: failing tests**
  - `parse.test.ts` `channel from origin`: discord line `{src:'discord', ch:'pỏn-corn', grp:'Alyx Star'}` → `draft.channel === 'pỏn-corn'`; `{src:'hypernotepad-n_0261db3d4963c8ee', grp:'main'}` → `'hypernotepad'`; `{src:'protectedtext-purelewd'}` → `'protectedtext'`.
  - `build.test.ts` `collection has channel`: built collection for thread `Alyx Star` has `channel: 'pỏn-corn'`; same thread name in two channels → one collection, channel of the first line.
  - `import.test.ts` `backfills channel`: existing collection row with `channel ''` gets the built channel after `runImport`; a non-empty channel is left alone.
- [ ] **Step 2:** `npm test -- parse build import` → FAIL.
- [ ] **Step 3: implement**
  - SQL: `alter table collections add column channel text not null default '';` `alter table sites add column aliases text[] not null default '{}', add column merged_into text;`
  - `COLUMNS.collections += 'channel'`, `COLUMNS.sites += 'aliases','merged_into'`.
  - Dexie: `db.version(2).stores({ ...same })` with an upgrade that sets `channel ''` on collections and `aliases [] / mergedInto null` on sites.
  - `parseLine`: `channel = r.src === 'discord' ? (r.ch || '') : r.src.split('-')[0]`.
  - Every place that constructs a Site or Collection literal (build.ts, quickadd.ts commit, test helpers, `NO_SITE` in selectors.ts) gets the new fields.
  - import: after `insertNewRows(tx,'collections',…)`, `update collections set channel = $2 where id = $1 and channel = ''` per built collection.
- [ ] **Step 4:** `npm test && npx tsc --noEmit` → PASS.
- [ ] **Step 5:** commit `feat(art-pulse): collections carry their Discord channel`.

### Task 2 (S1): site merge

**Files:**
- Modify: `lib/triage.ts`, `lib/quickadd.ts` (site lookup follows merges)
- Test: `test/triage.test.ts`, `test/quickadd.test.ts`

**Interfaces:**
- Consumes: Task 1 `Site.aliases/mergedInto`; `resolve` from `lib/names.ts`.
- Produces: `mergeSite(winner: Site, loser: Site, items: Item[], now?: Date): { items: Item[]; winner: Site; loser: Site }`; `mergeSiteStored(winnerId: string, loserId: string): Promise<void>`.

- [ ] **Step 1: failing tests**
  - `mergeSite`: items on loser get `siteId = winner.id`; winner `domains` = union (winner first), `aliases` gets loser name; loser `mergedInto = winner.id`, `deletedAt` set; items on other sites untouched (not returned).
  - quickadd `preview` with sites map `{A: merged into B, B}` and a URL of A's domain: `nsfwBySite` uses B's flag. `commit` of that line writes `siteId = B.id` and writes no site row for A.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement `mergeSite` like `mergeEntities`; `mergeSiteStored` mirrors `mergeStored` (affected = `db.items.where('siteId').equals(loserId)`, all rows). In quickadd add a local `liveSite(id, sites)` that follows `mergedInto` (≤10 hops) and use it in `finish` and `commit`; commit writes a new site only when the chain end is missing.
- [ ] **Step 4:** `npm test && npx tsc --noEmit` → PASS.
- [ ] **Step 5:** commit `feat(art-pulse): merge duplicate sites`.

### Task 3 (S2): thread + archive selectors

**Files:**
- Modify: `lib/selectors.ts`
- Test: `test/selectors.test.ts`

**Interfaces:**
- Consumes: Task 1 `Collection.channel`.
- Produces:
  - `channelSummary(items: Item[], cols: Map<string, Collection>): { channel: string; n: number; threads: { col: Collection; n: number }[] }[]` (live items only; channels and threads by count desc, then folded name; items with no/unknown collection skipped).
  - `threadItems(items: Item[], colId: string): Item[]` (live, newest first, inbox included like `siteItems`).
  - `archivedItems(items: Item[]): Item[]` (archived, not deleted, not secret; newest first).

- [ ] **Step 1: failing tests** for each: counts/order; deleted + secret + archived excluded from `channelSummary`/`threadItems`; archived secret excluded from `archivedItems`; given only SFW-visible items the NSFW-only thread is absent.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(art-pulse): thread and archive selectors`.

### Task 4 (S2): Nguồn views + rename to "Diễn viên"

**Files:**
- Modify: `components/Nguon.tsx`, `components/App.tsx` (route state for channel/thread/archive, like `siteId`), `components/TabBar.tsx`, `components/Nguoi.tsx`, `components/Detail.tsx`, `components/Inbox.tsx`, `lib/selectors.ts` (header comment)
- Test: `test/xem.test.ts`-style render test only if one exists for Nguồn; otherwise verify by grep + build.

**Interfaces:**
- Consumes: Task 3 selectors; Task 2 `mergeSiteStored`.

- [ ] **Step 1:** Nguồn top section `Thread · N` → channel rows (`💬 <channel>`, `N link`); tap → channel page: back `← Nguồn`, thread rows (`<name> · N`); tap → thread page: back `← <channel>`, heading thread name, `ItemList` of `threadItems`.
- [ ] **Step 2:** bottom of Nguồn: row `🗄 Lưu trữ · N` (hidden when 0) → page with `ItemList` of `archivedItems`.
- [ ] **Step 3:** site page: button `Gộp vào…` → list of other live sites (filter input) → confirm `Gộp <A> vào <B>?` → `mergeSiteStored(B, A)` → back to Nguồn.
- [ ] **Step 4:** rename displayed "Người" → "Diễn viên" in TabBar, Nguoi.tsx (heading, back), Detail `<dt>`, App search heading, Inbox merge row. `grep -rn "Người" components` shows none in displayed strings.
- [ ] **Step 5:** `npm test && npx tsc --noEmit && npm run build` → green; commit `feat(art-pulse): Nguồn thread view, archive list, site merge UI; Người → Diễn viên`.

### Task 5 (S2): bulk edit on a thread page

**Files:**
- Modify: `lib/triage.ts` (generic snapshot), `components/Nguon.tsx` (thread page), `components/ItemList.tsx` (optional `selected?: Set<string>; onToggle?: (id) => void` → rows render a checkbox and toggle instead of open)
- Test: `test/triage.test.ts`

**Interfaces:**
- Produces: `snapshotFields(items: Item[], keys: (keyof Item)[]): Map<string, Partial<Item>>`; `restoreFields(snap): (cur: Item) => Item` (only those keys). `snapshotTriage/restoreTriage` become wrappers over them (keys `inbox, archived, status`).

- [ ] **Step 1: failing test** `restoreFields only touches snapshotted keys`: snapshot `tags` of item X, then X's `note` changes in the store, restore → tags reverted, note kept.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** thread page: `Chọn` toggles select mode; sticky bottom bar `Đã chọn N` with actions: `+ Tag` (text input, existing `addTag` per item via `updateMany`), `+ Diễn viên` (same with `markPerson`), `Trạng thái` (Sẽ xem / Đang xem / Đã xem / bỏ), `Chuyển thread` (pick from `channelSummary` threads), `Lưu trữ`. Each action: snapshot the touched keys, `updateMany`, 8 s undo bar copied from Inbox (`<verb> N mục · Hoàn tác`).
- [ ] **Step 6:** green gates; commit `feat(art-pulse): bulk edit a thread`.

### Task 6 (S3): thread suggestion logic

**Files:**
- Modify: `lib/quickadd.ts`
- Test: `test/quickadd.test.ts`

**Interfaces:**
- Consumes: Task 1/2 (site chain via `liveSite`).
- Produces:
  - `type ThreadIndex = { byPerson: Map<string, Map<string, number>>; bySite: Map<string, Map<string, number>> }` (person/site id → collection id → count).
  - `threadIndex(items: Item[]): ThreadIndex` (callers pass mode-visible, live items).
  - `suggestThreads(d: Draft, idx: ThreadIndex, sites: Map<string, Site>, last: string | null): string[]` → up to 3 distinct collection ids: top thread of each person on the line (by count), then top threads of the line's site, then `last`. Empty when nothing matches.
  - `QuickCtx` gains `threads?: ThreadIndex; lastThread?: string | null`; `PreviewLine` gains `threads: string[]; collectionId: string | null` (= `threads[0] ?? null`); `cycleThread(l: PreviewLine): PreviewLine` cycles `threads[0..] → null → threads[0]`.
  - `commit` writes `collectionId: l.collectionId` on new items (existing-item merge leaves collection alone).

- [ ] **Step 1: failing tests**: YouTube URL with idx where thread T1 has 5 YouTube items and T2 has 2 → `['T1','T2', …]`; a line naming a diễn viên whose items are mostly in T3 → `T3` first; `last` appended when distinct; no matches → `[]` and `collectionId null`; `cycleThread` cycle order; commit stores `collectionId`.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(art-pulse): suggest a thread for new links`.

### Task 7 (S3): Quick Add thread chip

**Files:**
- Modify: `components/QuickAdd.tsx`, `lib/quickadd.ts` (`destText` copy)

- [ ] **Step 1:** QuickAdd builds `threadIndex(visible live items)` in `useMemo`; reads `lastThread` from `localStorage['ap.lastThread']` inside try/catch (null on error). Per line a chip `🧵 <thread name>` or `🧵 không thread`; tapping calls `cycleThread` (store choice per line like `kinds`). After save, write the first non-null chosen `collectionId` to `localStorage['ap.lastThread']` (try/catch).
- [ ] **Step 2:** rename displayed copy: kind chip `Người` → `Diễn viên`; `destText` `'Người mới'` → `'Diễn viên mới'`, `'Người (ẩn ở SFW)'` → `'Diễn viên (ẩn ở SFW)'`; update tests asserting those strings.
- [ ] **Step 3:** green gates; commit `feat(art-pulse): thread chip in Quick Add`.

---

## After all sessions (orchestrator, with owner's go-ahead)
1. Merge S1, then S2 and S3 into `orch/art-pulse-plan`; full gates.
2. On Neon `dev`: `npm run migrate` then `npm run import -- --apply`.
3. `npm run dev`, check AC 1–9 from the spec, report.
