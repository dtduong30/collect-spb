import { describe, expect, it } from "vitest";
import { pushRecent, recentIds } from "../lib/recent";

type FakeStorage = Map<string, string>;

function install(fake: FakeStorage | null): () => void {
  const api: Storage = {
    getItem: (k: string) => (fake ? fake.get(k) ?? null : null),
    setItem: (k: string, v: string) => { if (!fake) throw new Error("blocked"); fake!.set(k, v); },
    removeItem: (k: string) => { if (!fake) throw new Error("blocked"); fake!.delete(k); },
    clear: () => { if (fake) fake.clear(); },
    get length() { return fake ? fake.size : 0; },
    key: () => null,
  } as unknown as Storage;
  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { value: api, configurable: true });
  return () => {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else { const g = globalThis as { localStorage?: Storage }; delete g.localStorage; }
  };
}

describe("recent", () => {
  it("recentIds() is [] when localStorage is missing", () => {
    const g = globalThis as { localStorage?: Storage };
    const had = g.localStorage;
    delete g.localStorage;
    expect(recentIds()).toEqual([]);
    if (had) Object.defineProperty(globalThis, "localStorage", { value: had, configurable: true });
  });

  it("recentIds() is [] when storage throws", () => {
    const rm = install(null);
    try { expect(recentIds()).toEqual([]); } finally { rm(); }
  });

  it("recentIds() is [] when storage holds invalid JSON", () => {
    const fake = new Map([["ap-recent", "{not json"]]);
    const rm = install(fake);
    try { expect(recentIds()).toEqual([]); } finally { rm(); }
  });

  it("pushRecent dedupes and moves to front", () => {
    const fake = new Map<string, string>();
    const rm = install(fake);
    try {
      pushRecent("a"); pushRecent("b"); pushRecent("c"); pushRecent("a");
      expect(recentIds()).toEqual(["a", "c", "b"]);
    } finally { rm(); }
  });

  it("pushRecent caps at 8", () => {
    const fake = new Map<string, string>();
    const rm = install(fake);
    try {
      for (let i = 1; i <= 10; i++) pushRecent(String(i));
      const ids = recentIds();
      expect(ids.length).toBe(8);
      expect(ids[0]).toBe("10");
    } finally { rm(); }
  });

  it("pushRecent ignores writes when storage throws", () => {
    const rm = install(null);
    try { expect(() => pushRecent("a")).not.toThrow(); expect(recentIds()).toEqual([]); } finally { rm(); }
  });
});
