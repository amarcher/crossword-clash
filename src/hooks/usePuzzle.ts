import { useReducer, useMemo, useCallback } from "react";
import type {
  Puzzle,
  CellState,
  CellCoord,
  Direction,
  PuzzleClue,
} from "../types/puzzle";
import {
  getWordCells,
  getClueForCell,
  getPrevCell,
  getNextWordStart,
  getPrevWordStart,
  getCompletedClues,
  getFilledClues,
  isBlack,
} from "../lib/gridUtils";

// --- State ---

export interface PuzzleState {
  puzzle: Puzzle | null;
  /** Map of "row,col" → CellState */
  playerCells: Record<string, CellState>;
  selectedCell: CellCoord | null;
  direction: Direction;
  /** Correct letters in the grid (not letters typed): `isComplete` is score === totalWhiteCells. */
  score: number;
  totalWhiteCells: number;
  /**
   * Solo Autocheck (src/lib/soloSettings.ts). On, INPUT_LETTER refuses a wrong
   * letter and a square counts as filled only when correct; off, any letter is
   * written as typed, a square with a letter counts as filled for the cursor
   * and the clue list (so nothing leaks which ones are wrong), and CHECK_CELLS
   * / REVEAL_CELL do the judging. Always on in a room. Set by SET_AUTOCHECK and
   * kept across LOAD_PUZZLE and RESET.
   */
  autocheck: boolean;
  /**
   * The last letter INPUT_LETTER refused under autocheck: the square it was
   * typed into and a counter that grows with every refusal, so a consumer can
   * tell a new refusal from the one it has already shown. The reducer is the
   * only judge of a letter — it sees the cursor as it stands when the action
   * is processed, where a wrapper reading `selectedCell` from its last render
   * would judge a second letter typed before that render against the first
   * letter's square (Andrew's T-then-Y into STY, 2026-11-01). Cleared by
   * LOAD_PUZZLE and RESET; never set while autocheck is off.
   */
  rejection: Rejection | null;
  /** Letters accepted with a `playerId`, oldest first; see `Claim`. */
  claims: Claim[];
  /**
   * The letters of the settled squares the cursor passed over on its way to
   * where it stands, in typing order: the rest of the word after the last
   * letter typed, then, when the cursor moved on to another word, that word's
   * squares before the first empty one. A solver who types a word straight
   * through types those letters too, and under autocheck each one used to be
   * judged against the square the cursor had skipped *to* — C-A-T with the A
   * already on the grid refused the A at the T (Andrew, 2026-11-10: "it
   * rejects a valid character typed quickly after a correct one"; it was also
   * the T-then-Y into STY of 2026-11-01). INPUT_LETTER consumes a wrong letter
   * that is on this list instead of refusing it; any deliberate cursor move
   * empties the list (see `puzzleReducer`). Empty while autocheck is off.
   */
  typedThrough: string[];
}

export interface Rejection {
  row: number;
  col: number;
  /** Upper-cased. */
  letter: string;
  seq: number;
  /** When it was refused (ms): a letter close behind it may be its word's next letter, see `TRAILING_LETTER_MS`. */
  at: number;
}

/**
 * A slip is rarely one key: aiming for M-E and hitting N, the E is already on
 * its way, and it used to be refused too, at the square still waiting for M:
 * a shake, a wrong letter and in a room a second penalty for a key pressed
 * correctly (Andrew's typing log, 2026-12-10: nine refusals of a letter that
 * was right for the next square, each within 0.4 s of a slip). A letter this
 * soon after a refusal at the same square that is the word's next open letter
 * is dropped without a word: nothing is placed and nothing is refused.
 */
export const TRAILING_LETTER_MS = 400;

/** The solution of the first square after (row, col) in its word that holds no correct letter. */
function nextOpenLetter(puzzle: Puzzle, cells: Record<string, CellState>, row: number, col: number, direction: Direction): string | null {
  const word = getWordCells(puzzle, row, col, direction);
  const here = word.findIndex((c) => c.row === row && c.col === col);
  for (const c of word.slice(here + 1)) {
    if (!cells[`${c.row},${c.col}`]?.correct) return puzzle.cells[c.row][c.col].solution;
  }
  return null;
}

/**
 * A letter the reducer accepted under a player's id, with the square it
 * landed on: the shared-grid room sends these to the server (MultiplayerContext)
 * instead of judging the square before dispatch, so a burst of letters is
 * judged square by square. Append-only for the puzzle's life; `seq` restarts
 * with LOAD_PUZZLE / RESET.
 */
