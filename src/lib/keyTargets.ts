/**
 * Key-target resizing, as the iPhone's own keyboard does it (Andrew,
 * 2026-12-09): the key most likely to be meant takes touches that land a
 * little outside it, and nothing on the screen changes. Apple predicts the
 * letter from a language model; under autocheck this app knows it — the
 * solution of the square under the cursor, the same letter every press is
 * already judged against.
 *
 * The growth is bounded ("anchored" resizing, Gunawardana, Paek & Meek 2010):
 * a neighbour gives up only the edge nearest the likely key, so every letter
 * stays typeable from most of its own key and a deliberate wrong guess is
 * still a wrong guess.
 */
import type { CellState, Puzzle } from "../types/puzzle";

/** How far the likely key reaches past its own edge, as a share of its width (sideways) and height (up and down). */
export const TARGET_GROWTH = 0.35;

export interface Box { left: number; top: number; width: number; height: number }

/** Whether a touch at (x, y) lands in `box` grown by `growth` on every side. */
export function landsInGrownKey(x: number, y: number, box: Box, growth = TARGET_GROWTH): boolean {
  if (!box.width || !box.height) return false;
  const gx = box.width * growth;
  const gy = box.height * growth;
  return x >= box.left - gx && x <= box.left + box.width + gx && y >= box.top - gy && y <= box.top + box.height + gy;
}

/**
 * The letter the next press is most likely meant to be: the cursor square's
 * solution, while autocheck is judging and the square is still open. Nothing
 * without autocheck — a keyboard leaning toward the answer would give it away.
 */
export function likelyLetter(
  puzzle: Puzzle | null,
  playerCells: Readonly<Record<string, CellState>>,
  selectedCell: { row: number; col: number } | null,
  autocheck: boolean,
): string | undefined {
  if (!autocheck || !puzzle || !selectedCell) return undefined;
  const { row, col } = selectedCell;
  if (playerCells[`${row},${col}`]?.correct) return undefined;
  return puzzle.cells[row]?.[col]?.solution?.toUpperCase() || undefined;
}
