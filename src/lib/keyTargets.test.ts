import { describe, expect, it } from "vitest";
import type { Puzzle } from "../types/puzzle";
import { TARGET_GROWTH, landsInGrownKey, likelyLetters, nearestGrownKey } from "./keyTargets";

const box = { left: 100, top: 200, width: 40, height: 50 };

describe("key targets", () => {
  it("grows a key by a share of its own size on every side, and no further", () => {
    expect(landsInGrownKey(120, 225, box)).toBe(true);
    const gx = 40 * TARGET_GROWTH;
    const gy = 50 * TARGET_GROWTH;
    expect(landsInGrownKey(100 - gx + 1, 225, box)).toBe(true);
    expect(landsInGrownKey(100 - gx - 1, 225, box)).toBe(false);
    expect(landsInGrownKey(140 + gx + 1, 225, box)).toBe(false);
    expect(landsInGrownKey(120, 250 + gy - 1, box)).toBe(true);
    expect(landsInGrownKey(120, 200 - gy - 1, box)).toBe(false);
    // A neighbour 5px away keeps its centre: the growth stops well short of it.
    expect(landsInGrownKey(145 + 20, 225, box)).toBe(false);
    // A key that is not laid out takes nothing.
    expect(landsInGrownKey(0, 0, { left: 0, top: 0, width: 0, height: 0 })).toBe(false);
  });

  it("names the cursor square's letter and the letters just typed through, only under autocheck", () => {
    const puzzle = { cells: [[{ solution: "c" }, { solution: "A" }, { solution: null }]] } as unknown as Puzzle;
    const at = (col: number) => ({ row: 0, col });
    expect(likelyLetters(puzzle, {}, at(0), true)).toEqual(["C"]);
    expect(likelyLetters(puzzle, {}, at(0), true, ["a", "C"])).toEqual(["C", "A"]);
    expect(likelyLetters(puzzle, {}, at(0), false, ["A"])).toEqual([]);
    expect(likelyLetters(puzzle, { "0,0": { letter: "C", correct: true } as never }, at(0), true, ["A"])).toEqual(["A"]);
    expect(likelyLetters(puzzle, {}, at(2), true)).toEqual([]);
    expect(likelyLetters(puzzle, {}, null, true)).toEqual([]);
    expect(likelyLetters(null, {}, at(0), true)).toEqual([]);
  });

  it("gives a touch inside two grown keys to the nearer one", () => {
    const right = { left: 160, top: 200, width: 40, height: 50 };
    // x = 150 is 10 past `box` and 10 short of `right`: inside both. Nudged, the nearer centre wins.
    expect(nearestGrownKey(148, 225, [box, right])).toBe(0);
    expect(nearestGrownKey(152, 225, [box, right])).toBe(1);
    expect(nearestGrownKey(152, 225, [undefined, right])).toBe(1);
    expect(nearestGrownKey(300, 225, [box, right])).toBe(-1);
  });
});