export interface Claim {
  row: number;
  col: number;
  /** Upper-cased. */
  letter: string;
  playerId: string;
  seq: number;
}

export const initialState: PuzzleState = {
  puzzle: null,
  playerCells: {},
  selectedCell: null,
  direction: "across",
  score: 0,
  totalWhiteCells: 0,
  autocheck: true,
  rejection: null,
  claims: [],
  typedThrough: [],
};

// --- Actions ---

export type PuzzleAction =
  | { type: "LOAD_PUZZLE"; puzzle: Puzzle }
  | { type: "RESET" }
  | { type: "SELECT_CELL"; row: number; col: number }
  | { type: "TOGGLE_DIRECTION" }
  | { type: "SET_DIRECTION"; direction: Direction }
  | { type: "INPUT_LETTER"; letter: string; playerId?: string; at?: number }
  | { type: "DELETE_LETTER" }
  | { type: "MOVE_SELECTION"; dr: number; dc: number }
  | { type: "NEXT_WORD" }
  | { type: "PREV_WORD" }
  | { type: "REMOTE_CELL_CLAIM"; row: number; col: number; letter: string; playerId: string; at?: number }
  | { type: "HYDRATE_CELLS"; cells: Record<string, CellState>; score: number }
  | { type: "ROLLBACK_CELL"; row: number; col: number; playerId: string }
  | { type: "SET_AUTOCHECK"; autocheck: boolean }
  /** Mark the wrong letters among `cells` (`checked: "wrong"`); correct and empty squares are left alone. */
  | { type: "CHECK_CELLS"; cells: CellCoord[] }
  /** Write the solution into one square and lock it (`revealed`). The cursor stays. */
  | { type: "REVEAL_CELL"; row: number; col: number; at?: number };

// --- Helpers ---

/**
 * Whether the cursor should skip the square at `key`: a correct letter under
 * autocheck (the only kind that exists then), any letter without it — a solver
 * typing freely must not learn which squares are wrong from where the cursor
 * lands.
 */
function occupied(cells: Record<string, CellState>, key: string, autocheck: boolean): boolean {
  const c = cells[key];
  // A square a check has judged wrong is known to need a letter.
  return autocheck ? !!c?.correct : !!c?.letter && c.checked !== "wrong";
}

/**
 * The direction the cursor should take at (row, col) when it wants `wanted`.
 * A square that belongs to only one word (common in older puzzles and in
 * British grids, never in standard American ones) has a single-cell "word" in
 * the other direction; landing there in that direction leaves a one-cell
 * highlight and no clue. Flip to the real word instead.
 */
function settleDirection(
  puzzle: Puzzle,
  row: number,
  col: number,
  wanted: Direction,
): Direction {
  const other: Direction = wanted === "across" ? "down" : "across";
  if (
    getWordCells(puzzle, row, col, wanted).length === 1 &&
    getWordCells(puzzle, row, col, other).length > 1
  ) {
    return other;
  }
  return wanted;
}

/**
 * After placing or skipping a letter at (row, col), advance the cursor:
 * 1. Skip to the next empty cell in the current word
 * 2. If the word is complete, jump to the first empty cell of the next word
 * Returns null if there's nowhere to advance (puzzle complete).
 */
