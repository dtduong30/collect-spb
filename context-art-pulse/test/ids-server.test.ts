import { describe, expect, it } from "vitest";
import { allIds } from "../lib/ids-server";
import { testDb } from "./helpers";

describe("allIds", () => {
  it("returns every id from all five tables", async () => {
    const db = await testDb();
    await db.query(`insert into items (id, kind, title, tags, people, note, archived, sources, added_at, updated_at, seq)
      values ('i1', 'watch', 't1', '{}', '{}', '', false, '[]', now(), now(), 1), ('i2', 'watch', 't2', '{}', '{}', '', false, '[]', now(), now(), 2)`);
    await db.query(`insert into watch_logs (id, item_id, watched_on, note, updated_at, seq) values ('w1', 'i1', '2026-01-01', '', now(), 3)`);
    await db.query(`insert into people (id, name, aliases, note, links, updated_at, seq) values ('p1', 'Alice', '{}', '', '{}', now(), 4)`);
    await db.query(`insert into tags (id, name, aliases, updated_at, seq) values ('t1', 'drama', '{}', now(), 5)`);
    await db.query(`insert into saved_filters (id, name, query, private, position, updated_at, seq) values ('s1', 'All', '{}', false, 0, now(), 6)`);

    const result = await allIds(db);
    expect(result.items).toEqual(["i1", "i2"]);
    expect(result.watch_logs).toEqual(["w1"]);
    expect(result.people).toEqual(["p1"]);
    expect(result.tags).toEqual(["t1"]);
    expect(result.saved_filters).toEqual(["s1"]);
  });

  it("includes tombstoned rows (deleted_at set)", async () => {
    const db = await testDb();
    await db.query(`insert into items (id, kind, title, tags, people, note, archived, sources, added_at, updated_at, deleted_at, seq)
      values ('live', 'watch', 't', '{}', '{}', '', false, '[]', now(), now(), null, 1),
             ('tomb', 'watch', 't', '{}', '{}', '', false, '[]', now(), now(), now(), 2)`);

    const result = await allIds(db);
    expect(result.items).toContain("live");
    expect(result.items).toContain("tomb");
  });
});
