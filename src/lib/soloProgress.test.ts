// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadProgressStore,
  saveAttempt,
  recordProgressCells,
  clearProgress,
  recordProgressElapsed,
  subscribeProgressChanges,
  mergeRemoteProgress,
  mergeProgress,
  MAX_PROGRESS_RECORDS,
  PROGRESS_KEY,
  evictOldest,
  filledCells,
  getProgress,
  inProgressKeys,
  newestProgress,
  sanitizeStore,
  whiteCellCount,
  withCells,
  withElapsed,
  withoutProgress,
  type SoloProgressRecord,
  type SoloProgressStore,
} from "./soloProgress";

const cells = { "0,0": { letter: "C", correct: true }, "0,1": { letter: "", correct: false }, "0,2": { letter: "T", correct: false, at: 5 } };
const rec = (key: string, updatedAt: number, over: Partial<SoloProgressRecord> = {}): SoloProgressRecord => ({
  key,
  cells: { "0,0": { letter: "A", correct: true } },
  elapsedMs: 1000,
  updatedAt,
  filled: 1,
  total: 9,
  ...over,
});

describe("filledCells / whiteCellCount", () => {
  it("keeps only cells with a letter", () => {
    expect(Object.keys(filledCells(cells))).toEqual(["0,0", "0,2"]);
    expect(filledCells({})).toEqual({});
  });

  it("counts white cells", () => {
    expect(whiteCellCount({ cells: [[{ row: 0, col: 0, solution: "A" }, { row: 0, col: 1, solution: null }], [{ row: 1, col: 0, solution: "B" }, { row: 1, col: 1, solution: "C" }]] })).toBe(3);
  });
});

describe("withCells", () => {
  it("creates a record from the typed cells and keeps an existing clock", () => {
    const store = withCells({}, "p", cells, 9, 100);
    expect(store.p).toEqual({ key: "p", cells: filledCells(cells), elapsedMs: 0, updatedAt: 100, filled: 2, total: 9 });
    const later = withCells({ p: { ...store.p, elapsedMs: 4000 } }, "p", { "0,0": { letter: "C", correct: true } }, 9, 200);
    expect(later.p).toMatchObject({ filled: 1, elapsedMs: 4000, updatedAt: 200 });
  });

  it("does nothing for a grid with no letter — never creates a record, never wipes one", () => {
    expect(withCells({}, "p", {}, 9)).toEqual({});
    const existing = { p: rec("p", 1) };
    expect(withCells(existing, "p", { "0,0": { letter: "", correct: false } }, 9)).toBe(existing);
  });

  it("refuses additional records at capacity without evicting unfinished work", () => {
    let store: SoloProgressStore = {};
    for (let i = 0; i < MAX_PROGRESS_RECORDS + 3; i++) store = withCells(store, `k${i}`, cells, 9, i);
    expect(Object.keys(store)).toHaveLength(MAX_PROGRESS_RECORDS);
    expect(store.k0).toBeDefined();
    expect(store.k2).toBeDefined();
    expect(store.k3).toBeDefined();
    expect(store[`k${MAX_PROGRESS_RECORDS + 2}`]).toBeUndefined();
  });
});

describe("withElapsed / withoutProgress / evictOldest", () => {
  it("updates the clock of an existing record only", () => {
    const store = { p: rec("p", 1) };
    expect(withElapsed(store, "q", 5000)).toBe(store);
    expect(withElapsed(store, "p", 1000, 9)).toBe(store); // unchanged value, no write
    expect(withElapsed(store, "p", 5000.7, 9).p).toMatchObject({ elapsedMs: 5000, updatedAt: 9 });
    expect(withElapsed(store, "p", Number.NaN, 9).p.elapsedMs).toBe(1000);
  });

  it("removes a record and is a no-op for an unknown key", () => {
    const store = { p: rec("p", 1), q: rec("q", 2) };
    expect(Object.keys(withoutProgress(store, "p"))).toEqual(["q"]);
    expect(withoutProgress(store, "zz")).toBe(store);
  });

  it("evictOldest keeps the newest `max`", () => {
    const store = { a: rec("a", 3), b: rec("b", 1), c: rec("c", 2) };
    expect(Object.keys(evictOldest(store, 2)).sort()).toEqual(["a", "c"]);
    expect(evictOldest(store, 5)).toBe(store);
  });
});

describe("inProgressKeys / newestProgress / sanitizeStore", () => {
  it("lists keys and finds the newest", () => {
    const store = { a: rec("a", 3), b: rec("b", 7) };
    expect([...inProgressKeys(store)].sort()).toEqual(["a", "b"]);
    expect(newestProgress(store)?.key).toBe("b");
    expect(newestProgress({})).toBeNull();
  });

  it("drops junk, mismatched keys and non-objects", () => {
    expect(sanitizeStore({ a: rec("a", 1), b: rec("zz", 1), c: "junk", d: { key: "d" } })).toEqual({ a: rec("a", 1) });
    expect(sanitizeStore([])).toEqual({});
    expect(sanitizeStore(null)).toEqual({});
    expect(sanitizeStore("x")).toEqual({});
  });
});