function advanceCursor(
  puzzle: Puzzle,
  playerCells: Record<string, CellState>,
  row: number,
  col: number,
  direction: Direction,
  autocheck: boolean,
): { coord: CellCoord; direction: Direction; skipped: string[] } | null {
  // The letters of the settled squares passed over (see PuzzleState.typedThrough).
  const skipped: string[] = [];
  const pass = (c: CellCoord) => {
    const letter = playerCells[`${c.row},${c.col}`]?.letter;
    if (letter) skipped.push(letter);
  };

  // Walk forward through the current word, skipping filled cells
  const wordCells = getWordCells(puzzle, row, col, direction);
  const currentIdx = wordCells.findIndex((c) => c.row === row && c.col === col);
  for (let i = currentIdx + 1; i < wordCells.length; i++) {
    const c = wordCells[i];
    if (!occupied(playerCells, `${c.row},${c.col}`, autocheck)) {
      return { coord: c, direction, skipped };
    }
    pass(c);
  }

  // Current word is complete — find next word with empty cells
  const allClues = [...puzzle.clues].sort((a, b) => {
    if (a.direction !== b.direction) return a.direction === direction ? -1 : 1;
    return a.number - b.number;
  });
  const currentClue = getClueForCell(puzzle, row, col, direction);
  const startIdx = currentClue
    ? allClues.findIndex(
        (c) => c.direction === currentClue.direction && c.number === currentClue.number,
      )
    : -1;

  for (let offset = 1; offset <= allClues.length; offset++) {
    const clue = allClues[(startIdx + offset) % allClues.length];
    const cells = getWordCells(puzzle, clue.row, clue.col, clue.direction);
    const firstEmpty = cells.find((c) => !occupied(playerCells, `${c.row},${c.col}`, autocheck));
    if (firstEmpty) {
      // The new word's squares before the landing square are settled too.
      for (const c of cells) {
        if (c === firstEmpty) break;
        pass(c);
      }
      return {
        coord: firstEmpty,
        direction: settleDirection(puzzle, firstEmpty.row, firstEmpty.col, clue.direction),
        skipped,
      };
    }
  }

  // Without autocheck a full grid is still being edited (the solver may be
  // retyping an entry they doubt), so step along the word instead of freezing.
  if (!autocheck && currentIdx >= 0 && currentIdx + 1 < wordCells.length) {
    return { coord: wordCells[currentIdx + 1], direction, skipped: [] };
  }

  return null;
}

// --- Reducer ---

function countWhiteCells(puzzle: Puzzle): number {
  let count = 0;
  for (const row of puzzle.cells) {
    for (const cell of row) {
      if (cell.solution !== null) count++;
    }
  }
  return count;
}

/**
 * Actions that leave `typedThrough` standing: a typed letter (which maintains
 * it) and the room's writes to the grid, which are not the solver's doing.
 * Everything else is a deliberate move or a new grid, after which a letter
 * can no longer be one the solver was typing through.
 */
const KEEPS_TYPED_THROUGH: ReadonlySet<PuzzleAction["type"]> = new Set([
  "INPUT_LETTER",
  "REMOTE_CELL_CLAIM",
  "HYDRATE_CELLS",
  "ROLLBACK_CELL",
]);

export function puzzleReducer(state: PuzzleState, action: PuzzleAction): PuzzleState {
  const next = reduce(state, action);
  if (next.typedThrough.length > 0 && !KEEPS_TYPED_THROUGH.has(action.type)) {
    return { ...next, typedThrough: [] };
  }
  return next;
}

