// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_PUZZLES } from "./samplePuzzles";
import { getWordCells } from "./gridUtils";

const track = vi.hoisted(() => vi.fn());
vi.mock("./analytics", () => ({ track }));

const { MAX_ENTRIES, __resetTypingLogForTests, areKeyNeighbours, classifyRefusal, countByCause, loadTypingLog, nextOpenSolution, noteMiss, notePress, recordRefusal } = await import("./typingLog");

beforeEach(() => {
  localStorage.clear();
  track.mockClear();
  __resetTypingLogForTests();
});

describe("typing log", () => {
  it("knows which keys touch", () => {
    expect(areKeyNeighbours("T", "Y")).toBe(true);
    expect(areKeyNeighbours("G", "T")).toBe(true); // diagonal, a row up
    expect(areKeyNeighbours("G", "B")).toBe(true);
    expect(areKeyNeighbours("A", "Z")).toBe(true);
    expect(areKeyNeighbours("Q", "P")).toBe(false);
    expect(areKeyNeighbours("T", "T")).toBe(false);
    expect(areKeyNeighbours("Q", "Z")).toBe(false); // two rows apart
  });

  it("names a repeat only inside the window, and a next-square letter otherwise", () => {
    expect(classifyRefusal({ typed: "L", prev: "L", gapMs: 40, next: "O" })).toBe("repeat");
    expect(classifyRefusal({ typed: "L", prev: "L", gapMs: 400, next: "O" })).toBe("other");
    expect(classifyRefusal({ typed: "Y", prev: "S", gapMs: 90, next: "Y" })).toBe("next");
  });

  it("finds the next open square's letter, past settled ones", () => {
    const puzzle = SAMPLE_PUZZLES[0].puzzle;
    const clue = puzzle.clues.find((c) => c.direction === "across" && getWordCells(puzzle, c.row, c.col, "across").length >= 3)!;
    const cells = getWordCells(puzzle, clue.row, clue.col, "across");
    const solution = (i: number) => puzzle.cells[cells[i].row][cells[i].col].solution!;
    expect(nextOpenSolution(puzzle, {}, cells[0].row, cells[0].col, "across")).toBe(solution(1));
    const settled = { [`${cells[1].row},${cells[1].col}`]: { letter: solution(1), correct: true } };
    expect(nextOpenSolution(puzzle, settled, cells[0].row, cells[0].col, "across")).toBe(solution(2));
    const last = cells[cells.length - 1];
    expect(nextOpenSolution(puzzle, {}, last.row, last.col, "across")).toBeUndefined();
  });

  it("files a lost press as 'next', with the touch's place in the key and the misses before it", () => {
    notePress({ letter: "s", at: 1000, source: "keys", dx: 0, dy: 0 });
    noteMiss(); // the T that hit nothing
    notePress({ letter: "y", at: 1180, source: "keys", dx: 0.123, dy: 0.456 });
    const entry = recordRefusal({ typed: "Y", expected: "T", next: "Y", mode: "solo" });
    expect(entry).toMatchObject({ cause: "next", typed: "Y", expected: "T", prev: "S", gapMs: 180, dx: 0.12, dy: 0.46, misses: 1, source: "keys" });
    expect(loadTypingLog()).toEqual([entry]);
    expect(track).toHaveBeenCalledWith("letter_refused_next", { mode: "solo", gap_ms: 180, input: "keys" });
    // The miss count belongs to that refusal only.
    notePress({ letter: "q", at: 3000, source: "keys" });
    expect(recordRefusal({ typed: "Q", expected: "M", mode: "solo" }).misses).toBeUndefined();
  });

  it("files a double arrival as 'repeat', a slip as 'neighbour' and a guess as 'other'", () => {
    notePress({ letter: "L", at: 500, source: "keys" });
    notePress({ letter: "L", at: 530, source: "click" });
    expect(recordRefusal({ typed: "L", expected: "O", next: "W", mode: "shared" }).cause).toBe("repeat");
    notePress({ letter: "R", at: 2000, source: "keys" });
    expect(recordRefusal({ typed: "R", expected: "T", next: "A", mode: "async" }).cause).toBe("neighbour");
    notePress({ letter: "Q", at: 4000, source: "hardware" });
    expect(recordRefusal({ typed: "Q", expected: "M", mode: "solo" }).cause).toBe("other");
    expect(countByCause(loadTypingLog())).toEqual({ next: 0, repeat: 1, neighbour: 1, other: 1 });
  });

  it("keeps the newest entries only and survives a broken store", () => {
    for (let i = 0; i < MAX_ENTRIES + 5; i++) recordRefusal({ typed: "A", expected: "M", mode: "solo" });
    expect(loadTypingLog()).toHaveLength(MAX_ENTRIES);
    localStorage.setItem("crossword-clash:typing-log", "{not json");
    expect(loadTypingLog()).toEqual([]);
    expect(recordRefusal({ typed: "A", expected: "M", mode: "solo" }).cause).toBe("other");
    expect(loadTypingLog()).toHaveLength(1);
  });
});
