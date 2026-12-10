/**
 * Why was that letter refused? (Andrew, 2026-12-09: a correct key sometimes
 * shakes when typing fast, on the iPhone app and the mobile site.) Every
 * refusal under autocheck is filed here with enough around it to tell three
 * causes apart:
 *
 * - "next":      the letter is right for the *next* open square of the word.
 *                The press before it never arrived (a tap that hit no key, or
 *                one the app lost), so this one was judged a square early.
 * - "repeat":    the letter is the one accepted just before, within
 *                REPEAT_WINDOW_MS. One tap arrived twice.
 * - "neighbour": the letter sits next to the expected one on the keyboard. A
 *                finger on the wrong key.
 * - "other":     none of these: a wrong guess, most likely.
 *
 * The on-screen keys also report where in the key each touch landed, so the
 * log shows whether refused presses crowd an edge. Entries stay on the device
 * (a ring of MAX_ENTRIES, read at /typing-log) and each one is counted in
 * analytics under an event named for its cause: event *names* are all the
 * GA4 reports can be queried by (no parameter is a registered dimension).
 */
import type { CellState, Direction, Puzzle } from "../types/puzzle";
import { track } from "./analytics";
import { getWordCells } from "./gridUtils";

export const TYPING_LOG_KEY = "crossword-clash:typing-log";
export const MAX_ENTRIES = 300;
export const REPEAT_WINDOW_MS = 150;
const RECENT_PRESSES = 6;

export type RefusalCause = "next" | "repeat" | "neighbour" | "other";
/** "keys": the on-screen keyboard's touch. "click": its click fallback. "hardware": a real keyboard. */
export type PressSource = "keys" | "click" | "hardware";

export interface Press {
  letter: string;
  /** performance.now() / event.timeStamp, in ms. */
  at: number;
  source: PressSource;
  /** Where in the key the touch landed, from its centre: -0.5 … 0.5 is inside the key, beyond is its margin. */
  dx?: number;
  dy?: number;
}

export interface RefusalEntry {
  /** Date.now() */
  t: number;
  cause: RefusalCause;
  typed: string;
  expected: string;
  /** The solution of the word's next open square, if it has one. */
  next?: string;
  /** The press before this one and how long before, when it was recent. */
  prev?: string;
  gapMs?: number;
  source?: PressSource;
  dx?: number;
  dy?: number;
  /** Touches on the keyboard that hit no key since the press before. */
  misses?: number;
  mode: "solo" | "shared" | "async";
}

const ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
// Each row sits half a key to the right of the one above, as on the screen.
const ROW_OFFSET = [0, 0.5, 1.5];

/** Whether two letters' keys touch (side by side, or diagonal across rows). */
export function areKeyNeighbours(a: string, b: string): boolean {
  const place = (letter: string) => {
    for (let row = 0; row < ROWS.length; row++) {
      const col = ROWS[row].indexOf(letter.toUpperCase());
      if (col >= 0) return { row, x: col + ROW_OFFSET[row] };
    }
    return null;
  };
  const pa = place(a);
  const pb = place(b);
  if (!pa || !pb || a.toUpperCase() === b.toUpperCase()) return false;
  return Math.abs(pa.row - pb.row) <= 1 && Math.abs(pa.x - pb.x) <= 1;
}

export function classifyRefusal(input: { typed: string; next?: string; prev?: string; gapMs?: number }): RefusalCause {
  const { typed, next, prev, gapMs } = input;
  if (prev === typed && gapMs !== undefined && gapMs < REPEAT_WINDOW_MS) return "repeat";
  if (next === typed) return "next";
  return "other";
}

