# art-pulse v3.1: thread view, archive list, site merge, thread suggestion (design)

Date: 2026-11-28. Builds on `2026-11-25-art-pulse-design.md`.

## Why
Owner can't trace the app back to Discord. On Discord they think **channel → thread → messages**; the app only shows by person and by site, so a thread (e.g. a YouTube thread with many titles) is scattered into loose items. Archived items are unreachable except via search. The tab label "Người" reads machine-made.

End goal (unchanged): one home for films, film links, codes and the watch list. Later: import a Notion rating table (watched / want / will watch). **Not in this change.**

## Goals
1. Rename the tab and its headings "Người" → **"Diễn viên"** (Quick Add kind chip "Người" → "Diễn viên" too).
2. **Lưu trữ** list: row `Lưu trữ · N` at the bottom of Nguồn → list of archived (non-deleted, non-secret, mode-visible) items, newest first. Opening one shows Detail with the existing Khôi phục button.
3. **Thread view** in Nguồn, new top section `Thread`: channels (grouped by origin: Discord channel name, or the notepad source like `hypernotepad`), tap a channel → its threads with counts, tap a thread → the item list (same `ItemList` look as today, newest first).
4. **Bulk edit** on a thread page: "Chọn" toggles checkboxes on rows; a bottom bar applies to the selected items: add tag, add diễn viên, set status, move to another thread, lưu trữ. Undo bar like Hộp thư bulk.
5. **Site merge**: on a site page, "Gộp vào…" picks another site; all items move to the winner, the winner gets the loser's domains, the loser is tombstoned (`mergedInto`). Same pattern as person/tag merge (`lib/triage.ts mergeEntities`).
   - Grouping sites into catalogs (Java, Catalog, Link hub) is covered by goal 3: those are threads of `🔍sites-catalog`.
6. **Thread suggestion in Quick Add**: each preview line shows a `Thread: <name>` chip, pre-filled by, in order:
   1. the thread of a diễn viên on the line (person's Discord thread / the collection most of their items are in);
   2. the thread holding the most items of the same site;
   3. the thread used last in Quick Add (per-device, localStorage).
   Tapping the chip cycles 2 runner-up suggestions and "không thread". Never assigned silently: what is shown is what is saved.

## Non-goals
- Discord-style message cards / previews (owner chose: keep today's list).
- Rating field, Notion import.
- New tabs (stay at 5).

## Data changes
- `collections.channel text` (Discord: channel name; other origins: source prefix, e.g. `hypernotepad`). Set by `lib/build.ts` from raw `ch` / `src`. Data is not yet live in production, so a re-import is fine; migration also backfills existing rows from their items' `sources[0].origin`/group where possible.
- `sites.merged_into text`, plus `aliases text[]` default `{}`. Dexie schema version bump for both tables.
- Quick Add sets `collectionId` from the chosen thread (today always null).

## Acceptance criteria
1. Tab bar, Người page heading and Quick Add chip read "Diễn viên"; no user-visible "Người" left (grep).
2. Archiving an item makes it appear in Nguồn › Lưu trữ; Khôi phục removes it from there and it reappears in its lists.
3. Nguồn › Thread › `pỏn-corn` › `Alyx Star` lists exactly the items imported from that Discord thread.
4. Selecting 3 items on a thread page and adding tag X gives all 3 tag X; undo restores them.
5. Moving selected items to thread T: they leave the old thread page and show on T's page.
6. Merging site A into B: A disappears from Nguồn, B's count = A+B, B's domains include A's, Quick Add of an A-domain URL lands on B.
7. Quick Add of a YouTube URL suggests the thread with the most YouTube items; a line with a diễn viên who has a thread suggests that thread first; the saved item has that `collectionId`.
8. `npm test`, `tsc --noEmit`, `next build` green; new pure helpers (thread grouping, suggestion ranking, site merge) have unit tests.
9. Runs locally (`npm run dev`) against the dev DB after migration 003.

## Approaches considered
- **Thread view inside Nguồn (picked)**: threads are sources of links; keeps 5 tabs.
- New "Thread" tab: 6 tabs crowd the mobile bar.
- Folding threads into tags: loses the channel → thread hierarchy owners recognise from Discord.

## Left to the builder
Exact bottom-bar layout, picker UI for tag/diễn viên/thread (reuse existing chips/inputs), sort of channels (most items first).
