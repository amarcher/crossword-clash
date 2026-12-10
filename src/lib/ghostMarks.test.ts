import { describe, expect, it } from "vitest";
import { GHOST_SLOTS, ghostMarkStyle, joinGhostColors, splitGhostColors } from "./ghostMarks";

describe("each solver's own place in a square", () => {
  it("joins a square's marks by place and reads them back, a plain colour being the first place", () => {
    expect(joinGhostColors(["#111111", null, "#333333"])).toBe("#111111||#333333");
    expect(splitGhostColors("#111111||#333333")).toEqual([[0, "#111111"], [2, "#333333"]]);
    expect(splitGhostColors("#8b5cf6")).toEqual([[0, "#8b5cf6"]]);
    expect(splitGhostColors("||")).toEqual([]);
  });

  it("gives every place a different spot: three corners, never the clue number's, then the edges", () => {
    const spots = Array.from({ length: GHOST_SLOTS }, (_, i) => JSON.stringify(ghostMarkStyle(i)));
    expect(new Set(spots).size).toBe(GHOST_SLOTS);
    for (let i = 0; i < 3; i++) expect(ghostMarkStyle(i)).not.toMatchObject({ left: 0, top: 0 });
    expect(ghostMarkStyle(0)).toMatchObject({ right: 0, bottom: 0 });
    expect(ghostMarkStyle(1)).toMatchObject({ left: 0, bottom: 0 });
    expect(ghostMarkStyle(2)).toMatchObject({ right: 0, top: 0 });
    // Past the last place, the last place.
    expect(ghostMarkStyle(99)).toBe(ghostMarkStyle(GHOST_SLOTS - 1));
  });
});