/** The solution of the first square after (row, col) in its word that holds no correct letter. */
export function nextOpenSolution(
  puzzle: Puzzle,
  playerCells: Readonly<Record<string, CellState>>,
  row: number,
  col: number,
  direction: Direction,
): string | undefined {
  const cells = getWordCells(puzzle, row, col, direction);
  const at = cells.findIndex((c) => c.row === row && c.col === col);
  if (at < 0) return undefined;
  for (const c of cells.slice(at + 1)) {
    if (!playerCells[`${c.row},${c.col}`]?.correct) return puzzle.cells[c.row]?.[c.col]?.solution ?? undefined;
  }
  return undefined;
}

// --- Presses seen lately (module state: one keyboard, one grid) ---

let presses: Press[] = [];
let misses = 0;

export function notePress(press: Press): void {
  presses = [...presses.slice(-(RECENT_PRESSES - 1)), { ...press, letter: press.letter.toUpperCase() }];
}

/** A touch on the keyboard's own surface that landed on no key. */
export function noteMiss(): void {
  misses += 1;
}

// --- The log ---

export function loadTypingLog(): RefusalEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TYPING_LOG_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as RefusalEntry[]) : [];
  } catch {
    return [];
  }
}

export function clearTypingLog(): void {
  try {
    localStorage.removeItem(TYPING_LOG_KEY);
    localStorage.removeItem(CORRECTIONS_KEY);
  } catch {
    // Nothing to clear.
  }
}

// --- Touches the keyboard moved to the likely key (src/lib/keyTargets.ts) ---

export const CORRECTIONS_KEY = "crossword-clash:typing-corrections";

/** How many touches on a neighbouring key were taken as the cursor square's letter. */
export function loadCorrections(): number {
  try {
    return Number(localStorage.getItem(CORRECTIONS_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** One touch that landed on `landedOn` was taken as the likely letter. */
export function noteCorrection(landedOn: string): void {
  try {
    localStorage.setItem(CORRECTIONS_KEY, String(loadCorrections() + 1));
  } catch {
    // Uncounted, still corrected.
  }
  track("letter_touch_corrected", { landed_on: landedOn });
}

export function countByCause(entries: readonly RefusalEntry[]): Record<RefusalCause, number> {
  const counts: Record<RefusalCause, number> = { next: 0, repeat: 0, neighbour: 0, other: 0 };
  for (const e of entries) if (e.cause in counts) counts[e.cause] += 1;
  return counts;
}

const round = (n: number | undefined) => (n === undefined ? undefined : Math.round(n * 100) / 100);

/**
 * File one refusal: the reducer refused `typed` at a square whose solution is
 * `expected`. The press it belongs to is the latest one of that letter.
 */
export function recordRefusal(input: { typed: string; expected: string; next?: string; mode: RefusalEntry["mode"] }): RefusalEntry {
  const typed = input.typed.toUpperCase();
  const expected = input.expected.toUpperCase();
  const next = input.next?.toUpperCase();
  const index = presses.map((p) => p.letter).lastIndexOf(typed);
  const press = index >= 0 ? presses[index] : undefined;
  const before = index > 0 ? presses[index - 1] : undefined;
  const gapMs = press && before ? Math.round(press.at - before.at) : undefined;
  let cause = classifyRefusal({ typed, next, prev: before?.letter, gapMs });
  if (cause === "other" && areKeyNeighbours(typed, expected)) cause = "neighbour";

  const entry: RefusalEntry = {
    t: Date.now(), cause, typed, expected, next,
    prev: before?.letter, gapMs,
    source: press?.source, dx: round(press?.dx), dy: round(press?.dy),
    misses: misses || undefined,
    mode: input.mode,
  };
  misses = 0;
  try {
    localStorage.setItem(TYPING_LOG_KEY, JSON.stringify([...loadTypingLog(), entry].slice(-MAX_ENTRIES)));
  } catch {
    // A full or unavailable store loses the log, never the letter.
  }
  track(`letter_refused_${cause}`, { mode: entry.mode, gap_ms: gapMs, input: press?.source });
  return entry;
}

/** Test-only: forget the presses seen so far. */
export function __resetTypingLogForTests(): void {
  presses = [];
  misses = 0;
}