function reduce(state: PuzzleState, action: PuzzleAction): PuzzleState {
  switch (action.type) {
    case "LOAD_PUZZLE": {
      const puzzle = action.puzzle;
      // Select the first white cell
      let firstCell: CellCoord | null = null;
      for (let r = 0; r < puzzle.height && !firstCell; r++) {
        for (let c = 0; c < puzzle.width && !firstCell; c++) {
          if (!isBlack(puzzle, r, c)) {
            firstCell = { row: r, col: c };
          }
        }
      }
      return {
        ...state,
        puzzle,
        playerCells: {},
        selectedCell: firstCell,
        direction: firstCell
          ? settleDirection(puzzle, firstCell.row, firstCell.col, "across")
          : "across",
        score: 0,
        totalWhiteCells: countWhiteCells(puzzle),
        rejection: null,
        claims: [],
      };
    }

    case "RESET":
      // The setting outlives the puzzle; the grid does not.
      return { ...initialState, autocheck: state.autocheck };

    case "SET_AUTOCHECK":
      return state.autocheck === action.autocheck ? state : { ...state, autocheck: action.autocheck };

    case "SELECT_CELL": {
      if (!state.puzzle || isBlack(state.puzzle, action.row, action.col)) {
        return state;
      }
      // If clicking the already-selected cell, toggle direction (unless the
      // other direction is a single cell — then there is nothing to toggle to)
      if (
        state.selectedCell?.row === action.row &&
        state.selectedCell?.col === action.col
      ) {
        const flipped: Direction = state.direction === "across" ? "down" : "across";
        return {
          ...state,
          direction: settleDirection(state.puzzle, action.row, action.col, flipped),
        };
      }
      return {
        ...state,
        selectedCell: { row: action.row, col: action.col },
        direction: settleDirection(state.puzzle, action.row, action.col, state.direction),
      };
    }

    case "TOGGLE_DIRECTION": {
      const flipped: Direction = state.direction === "across" ? "down" : "across";
      if (!state.puzzle || !state.selectedCell) return { ...state, direction: flipped };
      return {
        ...state,
        direction: settleDirection(
          state.puzzle,
          state.selectedCell.row,
          state.selectedCell.col,
          flipped,
        ),
      };
    }

    case "SET_DIRECTION": {
      return { ...state, direction: action.direction };
    }

    case "INPUT_LETTER": {
      if (!state.puzzle || !state.selectedCell) return state;
      const { row, col } = state.selectedCell;
      const cell = state.puzzle.cells[row][col];
      if (cell.solution === null) return state;

      const key = `${row},${col}`;
      const letter = action.letter.toUpperCase();
      const existing = state.playerCells[key];

      // A settled square — correct under autocheck, or revealed — only moves
      // the cursor on. Without autocheck a correct letter is overwritable like
      // any other: refusing to change it would give its correctness away.
      if (existing?.correct && (state.autocheck || existing.revealed)) {
        const next = advanceCursor(state.puzzle, state.playerCells, row, col, state.direction, state.autocheck);
        return next
          ? { ...state, selectedCell: next.coord, direction: next.direction, typedThrough: state.autocheck ? next.skipped : [] }
          : state;
      }

      const correct = letter === cell.solution;
      if (!correct && state.autocheck) {
        // A letter of a settled square the cursor just passed over: the solver
        // is typing the word straight through. It is already on the grid, so
        // it is taken as typed (with any skipped letters before it) and
        // nothing is refused.
        const through = state.typedThrough.indexOf(letter);
        if (through >= 0) {
          return { ...state, typedThrough: state.typedThrough.slice(through + 1) };
        }
        // The letter that was following a slip: see TRAILING_LETTER_MS.
        const now = action.at ?? Date.now();
        const last = state.rejection;
        if (
          last && last.row === row && last.col === col &&
          now - last.at >= 0 && now - last.at < TRAILING_LETTER_MS &&
          letter !== last.letter &&
          letter === nextOpenLetter(state.puzzle, state.playerCells, row, col, state.direction)
        ) {
          return state;
        }
        // Incorrect letter — refuse it (nothing is placed, the cursor stays)
        // and record the refusal for the flash and the wrong-letter count.
        return {
          ...state,
          rejection: { row, col, letter, seq: (state.rejection?.seq ?? 0) + 1, at: now },
        };
      }

      // Place the letter and advance. `at` records when, for the spoiler-free
      // share block's pace colours (callers may pass a clock). A fresh
      // CellState drops any `checked` mark the square carried.
      const newCells = {
        ...state.playerCells,
        [key]: { letter, correct, playerId: action.playerId, at: action.at ?? Date.now() },
      };
      const newScore = state.score - (existing?.correct ? 1 : 0) + (correct ? 1 : 0);
      const next = advanceCursor(state.puzzle, newCells, row, col, state.direction, state.autocheck);
      // A letter tagged with a player is a claim the room may send on, with
      // the square it landed on — the one place that square is known for sure.
      const claims = action.playerId
        ? [...state.claims, { row, col, letter, playerId: action.playerId, seq: (state.claims[state.claims.length - 1]?.seq ?? 0) + 1 }]
        : state.claims;
      // A letter that fits the cursor's square and also heads the list may be
      // either (the middle L of ALL was skipped, the L typed lands on the
      // third square), so the list stands and the next L is still taken.
      const carried = state.autocheck && state.typedThrough[0] === letter ? state.typedThrough : [];
      return {
        ...state,
        playerCells: newCells,
        score: newScore,
        selectedCell: next?.coord ?? state.selectedCell,
        direction: next?.direction ?? state.direction,
        claims,
        typedThrough: state.autocheck ? [...carried, ...(next?.skipped ?? [])] : [],
      };
    }

    case "DELETE_LETTER": {
      if (!state.puzzle || !state.selectedCell) return state;
      const { row, col } = state.selectedCell;
      const key = `${row},${col}`;
      const current = state.playerCells[key];

      // If current cell has a letter, delete it (a revealed square is locked:
      // treat it as empty and step back). Only a correct letter was counted.
      if (current && !current.revealed) {
        const newCells = { ...state.playerCells };
        delete newCells[key];
        return {
          ...state,
          playerCells: newCells,
          score: state.score - (current.correct ? 1 : 0),
        };
      }

      // Otherwise, move back and delete that cell
      const prev = getPrevCell(state.puzzle, row, col, state.direction);
      if (prev) {
        const prevKey = `${prev.row},${prev.col}`;
        const prevState = state.playerCells[prevKey];
        if (prevState && !prevState.revealed) {
          const newCells = { ...state.playerCells };
          delete newCells[prevKey];
          return {
            ...state,
            playerCells: newCells,
            score: state.score - (prevState.correct ? 1 : 0),
            selectedCell: prev,
          };
        }
        return { ...state, selectedCell: prev };
      }
      return state;
    }

    case "MOVE_SELECTION": {
      if (!state.puzzle || !state.selectedCell) return state;
      if (action.dr === 0 && action.dc === 0) return state;
      const { puzzle } = state;
      // Walk in the arrow's direction, skipping over black squares, until a
      // white cell; the grid edge is a stop (no wrap).
      let nr = state.selectedCell.row + action.dr;
      let nc = state.selectedCell.col + action.dc;
      while (nr >= 0 && nr < puzzle.height && nc >= 0 && nc < puzzle.width) {
        if (!isBlack(puzzle, nr, nc)) break;
        nr += action.dr;
        nc += action.dc;
      }
      if (nr < 0 || nr >= puzzle.height || nc < 0 || nc >= puzzle.width) {
        return state;
      }

      // Direction follows the arrow, unless that word is a single cell
      const wanted: Direction = action.dr !== 0 ? "down" : "across";

      return {
        ...state,
        selectedCell: { row: nr, col: nc },
        direction: settleDirection(puzzle, nr, nc, wanted),
      };
    }

    case "NEXT_WORD": {
      if (!state.puzzle || !state.selectedCell) return state;
      const completed = (state.autocheck ? getCompletedClues : getFilledClues)(state.puzzle, state.playerCells);
      const { coord, direction } = getNextWordStart(
        state.puzzle,
        state.selectedCell.row,
        state.selectedCell.col,
        state.direction,
        completed,
      );
      return { ...state, selectedCell: coord, direction };
    }

    case "PREV_WORD": {
      if (!state.puzzle || !state.selectedCell) return state;
      const completed = (state.autocheck ? getCompletedClues : getFilledClues)(state.puzzle, state.playerCells);
      const { coord, direction } = getPrevWordStart(
        state.puzzle,
        state.selectedCell.row,
        state.selectedCell.col,
        state.direction,
        completed,
      );
      return { ...state, selectedCell: coord, direction };
    }

    case "REMOTE_CELL_CLAIM": {
      if (!state.puzzle) return state;
      const key = `${action.row},${action.col}`;
      // Already filled locally — ignore
      if (state.playerCells[key]?.correct) return state;
      const newCells = {
        ...state.playerCells,
        [key]: { letter: action.letter, correct: true, playerId: action.playerId, at: action.at ?? Date.now() },
      };
      return {
        ...state,
        playerCells: newCells,
        score: state.score + 1,
      };
    }

    case "HYDRATE_CELLS": {
      // A cell read back without its time (claimed before the server kept
      // them) keeps the one this device stamped when it saw the claim.
      const cells: Record<string, CellState> = {};
      for (const [key, cell] of Object.entries(action.cells)) {
        const local = state.playerCells[key];
        cells[key] = cell.at === undefined && local?.at !== undefined && local.letter === cell.letter ? { ...cell, at: local.at } : cell;
      }
      return {
        ...state,
        playerCells: cells,
        score: action.score,
      };
    }

    case "ROLLBACK_CELL": {
      const key = `${action.row},${action.col}`;
      const existing = state.playerCells[key];
      // Only rollback if it was our optimistic write
      if (!existing || existing.playerId !== action.playerId) return state;
      const newCells = { ...state.playerCells };
      delete newCells[key];
      return {
        ...state,
        playerCells: newCells,
        score: state.score - 1,
      };
    }

    case "CHECK_CELLS": {
      if (!state.puzzle) return state;
      let newCells: Record<string, CellState> | null = null;
      let firstWrong: CellCoord | null = null;
      for (const { row, col } of action.cells) {
        const key = `${row},${col}`;
        const c = state.playerCells[key];
        if (!c?.letter || c.correct || c.checked === "wrong") continue;
        newCells ??= { ...state.playerCells };
        newCells[key] = { ...c, checked: "wrong" };
        firstWrong ??= { row, col };
      }
      if (!newCells) return state;
      // The cursor lands on the first square just marked, unless it is already
      // on one, so the solver can retype at once (and the keyboard stays put).
      const sel = state.selectedCell;
      const onWrong = sel && newCells[`${sel.row},${sel.col}`]?.checked === "wrong";
      return onWrong || !firstWrong
        ? { ...state, playerCells: newCells }
        : {
            ...state,
            playerCells: newCells,
            selectedCell: firstWrong,
            direction: settleDirection(state.puzzle, firstWrong.row, firstWrong.col, state.direction),
          };
    }

    case "REVEAL_CELL": {
      if (!state.puzzle) return state;
      const cell = state.puzzle.cells[action.row]?.[action.col];
      if (!cell || cell.solution === null) return state;
      const key = `${action.row},${action.col}`;
      const existing = state.playerCells[key];
      if (existing?.revealed) return state;
      const newCells = {
        ...state.playerCells,
        [key]: { letter: cell.solution, correct: true, revealed: true, playerId: existing?.playerId, at: action.at ?? Date.now() },
      };
      return {
        ...state,
        playerCells: newCells,
        score: state.score + (existing?.correct ? 0 : 1),
      };
    }

    default:
      return state;
  }
}

