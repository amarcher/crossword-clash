/**
 * Key-target resizing, as the iPhone's own keyboard does it (Andrew,
 * 2026-12-09): the keys most likely to be meant take touches that land a
 * little outside them, and nothing on the screen changes. Apple predicts the
 * letters from a language model; under autocheck this app knows them — the
 * letters the reducer would accept for the next press (`likelyLetters`).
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
 * The letters the next press is most likely meant to be, while autocheck is
 * judging: the solution of the cursor's square if it is still open, and the
 * letters already on the grid that the cursor just passed over
 * (`PuzzleState.typedThrough`) — a solver typing a word straight through types
 * those too, and the reducer takes them. Nothing without autocheck: a keyboard
 * leaning toward the answer would give it away.
 */
export function likelyLetters(
  puzzle: Puzzle | null,
  playerCells: Readonly<Record<string, CellState>>,
  selectedCell: { row: number; col: number } | null,
  autocheck: boolean,
  typedThrough: readonly string[] = [],
): string[] {
  if (!autocheck || !puzzle || !selectedCell) return [];
  const { row, col } = selectedCell;
  const open = playerCells[`${row},${col}`]?.correct ? undefined : puzzle.cells[row]?.[col]?.solution?.toUpperCase();
  return [...new Set([...(open ? [open] : []), ...typedThrough.map((l) => l.toUpperCase())])];
}

/** Of the grown keys a touch at (x, y) lands in, the index of the one whose centre is nearest; -1 if none. */
export function nearestGrownKey(x: number, y: number, boxes: readonly (Box | undefined)[], growth = TARGET_GROWTH): number {
  let best = -1;
  let bestDistance = Infinity;
  boxes.forEach((box, index) => {
    if (!box || !landsInGrownKey(x, y, box, growth)) return;
    const distance = Math.hypot(x - (box.left + box.width / 2), y - (box.top + box.height / 2));
    if (distance < bestDistance) { best = index; bestDistance = distance; }
  });
  return best;
}
