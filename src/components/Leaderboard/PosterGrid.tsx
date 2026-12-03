import type { CSSProperties } from "react";
import type { Puzzle } from "../../types/puzzle";

/** One square of a board poster's grid: black, or white with its number and (once solved) its letter. */
export interface PosterSquare {
  black: boolean;
  number?: number;
  letter?: string;
}

/** How a board poster draws its grid (Andrew, 2026-12-03: try both). */
export type PosterTreatment = "tilt" | "flat";

/** Numbers stay readable up to this width; a 15×15 at poster size shows its shape and letters only. */
const NUMBERS_UP_TO = 10;

/** The poster's grid from a loaded puzzle: its numbers, and its letters when the viewer has solved it. */
export function posterSquaresFromPuzzle(puzzle: Pick<Puzzle, "cells">, letters: boolean): PosterSquare[][] {
  return puzzle.cells.map((row) =>
    row.map((c) => (c.solution === null ? { black: true } : { black: false, number: c.number, letter: letters ? c.solution.slice(0, 1) : undefined })),
  );
}

/** The poster's grid from a shape alone ('#' black, '.' white, rows split by '/'): the daily index and the bonus cards. Numbered as a crossword numbers itself. */
export function posterSquaresFromBlocks(blocks: string, width?: number): PosterSquare[][] {
  const rows = blocks.includes("/") ? blocks.split("/") : width ? (blocks.match(new RegExp(`.{1,${width}}`, "g")) ?? []) : [blocks];
  const black = (r: number, c: number) => r < 0 || c < 0 || r >= rows.length || c >= rows[r].length || rows[r][c] === "#";
  let next = 0;
  return rows.map((line, r) =>
    [...line].map((ch, c) => {
      if (ch === "#") return { black: true };
      const starts = (black(r, c - 1) && !black(r, c + 1)) || (black(r - 1, c) && !black(r + 1, c));
      return { black: false, number: starts ? ++next : undefined };
    }),
  );
}

/**
 * The puzzle's own grid as a board's poster art: a plain crossword, black
 * squares on white (Andrew, 2026-12-03: not the blue-and-gold drawing style).
 * "tilt" leans it and lets the card crop it; "flat" shows the whole grid
 * upright. A solved puzzle shows its letters, so the board recalls it.
 * Decorative: the board's title and theme carry the meaning.
 */
export function PosterGrid({ squares, treatment }: { squares: PosterSquare[][]; treatment: PosterTreatment }) {
  const height = squares.length;
  const width = squares[0]?.length ?? 0;
  if (!width) return null;
  const numbers = width <= NUMBERS_UP_TO;
  const style = {
    gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))`,
    aspectRatio: `${width} / ${height}`,
    "--poster-cols": width,
  } as CSSProperties;
  return (
    <div
      aria-hidden="true"
      data-testid="poster-grid"
      data-treatment={treatment}
      className={`poster-grid pointer-events-none absolute grid gap-px bg-ink p-px ${
        treatment === "tilt"
          ? "-right-8 -top-1 w-44 -rotate-6 rounded-sm shadow-raised"
          : "right-4 top-1/2 w-36 -translate-y-1/2 rounded-[3px] ring-1 ring-ink"
      }`}
      style={style}
    >
      {squares.flatMap((row, r) =>
        row.map((sq, c) =>
          sq.black ? (
            <span key={`${r}:${c}`} className="bg-ink" />
          ) : (
            <span key={`${r}:${c}`} className="poster-square relative bg-white">
              {numbers && sq.number !== undefined && <span className="poster-number absolute left-[6%] top-[2%] font-semibold leading-none text-ink-soft">{sq.number}</span>}
              {sq.letter && <span className="poster-letter absolute inset-0 grid place-items-center pt-[12%] font-semibold leading-none text-ink">{sq.letter}</span>}
            </span>
          ),
        ),
      )}
    </div>
  );
}