// --- Hook ---

export function usePuzzle() {
  const [state, dispatch] = useReducer(puzzleReducer, initialState);

  const highlightedCells = useMemo(() => {
    if (!state.puzzle || !state.selectedCell) return new Set<string>();
    const cells = getWordCells(
      state.puzzle,
      state.selectedCell.row,
      state.selectedCell.col,
      state.direction,
    );
    return new Set(cells.map((c) => `${c.row},${c.col}`));
  }, [state.puzzle, state.selectedCell, state.direction]);

  const activeClue = useMemo((): PuzzleClue | null => {
    if (!state.puzzle || !state.selectedCell) return null;
    return getClueForCell(
      state.puzzle,
      state.selectedCell.row,
      state.selectedCell.col,
      state.direction,
    );
  }, [state.puzzle, state.selectedCell, state.direction]);

  const isComplete = state.totalWhiteCells > 0 && state.score === state.totalWhiteCells;

  const loadPuzzle = useCallback(
    (puzzle: Puzzle) => dispatch({ type: "LOAD_PUZZLE", puzzle }),
    [],
  );
  const selectCell = useCallback(
    (row: number, col: number) => dispatch({ type: "SELECT_CELL", row, col }),
    [],
  );
  const toggleDirection = useCallback(
    () => dispatch({ type: "TOGGLE_DIRECTION" }),
    [],
  );
  const setDirection = useCallback(
    (direction: Direction) => dispatch({ type: "SET_DIRECTION", direction }),
    [],
  );
  const inputLetter = useCallback(
    (letter: string, playerId?: string) =>
      dispatch({ type: "INPUT_LETTER", letter, playerId }),
    [],
  );
  const deleteLetter = useCallback(
    () => dispatch({ type: "DELETE_LETTER" }),
    [],
  );
  const moveSelection = useCallback(
    (dr: number, dc: number) => dispatch({ type: "MOVE_SELECTION", dr, dc }),
    [],
  );
  const nextWord = useCallback(() => dispatch({ type: "NEXT_WORD" }), []);
  const prevWord = useCallback(() => dispatch({ type: "PREV_WORD" }), []);
  const reset = useCallback(() => dispatch({ type: "RESET" }), []);
  const setAutocheck = useCallback(
    (autocheck: boolean) => dispatch({ type: "SET_AUTOCHECK", autocheck }),
    [],
  );
  const checkCells = useCallback(
    (cells: CellCoord[]) => dispatch({ type: "CHECK_CELLS", cells }),
    [],
  );
  const revealCell = useCallback(
    (row: number, col: number) => dispatch({ type: "REVEAL_CELL", row, col }),
    [],
  );

  return {
    ...state,
    dispatch,
    highlightedCells,
    activeClue,
    isComplete,
    loadPuzzle,
    selectCell,
    toggleDirection,
    setDirection,
    inputLetter,
    deleteLetter,
    moveSelection,
    nextWord,
    prevWord,
    reset,
    setAutocheck,
    checkCells,
    revealCell,
  };
}