describe("localStorage wrapper", () => {
  beforeEach(() => localStorage.clear());

  it("records cells and the clock, reads one back, and clears it (removing the key when empty)", () => {
    recordProgressCells("p", cells, 9, 100);
    recordProgressElapsed("p", 3000, 200);
    expect(getProgress("p")).toMatchObject({ filled: 2, elapsedMs: 3000, updatedAt: 200 });
    recordProgressElapsed("q", 3000); // no record for q: nothing created
    expect(getProgress("q")).toBeNull();
    clearProgress("p");
    expect(loadProgressStore()).toEqual({});
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it("survives corrupt storage", () => {
    localStorage.setItem(PROGRESS_KEY, "{not json");
    expect(loadProgressStore()).toEqual({});
    recordProgressCells("p", cells, 9);
    expect(getProgress("p")?.filled).toBe(2);
  });
});

describe("mergeProgress (the Plus sync's merge rule)", () => {
  it("adds unknown puzzles, lets a newer remote record win, keeps a newer local one, and ignores empty or malformed records", () => {
    const local = { a: rec("a", 100), b: rec("b", 500) };
    const remote = [rec("a", 200, { elapsedMs: 9 }), rec("b", 400), rec("c", 50), rec("d", 10, { cells: {} }), { nope: true } as unknown as SoloProgressRecord];
    const { next, changed } = mergeProgress(local, remote);
    expect(changed).toEqual(["a", "c"]);
    expect(next.a.elapsedMs).toBe(9);
    expect(next.b).toBe(local.b);
    expect(next.c.key).toBe("c");
    expect(next.d).toBeUndefined();
    // Nothing to merge: the same store object comes back.
    expect(mergeProgress(local, [rec("b", 400)]).next).toBe(local);
  });

  it("mergeRemoteProgress writes the merged store without notifying listeners", () => {
    localStorage.clear();
    recordProgressCells("a", cells, 3, 100);
    const seen: string[] = [];
    const stop = subscribeProgressChanges((key) => seen.push(key));
    expect(mergeRemoteProgress([rec("a", 200), rec("z", 1)])).toEqual(["a", "z"]);
    expect(loadProgressStore().a.updatedAt).toBe(200);
    expect(loadProgressStore().z).toBeTruthy();
    expect(seen).toEqual([]);
    stop();
  });
});

describe("change notifications", () => {
  it("tells listeners about every write with the record as it now is, null for a deletion, and nothing for a no-op", () => {
    localStorage.clear();
    const seen: [string, SoloProgressRecord | null][] = [];
    const stop = subscribeProgressChanges((key, record) => seen.push([key, record]));
    recordProgressCells("p", cells, 3, 100);
    recordProgressElapsed("p", 4000, 110);
    recordProgressElapsed("p", 4000, 120); // same clock: no write, no notification
    recordProgressCells("q", { "0,0": { letter: "", correct: false } }, 3, 130); // nothing typed: no record
    clearProgress("p");
    clearProgress("p"); // already gone
    stop();
    recordProgressCells("p", cells, 3, 200); // unsubscribed
    expect(seen.map(([k, r]) => [k, r?.elapsedMs ?? null])).toEqual([
      ["p", 0],
      ["p", 4000],
      ["p", null],
    ]);
  });
});


describe("complete attempt storage", () => {
  beforeEach(() => localStorage.clear());
  it("reports capacity without dropping a saved attempt", () => {
    for (let i = 0; i < MAX_PROGRESS_RECORDS; i++) expect(saveAttempt(rec(`p${i}`, i))).toBe("saved");
    expect(saveAttempt(rec("extra", 100))).toBe("capacity");
    expect(getProgress("p0")).not.toBeNull();
    expect(saveAttempt(rec("p0", 101, { elapsedMs: 12000 }))).toBe("saved");
    expect(getProgress("p0")?.elapsedMs).toBe(12000);
  });
  it("never announces a write or deletion that failed", () => {
    saveAttempt(rec("a", 1));
    const listener = vi.fn();
    const unsubscribe = subscribeProgressChanges(listener);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(saveAttempt(rec("a", 2))).toBe("storage");
    expect(listener).not.toHaveBeenCalled();
    expect(getProgress("a")?.updatedAt).toBe(1);
    write.mockRestore();
    unsubscribe();
  });
  it("keeps local context and assistance flags when newer server cells arrive", () => {
    const local = rec("a", 1, { theme: "Theme", usedFreeTyping: true, assisted: true, selectedCell: { row: 1, col: 2 } });
    const { next } = mergeProgress({ a: local }, [rec("a", 2)]);
    expect(next.a).toMatchObject({ theme: "Theme", usedFreeTyping: true, assisted: true, selectedCell: { row: 1, col: 2 } });
  });
  it("caches parsed store across repeat reads and invalidates when storage changes externally", () => {
    saveAttempt(rec("a", 1));
    const first = loadProgressStore();
    const second = loadProgressStore();
    expect(second).toBe(first);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ b: rec("b", 2) }));
    const third = loadProgressStore();
    expect(third).not.toBe(first);
    expect(third.b?.updatedAt).toBe(2);
  });
});
