// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PosterGrid, posterSquaresFromBlocks, posterSquaresFromPuzzle } from "./PosterGrid";
import { initialWatchPicks } from "./WatchPicker";

afterEach(cleanup);

describe("poster grid", () => {
  it("numbers a shape the way a crossword numbers itself, rows split by '/' or by width", () => {
    const squares = posterSquaresFromBlocks("..#/.../#..");
    expect(squares.map((row) => row.map((sq) => (sq.black ? "#" : sq.number ?? ".")).join(" "))).toEqual(["1 2 #", "3 . 4", "# 5 ."]);
    expect(posterSquaresFromBlocks("..#...#..", 3)).toEqual(squares);
  });

  it("carries a puzzle's letters only when asked", () => {
    const puzzle = { cells: [[{ row: 0, col: 0, solution: "CAT", number: 1 }, { row: 0, col: 1, solution: null }]] };
    expect(posterSquaresFromPuzzle(puzzle, false)).toEqual([[{ black: false, number: 1, letter: undefined }, { black: true }]]);
    expect(posterSquaresFromPuzzle(puzzle, true)[0][0].letter).toBe("C");
  });

  it("draws upright or tilted, numbers on a small grid only", () => {
    render(<PosterGrid squares={posterSquaresFromBlocks("..#/.../#..")} treatment="flat" />);
    const grid = screen.getByTestId("poster-grid");
    expect(grid.getAttribute("data-treatment")).toBe("flat");
    expect(grid.className).not.toContain("rotate");
    expect(grid.querySelectorAll(".poster-number")).toHaveLength(5);
    cleanup();
    render(<PosterGrid squares={posterSquaresFromBlocks(".".repeat(225), 15)} treatment="tilt" />);
    expect(screen.getByTestId("poster-grid").className).toContain("-rotate-6");
    expect(screen.getByTestId("poster-grid").querySelectorAll(".poster-number")).toHaveLength(0);
  });
});

describe("initialWatchPicks", () => {
  it("ticks friends up to three, else the fastest solve", () => {
    const c = (userId: string, friend: boolean) => ({ userId, username: userId, seconds: 60, friend });
    expect(initialWatchPicks([c("a", true), c("b", false), c("d", true), c("e", true), c("f", true)])).toEqual(["a", "d", "e"]);
    expect(initialWatchPicks([c("b", false), c("x", false)])).toEqual(["b"]);
    expect(initialWatchPicks([])).toEqual([]);
  });
});
