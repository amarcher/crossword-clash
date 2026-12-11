import { describe, it, expect } from "vitest";
import { puzzleReducer, initialState, TRAILING_LETTER_MS } from "./usePuzzle";
import type { PuzzleState } from "./usePuzzle";
import type { Puzzle } from "../types/puzzle";

function makeTestPuzzle(): Puzzle {
  return {
    title: "Test",
    author: "Test",
    width: 3,
    height: 3,
    cells: [
      [
        { row: 0, col: 0, solution: "C", number: 1 },
        { row: 0, col: 1, solution: "A" },
        { row: 0, col: 2, solution: "T", number: 2 },
      ],
      [
        { row: 1, col: 0, solution: "A" },
        { row: 1, col: 1, solution: null },
        { row: 1, col: 2, solution: "O" },
      ],
      [
        { row: 2, col: 0, solution: "B", number: 3 },
        { row: 2, col: 1, solution: "E" },
        { row: 2, col: 2, solution: "T" },
      ],
    ],
    clues: [
      { direction: "across", number: 1, text: "Feline", row: 0, col: 0, length: 3, answer: "CAT" },
      { direction: "across", number: 3, text: "Wager", row: 2, col: 0, length: 3, answer: "BET" },
      { direction: "down", number: 1, text: "Taxi", row: 0, col: 0, length: 3, answer: "CAB" },
      { direction: "down", number: 2, text: "Digit", row: 0, col: 2, length: 3, answer: "TOT" },
    ],
  };
}

function loadedState(): PuzzleState {
  return puzzleReducer(initialState, {
    type: "LOAD_PUZZLE",
    puzzle: makeTestPuzzle(),
  });
}

describe("puzzleReducer", () => {
  describe("LOAD_PUZZLE", () => {
    it("sets puzzle and selects first white cell", () => {
      const state = loadedState();
      expect(state.puzzle).not.toBeNull();
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
      expect(state.direction).toBe("across");
      expect(state.score).toBe(0);
      expect(state.totalWhiteCells).toBe(8);
    });
  });

  describe("RESET", () => {
    it("returns to initial state", () => {
      const state = puzzleReducer(loadedState(), { type: "RESET" });
      expect(state.puzzle).toBeNull();
      expect(state.selectedCell).toBeNull();
    });
  });

  describe("SELECT_CELL", () => {
    it("selects a white cell", () => {
      const state = puzzleReducer(loadedState(), {
        type: "SELECT_CELL",
        row: 2,
        col: 1,
      });
      expect(state.selectedCell).toEqual({ row: 2, col: 1 });
    });

    it("ignores black cells", () => {
      const before = loadedState();
      const state = puzzleReducer(before, {
        type: "SELECT_CELL",
        row: 1,
        col: 1,
      });
      expect(state.selectedCell).toEqual(before.selectedCell);
    });

    it("toggles direction when clicking same cell", () => {
      const state = puzzleReducer(loadedState(), {
        type: "SELECT_CELL",
        row: 0,
        col: 0,
      });
      expect(state.direction).toBe("down");
    });

    it("keeps the direction when both words through the cell are real", () => {
      const state = puzzleReducer(loadedState(), { type: "SELECT_CELL", row: 0, col: 1 });
      expect(state.direction).toBe("across");
    });

    it("flips to the other direction on a square that belongs to one word only", () => {
      // (1,0) sits in 1-Down (CAB) but its across "word" is the single cell
      const state = puzzleReducer(loadedState(), { type: "SELECT_CELL", row: 1, col: 0 });
      expect(state.selectedCell).toEqual({ row: 1, col: 0 });
      expect(state.direction).toBe("down");
    });

    it("does not toggle onto a single-cell word when clicking the same cell", () => {
      let state = puzzleReducer(loadedState(), { type: "SELECT_CELL", row: 1, col: 0 });
      expect(state.direction).toBe("down");
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 1, col: 0 });
      expect(state.direction).toBe("down");
    });
  });

  describe("INPUT_LETTER", () => {
    it("places correct letter and advances cursor", () => {
      const state = puzzleReducer(loadedState(), {
        type: "INPUT_LETTER",
        letter: "c",
        at: 1234,
      });
      expect(state.playerCells["0,0"]).toEqual({
        letter: "C",
        correct: true,
        playerId: undefined,
        at: 1234,
      });
      expect(state.score).toBe(1);
      expect(state.selectedCell).toEqual({ row: 0, col: 1 });
    });

    it("refuses an incorrect letter and records the refusal against the cursor square", () => {
      const before = loadedState();
      const state = puzzleReducer(before, {
        type: "INPUT_LETTER",
        letter: "z",
      });
      expect(state.playerCells["0,0"]).toBeUndefined();
      expect(state.score).toBe(0);
      expect(state.selectedCell).toEqual(before.selectedCell);
      expect(state.rejection).toMatchObject({ row: 0, col: 0, letter: "Z", seq: 1 });
    });

    it("drops the letter that was following a slip: right for the next square, close behind the refusal, never refused itself", () => {
      // CAT across the top row: aiming for C-A, the solver hits X, and the A is already on its way.
      const type = (s: PuzzleState, letter: string, at: number) => puzzleReducer(s, { type: "INPUT_LETTER", letter, at });
      const slipped = type(loadedState(), "x", 1000);
      expect(slipped.rejection?.seq).toBe(1);
      const trailing = type(slipped, "a", 1000 + TRAILING_LETTER_MS - 1);
      expect(trailing).toBe(slipped);
      // Then the word as meant.
      const fixed = type(type(trailing, "c", 3000), "a", 3200);
      expect(fixed.playerCells["0,0"]?.letter).toBe("C");
      expect(fixed.playerCells["0,1"]?.letter).toBe("A");
      expect(fixed.rejection?.seq).toBe(1);
      // Too late, it is a wrong letter like any other; so is any letter that is not the next one.
      expect(type(slipped, "a", 1000 + TRAILING_LETTER_MS).rejection?.seq).toBe(2);
      expect(type(slipped, "t", 1100).rejection?.seq).toBe(2);
      // Only after a refusal at this square: a lone early letter is still refused.
      expect(type(loadedState(), "a", 1000).rejection?.seq).toBe(1);
    });

    it("numbers refusals so a consumer can tell a new one from the last shown; the record is per puzzle", () => {
      // The second refusal lands on the same square with the same letter: only
      // `seq` tells it apart. A correct letter in between leaves the record be.
      let state = puzzleReducer(loadedState(), { type: "INPUT_LETTER", letter: "z" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      expect(state.rejection?.seq).toBe(1);
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "z" });
      expect(state.rejection).toMatchObject({ row: 0, col: 1, letter: "Z", seq: 2 });
      expect(puzzleReducer(state, { type: "RESET" }).rejection).toBeNull();
      expect(puzzleReducer(state, { type: "LOAD_PUZZLE", puzzle: state.puzzle! }).rejection).toBeNull();
    });

    it("judges a burst of letters against the cursor as it advances, each on its own square", () => {
      // The race the record exists for: letters processed back to back, with no
      // render in between, each compared with the square the previous one
      // moved the cursor to — never with the square the previous one filled.
      let state = loadedState();
      for (const letter of "ca") state = puzzleReducer(state, { type: "INPUT_LETTER", letter });
      expect(state.playerCells["0,0"]?.letter).toBe("C");
      expect(state.playerCells["0,1"]?.letter).toBe("A");
      expect(state.rejection).toBeNull();
    });

    it("a settled square only moves the cursor on — no refusal whatever the letter", () => {
      let state = puzzleReducer(loadedState(), { type: "INPUT_LETTER", letter: "c" });
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "z" });
      expect(state.rejection).toBeNull();
      expect(state.selectedCell).toEqual({ row: 0, col: 1 });
    });

    it("stores playerId when provided", () => {
      const state = puzzleReducer(loadedState(), {
        type: "INPUT_LETTER",
        letter: "c",
        playerId: "player-1",
      });
      expect(state.playerCells["0,0"]?.playerId).toBe("player-1");
    });

    it("skips already-filled cells and advances", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      // Now cursor is at (0,1), go back to (0,0)
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      // Try to type again on already-filled cell
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      expect(state.selectedCell).toEqual({ row: 0, col: 1 });
      expect(state.score).toBe(1); // score didn't increase
    });

    it("auto-advances to next word when completing last cell of a word", () => {
      let state = loadedState();
      // Place cursor at last cell of 1-Across (T at 0,2)
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 2 });
      // Type T (correct for (0,2)) — completes 1-Across
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "t" });
      // Should jump to next word's first empty cell (3-Across starts at (2,0))
      expect(state.selectedCell).toEqual({ row: 2, col: 0 });
      expect(state.score).toBe(1);
    });

    it("skips filled cells when auto-advancing within a word", () => {
      let state = loadedState();
      // Fill (0,1) = A in 1-Across
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 1 });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a" });
      expect(state.score).toBe(1);
      // Now place C at (0,0)
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      // Should skip (0,1) (already filled) and land on (0,2)
      expect(state.selectedCell).toEqual({ row: 0, col: 2 });
      expect(state.score).toBe(2);
    });

    it("switches direction when all same-direction words are complete", () => {
      let state = loadedState();
      // Fill all of 1-Across: C, A, T
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "t" });
      // After completing 1-Across, cursor jumps to 3-Across
      expect(state.selectedCell).toEqual({ row: 2, col: 0 });
      expect(state.direction).toBe("across");
      // Fill all of 3-Across: B, E, T
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "b" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "e" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "t" });
      // All across words complete — should jump to a down clue
      expect(state.direction).toBe("down");
    });

    it("stays on last cell when puzzle is fully complete", () => {
      let state = loadedState();
      // Fill entire puzzle: CAT row, then BET row fills remaining down cells too
      // 1-Across: C, A, T
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "t" });
      // Jumped to 3-Across: B, E, T
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "b" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "e" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "t" });
      // Now down clues — only unfilled cell is (1,0)=A and (1,2)=O
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "o" });
      // All 8 white cells filled — cursor should stay where it is
      expect(state.score).toBe(8);
      const lastCell = state.selectedCell;
      // Try to input on a filled cell — cursor should not change
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "x" });
      expect(state.selectedCell).toEqual(lastCell);
    });
  });

  describe("DELETE_LETTER", () => {
    it("deletes letter at current cell", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      // Cursor is now at (0,1), go back
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      state = puzzleReducer(state, { type: "DELETE_LETTER" });
      expect(state.playerCells["0,0"]).toBeUndefined();
      expect(state.score).toBe(0);
    });
  });

  describe("REMOTE_CELL_CLAIM", () => {
    it("places a remote player's letter", () => {
      const state = puzzleReducer(loadedState(), {
        type: "REMOTE_CELL_CLAIM",
        row: 2,
        col: 0,
        letter: "B",
        playerId: "remote-player",
        at: 5000,
      });
      expect(state.playerCells["2,0"]).toEqual({
        letter: "B",
        correct: true,
        playerId: "remote-player",
        at: 5000,
      });
      expect(state.score).toBe(1);
    });

    it("ignores if cell already filled", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c" });
      const before = state;
      state = puzzleReducer(state, {
        type: "REMOTE_CELL_CLAIM",
        row: 0,
        col: 0,
        letter: "C",
        playerId: "remote-player",
      });
      expect(state.playerCells["0,0"]).toEqual(before.playerCells["0,0"]);
      expect(state.score).toBe(before.score);
    });
  });

  describe("HYDRATE_CELLS", () => {
    it("keeps the time this device stamped on a claim the server row has no time for, and takes the server's when it has one", () => {
      const seen = puzzleReducer(loadedState(), { type: "REMOTE_CELL_CLAIM", row: 0, col: 0, letter: "A", playerId: "p2", at: 111 });
      const fromServer = (at?: number) => ({ "0,0": { letter: "A", correct: true, playerId: "p2", ...(at === undefined ? {} : { at }) } });
      expect(puzzleReducer(seen, { type: "HYDRATE_CELLS", cells: fromServer(), score: 1 }).playerCells["0,0"].at).toBe(111);
      expect(puzzleReducer(seen, { type: "HYDRATE_CELLS", cells: fromServer(222), score: 1 }).playerCells["0,0"].at).toBe(222);
    });

    it("bulk-loads cells and score", () => {
      const cells = {
        "0,0": { letter: "C", correct: true, playerId: "p1" },
        "0,1": { letter: "A", correct: true, playerId: "p2" },
      };
      const state = puzzleReducer(loadedState(), {
        type: "HYDRATE_CELLS",
        cells,
        score: 2,
      });
      expect(state.playerCells).toEqual(cells);
      expect(state.score).toBe(2);
    });
  });

  describe("ROLLBACK_CELL", () => {
    it("removes an optimistic cell claim", () => {
      let state = loadedState();
      state = puzzleReducer(state, {
        type: "INPUT_LETTER",
        letter: "c",
        playerId: "my-id",
      });
      expect(state.playerCells["0,0"]).toBeDefined();

      state = puzzleReducer(state, {
        type: "ROLLBACK_CELL",
        row: 0,
        col: 0,
        playerId: "my-id",
      });
      expect(state.playerCells["0,0"]).toBeUndefined();
      expect(state.score).toBe(0);
    });

    it("does not rollback if playerId doesn't match", () => {
      let state = loadedState();
      state = puzzleReducer(state, {
        type: "INPUT_LETTER",
        letter: "c",
        playerId: "my-id",
      });

      state = puzzleReducer(state, {
        type: "ROLLBACK_CELL",
        row: 0,
        col: 0,
        playerId: "other-id",
      });
      expect(state.playerCells["0,0"]).toBeDefined();
      expect(state.score).toBe(1);
    });

    it("race-loss recovery: cursor restores and rollback no-ops cleanly", () => {
      // Scenario per ITEM-026: B types correct letter, A's broadcast wins,
      // B's claim returns false. useMultiplayer issues:
      //   ROLLBACK_CELL (no-op because cell now belongs to A) +
      //   SELECT_CELL (cursor returns to contested cell).
      // hydrate() then reconciles via REMOTE_CELL_CLAIM-equivalent state.
      let state = loadedState();
      // B's optimistic write (cursor advances to (0,1))
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c", playerId: "B" });
      expect(state.selectedCell).toEqual({ row: 0, col: 1 });

      // A's broadcast arrives FIRST: REMOTE_CELL_CLAIM no-ops because
      // cell is already correct=true (B's optimistic write).
      state = puzzleReducer(state, {
        type: "REMOTE_CELL_CLAIM",
        row: 0,
        col: 0,
        letter: "C",
        playerId: "A",
      });
      // Cell still shows B's claim (will be reconciled by hydrate IRL).
      expect(state.playerCells["0,0"]?.playerId).toBe("B");

      // useMultiplayer dispatches rollback when claim_cell returns false.
      // Rollback removes B's cell because playerId B still matches.
      state = puzzleReducer(state, {
        type: "ROLLBACK_CELL",
        row: 0,
        col: 0,
        playerId: "B",
      });
      expect(state.playerCells["0,0"]).toBeUndefined();
      expect(state.score).toBe(0);

      // Cursor restore (the new dispatch added in this item).
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
    });
  });

  describe("TOGGLE_DIRECTION", () => {
    it("stays put on a square that belongs to one word only", () => {
      let state = puzzleReducer(loadedState(), { type: "SELECT_CELL", row: 1, col: 2 });
      expect(state.direction).toBe("down");
      state = puzzleReducer(state, { type: "TOGGLE_DIRECTION" });
      expect(state.direction).toBe("down");
    });

    it("switches from across to down", () => {
      const state = puzzleReducer(loadedState(), { type: "TOGGLE_DIRECTION" });
      expect(state.direction).toBe("down");
    });

    it("switches from down to across", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "TOGGLE_DIRECTION" });
      state = puzzleReducer(state, { type: "TOGGLE_DIRECTION" });
      expect(state.direction).toBe("across");
    });
  });

  describe("SET_DIRECTION", () => {
    it("sets direction to down", () => {
      const state = puzzleReducer(loadedState(), {
        type: "SET_DIRECTION",
        direction: "down",
      });
      expect(state.direction).toBe("down");
    });

    it("sets direction to across", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "SET_DIRECTION", direction: "down" });
      state = puzzleReducer(state, { type: "SET_DIRECTION", direction: "across" });
      expect(state.direction).toBe("across");
    });
  });

  describe("NEXT_WORD", () => {
    it("advances to the next word start", () => {
      // Starting at 1-Across (0,0), next across is 3-Across (2,0)
      const state = puzzleReducer(loadedState(), { type: "NEXT_WORD" });
      expect(state.selectedCell).toEqual({ row: 2, col: 0 });
      expect(state.direction).toBe("across");
    });

    it("wraps direction at end of clue list", () => {
      let state = loadedState();
      // Move to 3-Across (2,0)
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 2, col: 0 });
      // Next should wrap to first down clue
      state = puzzleReducer(state, { type: "NEXT_WORD" });
      expect(state.direction).toBe("down");
    });

    it("skips completed clues", () => {
      // Complete 3-Across (BET) so NEXT_WORD from 1-Across should skip it
      let state = loadedState();
      // Fill in BET at row 2
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 2, col: 0 });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "B" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "E" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "T" });
      // Go back to 1-Across
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
      state = puzzleReducer(state, { type: "SET_DIRECTION", direction: "across" });
      // NEXT_WORD should skip 3-Across and go to a down clue
      state = puzzleReducer(state, { type: "NEXT_WORD" });
      expect(state.direction).toBe("down");
    });
  });

  describe("PREV_WORD", () => {
    it("goes to the previous word start", () => {
      let state = loadedState();
      // Move to 3-Across (2,0)
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 2, col: 0 });
      // Prev should go to 1-Across (0,0)
      state = puzzleReducer(state, { type: "PREV_WORD" });
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
      expect(state.direction).toBe("across");
    });

    it("wraps direction at start of clue list", () => {
      // At 1-Across (0,0), prev should wrap to last down clue
      const state = puzzleReducer(loadedState(), { type: "PREV_WORD" });
      expect(state.direction).toBe("down");
    });

    it("skips completed clues", () => {
      // Complete 1-Across (CAT) so PREV_WORD from 3-Across should skip it
      let state = loadedState();
      // Fill in CAT at row 0
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "C" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "A" });
      state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "T" });
      // Go to 3-Across
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 2, col: 0 });
      state = puzzleReducer(state, { type: "SET_DIRECTION", direction: "across" });
      // PREV_WORD should skip 1-Across and go to a down clue
      state = puzzleReducer(state, { type: "PREV_WORD" });
      expect(state.direction).toBe("down");
    });
  });

  describe("MOVE_SELECTION", () => {
    it("moves cursor down", () => {
      const state = puzzleReducer(loadedState(), {
        type: "MOVE_SELECTION",
        dr: 1,
        dc: 0,
      });
      expect(state.selectedCell).toEqual({ row: 1, col: 0 });
      expect(state.direction).toBe("down");
    });

    it("moves cursor right and sets direction across", () => {
      let state = puzzleReducer(loadedState(), { type: "TOGGLE_DIRECTION" });
      expect(state.direction).toBe("down");
      state = puzzleReducer(state, { type: "MOVE_SELECTION", dr: 0, dc: 1 });
      expect(state.selectedCell).toEqual({ row: 0, col: 1 });
      expect(state.direction).toBe("across");
    });

    it("skips over black cells to the next white cell", () => {
      let state = loadedState();
      state = puzzleReducer(state, { type: "SELECT_CELL", row: 1, col: 0 });
      state = puzzleReducer(state, { type: "MOVE_SELECTION", dr: 0, dc: 1 });
      // (1,1) is black: land on (1,2). Its across word is the single cell, so
      // the cursor settles on 2-Down, the only word through it.
      expect(state.selectedCell).toEqual({ row: 1, col: 2 });
      expect(state.direction).toBe("down");
    });

    it("skips several black cells in a row", () => {
      const puzzle: Puzzle = {
        title: "Wide",
        author: "Test",
        width: 4,
        height: 1,
        cells: [
          [
            { row: 0, col: 0, solution: "A", number: 1 },
            { row: 0, col: 1, solution: null },
            { row: 0, col: 2, solution: null },
            { row: 0, col: 3, solution: "B", number: 2 },
          ],
        ],
        clues: [],
      };
      let state = puzzleReducer(initialState, { type: "LOAD_PUZZLE", puzzle });
      state = puzzleReducer(state, { type: "MOVE_SELECTION", dr: 0, dc: 1 });
      expect(state.selectedCell).toEqual({ row: 0, col: 3 });
      state = puzzleReducer(state, { type: "MOVE_SELECTION", dr: 0, dc: -1 });
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
    });

    it("stops at the grid edge when only black cells remain", () => {
      const puzzle: Puzzle = {
        title: "Edge",
        author: "Test",
        width: 3,
        height: 1,
        cells: [
          [
            { row: 0, col: 0, solution: "A", number: 1 },
            { row: 0, col: 1, solution: null },
            { row: 0, col: 2, solution: null },
          ],
        ],
        clues: [],
      };
      const loaded = puzzleReducer(initialState, { type: "LOAD_PUZZLE", puzzle });
      const state = puzzleReducer(loaded, { type: "MOVE_SELECTION", dr: 0, dc: 1 });
      expect(state).toBe(loaded);
    });

    it("does not move out of bounds", () => {
      const state = puzzleReducer(loadedState(), {
        type: "MOVE_SELECTION",
        dr: -1,
        dc: 0,
      });
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
    });
  });

  describe("LOAD_PUZZLE direction", () => {
    it("starts down when the first white cell has no across word", () => {
      const puzzle: Puzzle = {
        title: "Tall",
        author: "Test",
        width: 2,
        height: 2,
        cells: [
          [
            { row: 0, col: 0, solution: "A", number: 1 },
            { row: 0, col: 1, solution: null },
          ],
          [
            { row: 1, col: 0, solution: "B" },
            { row: 1, col: 1, solution: "C", number: 2 },
          ],
        ],
        clues: [],
      };
      const state = puzzleReducer(initialState, { type: "LOAD_PUZZLE", puzzle });
      expect(state.selectedCell).toEqual({ row: 0, col: 0 });
      expect(state.direction).toBe("down");
    });
  });
});

// Solo "Autocheck" off (src/lib/soloSettings.ts): letters are written as
// typed, nothing is refused, and CHECK_CELLS / REVEAL_CELL do the judging.
describe("puzzleReducer without autocheck", () => {
  function freeState(): PuzzleState {
    return puzzleReducer(loadedState(), { type: "SET_AUTOCHECK", autocheck: false });
  }
  const type = (state: PuzzleState, letters: string) =>
    [...letters].reduce((s, letter) => puzzleReducer(s, { type: "INPUT_LETTER", letter, at: 1 }), state);

  it("records no refusal: a wrong letter is written, not judged", () => {
    const state = puzzleReducer(freeState(), { type: "INPUT_LETTER", letter: "z" });
    expect(state.playerCells["0,0"]?.letter).toBe("Z");
    expect(state.rejection).toBeNull();
  });

  it("writes a wrong letter as typed, advances past it, and does not count it", () => {
    const state = type(freeState(), "x");
    expect(state.playerCells["0,0"]).toMatchObject({ letter: "X", correct: false });
    expect(state.selectedCell).toEqual({ row: 0, col: 1 });
    expect(state.score).toBe(0);
  });

  it("overwrites any letter, right or wrong, keeping the score to the correct ones", () => {
    let state = type(freeState(), "c");
    expect(state.score).toBe(1);
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = type(state, "x");
    expect(state.playerCells["0,0"]).toMatchObject({ letter: "X", correct: false });
    expect(state.score).toBe(0);
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = type(state, "c");
    expect(state.playerCells["0,0"]).toMatchObject({ letter: "C", correct: true });
    expect(state.score).toBe(1);
  });

  it("treats any letter as filled for the cursor and the word list, so nothing leaks which are wrong", () => {
    // CAT with a wrong middle letter: the cursor still moves on to the next word.
    let state = type(freeState(), "cxt");
    expect(state.selectedCell).toEqual({ row: 2, col: 0 });
    // Tab from 1-Across skips it (filled), landing on 3-Across's first empty cell.
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = puzzleReducer(state, { type: "NEXT_WORD" });
    expect(state.selectedCell).toEqual({ row: 2, col: 0 });
  });

  it("erasing a wrong letter leaves the score alone; erasing a correct one lowers it", () => {
    let state = type(freeState(), "cx");
    expect(state.score).toBe(1);
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 1 });
    state = puzzleReducer(state, { type: "DELETE_LETTER" });
    expect(state.playerCells["0,1"]).toBeUndefined();
    expect(state.score).toBe(1);
    state = puzzleReducer(state, { type: "DELETE_LETTER" });
    expect(state.playerCells["0,0"]).toBeUndefined();
    expect(state.score).toBe(0);
  });

  it("is not complete until every square is correct", () => {
    // CAT, BET, then A (1-Down) and the last square of 2-Down wrong.
    let state = type(freeState(), "catbetax");
    expect(Object.keys(state.playerCells)).toHaveLength(8);
    expect(state.score).toBe(7);
    expect(state.score === state.totalWhiteCells).toBe(false);
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 1, col: 2 });
    state = type(state, "o");
    expect(state.score).toBe(8);
  });

  it("CHECK_CELLS marks the wrong letters among the given squares, leaves the rest alone, and puts the cursor on the first mark", () => {
    let state = type(freeState(), "cxt");
    const before = state.playerCells;
    expect(state.selectedCell).toEqual({ row: 2, col: 0 });
    state = puzzleReducer(state, { type: "CHECK_CELLS", cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 2, col: 2 }] });
    expect(state.playerCells["0,1"]).toMatchObject({ letter: "X", correct: false, checked: "wrong" });
    expect(state.selectedCell).toEqual({ row: 0, col: 1 });
    expect(state.playerCells["0,0"].checked).toBeUndefined();
    expect(state.playerCells["0,2"].checked).toBeUndefined();
    expect(state.playerCells["2,2"]).toBeUndefined();
    // Nothing to mark → the same state object.
    expect(puzzleReducer(state, { type: "CHECK_CELLS", cells: [{ row: 0, col: 0 }] })).toBe(state);
    expect(before["0,1"].checked).toBeUndefined();
    // Retyping the square drops the mark; a marked square is where the cursor goes next.
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    expect(type(state, "c").selectedCell).toEqual({ row: 0, col: 1 });
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 1 });
    state = type(state, "a");
    expect(state.playerCells["0,1"]).toMatchObject({ letter: "A", correct: true });
    expect(state.playerCells["0,1"].checked).toBeUndefined();
  });

  it("steps along the word once the grid is full, instead of freezing the cursor", () => {
    // CAT, BET, A, X: everything typed, nothing known wrong.
    let state = type(freeState(), "catbetax");
    expect(state.selectedCell).toEqual({ row: 2, col: 2 });
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = puzzleReducer(state, { type: "SET_DIRECTION", direction: "across" });
    state = type(state, "c");
    expect(state.selectedCell).toEqual({ row: 0, col: 1 });
    // At the end of the word with nowhere to go, the cursor stays.
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 2 });
    expect(type(state, "t").selectedCell).toEqual({ row: 0, col: 2 });
  });

  it("REVEAL_CELL writes the solution, counts it, locks it against typing and erasing, and keeps the cursor", () => {
    let state = type(freeState(), "x");
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = puzzleReducer(state, { type: "REVEAL_CELL", row: 0, col: 0, at: 5 });
    expect(state.playerCells["0,0"]).toMatchObject({ letter: "C", correct: true, revealed: true, at: 5 });
    expect(state.score).toBe(1);
    expect(state.selectedCell).toEqual({ row: 0, col: 0 });
    // Typing on it only moves the cursor on; erasing steps back past it.
    const typed = type(state, "z");
    expect(typed.playerCells["0,0"].letter).toBe("C");
    expect(typed.selectedCell).toEqual({ row: 0, col: 1 });
    const erased = puzzleReducer(state, { type: "DELETE_LETTER" });
    expect(erased.playerCells["0,0"].letter).toBe("C");
    expect(erased.score).toBe(1);
    // Revealing an already-correct square marks it revealed without double counting; a black square is ignored.
    const correct = type(freeState(), "c");
    const revealedCorrect = puzzleReducer(correct, { type: "REVEAL_CELL", row: 0, col: 0 });
    expect(revealedCorrect.playerCells["0,0"].revealed).toBe(true);
    expect(revealedCorrect.score).toBe(1);
    expect(puzzleReducer(correct, { type: "REVEAL_CELL", row: 1, col: 1 })).toBe(correct);
  });

  it("keeps the setting across RESET and LOAD_PUZZLE, and SET_AUTOCHECK is a no-op when unchanged", () => {
    const off = freeState();
    expect(puzzleReducer(off, { type: "SET_AUTOCHECK", autocheck: false })).toBe(off);
    const reset = puzzleReducer(off, { type: "RESET" });
    expect(reset.puzzle).toBeNull();
    expect(reset.autocheck).toBe(false);
    const reloaded = puzzleReducer(reset, { type: "LOAD_PUZZLE", puzzle: makeTestPuzzle() });
    expect(reloaded.autocheck).toBe(false);
    expect(initialState.autocheck).toBe(true);
  });

  it("with autocheck back on, a wrong letter is refused again and a settled square only advances", () => {
    let state = type(freeState(), "x");
    state = puzzleReducer(state, { type: "SET_AUTOCHECK", autocheck: true });
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    // The free-typed wrong letter stays until the right one replaces it.
    expect(type(state, "z").playerCells["0,0"].letter).toBe("X");
    state = type(state, "c");
    expect(state.playerCells["0,0"]).toMatchObject({ letter: "C", correct: true });
    expect(state.score).toBe(1);
  });
});

describe("claims (the shared grid's server claims come from the reducer)", () => {
  it("records each letter accepted under a player's id with the square it landed on, in order", () => {
    let state = loadedState();
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c", playerId: "me" });
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a", playerId: "me" });
    expect(state.claims).toEqual([
      { row: 0, col: 0, letter: "C", playerId: "me", seq: 1 },
      { row: 0, col: 1, letter: "A", playerId: "me", seq: 2 },
    ]);
    // A burst judged square by square: the second letter landed on its own square.
    expect(state.rejection).toBeNull();
  });

  it("records nothing for a refused letter, a settled square or a letter without a player, and restarts with the puzzle", () => {
    let state = loadedState();
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "x", playerId: "me" });
    expect(state.rejection).toMatchObject({ row: 0, col: 0, letter: "X" });
    expect(state.claims).toEqual([]);
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c", playerId: "me" });
    state = puzzleReducer(state, { type: "SELECT_CELL", row: 0, col: 0 });
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "c", playerId: "me" });
    expect(state.claims).toHaveLength(1);
    state = puzzleReducer(state, { type: "INPUT_LETTER", letter: "a" });
    expect(state.claims).toHaveLength(1);
    expect(state.playerCells["0,1"]?.letter).toBe("A");
    state = puzzleReducer(state, { type: "RESET" });
    expect(state.claims).toEqual([]);
    state = puzzleReducer(loadedState(), { type: "INPUT_LETTER", letter: "c", playerId: "me" });
    expect(state.claims[0]?.seq).toBe(1);
  });
  // The cursor skips settled squares; a solver typing the word straight
  // through types their letters too (PuzzleState.typedThrough).
  describe("typed-through letters", () => {
    const type = (s: PuzzleState, letter: string, playerId?: string) =>
      puzzleReducer(s, { type: "INPUT_LETTER", letter, playerId });
    const fill = (s: PuzzleState, row: number, col: number, letter: string) =>
      puzzleReducer(s, { type: "REMOTE_CELL_CLAIM", row, col, letter, playerId: "other" });

    it("takes the letter of a square the cursor skipped instead of refusing it at the next one", () => {
      // CAT with the A already on the grid: C, then A (typed through), then T.
      let s = fill(loadedState(), 0, 1, "A");
      s = type(s, "C");
      expect(s.selectedCell).toEqual({ row: 0, col: 2 });
      expect(s.typedThrough).toEqual(["A"]);
      s = type(s, "A");
      expect(s.rejection).toBeNull();
      expect(s.selectedCell).toEqual({ row: 0, col: 2 });
      expect(s.playerCells["0,2"]).toBeUndefined();
      expect(s.typedThrough).toEqual([]);
      s = type(s, "T");
      expect(s.rejection).toBeNull();
      expect(s.playerCells["0,2"]).toMatchObject({ letter: "T", correct: true });
    });

    it("takes it once: the same letter typed again is judged against the cursor's square", () => {
      let s = fill(loadedState(), 0, 1, "A");
      s = type(type(s, "C"), "A");
      s = type(s, "A");
      expect(s.rejection).toMatchObject({ row: 0, col: 2, letter: "A", seq: 1 });
    });

    it("still refuses a letter that is neither the square's nor a skipped one", () => {
      let s = fill(loadedState(), 0, 1, "A");
      s = type(type(s, "C"), "X");
      expect(s.rejection).toMatchObject({ row: 0, col: 2, letter: "X" });
      // The list stands: the A the solver meant next is still taken.
      s = type(s, "A");
      expect(s.rejection?.seq).toBe(1);
      expect(s.typedThrough).toEqual([]);
    });

    it("covers the end of the word when the cursor moves on to the next one", () => {
      // CAT with the T on the grid: after C and A the cursor leaves for the next word.
      let s = fill(loadedState(), 0, 2, "T");
      s = type(type(s, "C"), "A");
      expect(s.selectedCell).toEqual({ row: 2, col: 0 });
      expect(s.typedThrough).toEqual(["T"]);
      s = type(s, "T");
      expect(s.rejection).toBeNull();
      expect(s.selectedCell).toEqual({ row: 2, col: 0 });
      s = type(s, "B");
      expect(s.playerCells["2,0"]).toMatchObject({ letter: "B", correct: true });
    });

    it("covers the settled start of the word the cursor lands in", () => {
      // CAT complete but for its T; BET has its B. After the T the cursor lands on BET's E.
      let s = fill(fill(fill(loadedState(), 0, 0, "C"), 0, 1, "A"), 2, 0, "B");
      s = puzzleReducer(s, { type: "SELECT_CELL", row: 0, col: 2 });
      s = type(s, "T");
      expect(s.selectedCell).toEqual({ row: 2, col: 1 });
      expect(s.typedThrough).toEqual(["B"]);
      s = type(type(type(s, "B"), "E"), "T");
      expect(s.rejection).toBeNull();
      expect(s.playerCells["2,1"]).toMatchObject({ letter: "E" });
      expect(s.playerCells["2,2"]).toMatchObject({ letter: "T" });
    });

    it("takes several skipped letters in order, and a later one takes the earlier ones with it", () => {
      // TOT down with O and the last T on the grid, then BET across: T typed, O and T skipped.
      let s = fill(fill(loadedState(), 1, 2, "O"), 2, 2, "T");
      s = puzzleReducer(s, { type: "SELECT_CELL", row: 0, col: 2 });
      s = puzzleReducer(s, { type: "SET_DIRECTION", direction: "down" });
      s = type(s, "T");
      expect(s.typedThrough.slice(0, 2)).toEqual(["O", "T"]);
      const afterBoth = type(type(s, "O"), "T");
      expect(afterBoth.rejection).toBeNull();
      // Skipping straight to the second: the O before it goes with it.
      const afterSecond = type(s, "T");
      expect(afterSecond.rejection).toBeNull();
      expect(afterSecond.typedThrough).not.toContain("O");
    });

    it("keeps a letter that fits the cursor's square and was also skipped (a doubled letter)", () => {
      const puzzle = makeTestPuzzle();
      // Row 0 becomes ALL: the middle L is on the grid, the last one is not.
      puzzle.cells[0][0].solution = "A";
      puzzle.cells[0][1].solution = "L";
      puzzle.cells[0][2].solution = "L";
      let s = puzzleReducer(initialState, { type: "LOAD_PUZZLE", puzzle });
      s = fill(s, 0, 1, "L");
      s = type(s, "A");
      expect(s.typedThrough).toEqual(["L"]);
      s = type(s, "L"); // lands on the third square
      expect(s.playerCells["0,2"]).toMatchObject({ letter: "L", correct: true });
      const before = s.selectedCell;
      s = type(s, "L"); // the second L of a solver who typed A-L-L
      expect(s.rejection).toBeNull();
      expect(s.selectedCell).toEqual(before);
    });

    it("forgets the skipped letters at any deliberate move", () => {
      const skippedA = type(fill(loadedState(), 0, 1, "A"), "C");
      expect(skippedA.typedThrough).toEqual(["A"]);
      const moves: Parameters<typeof puzzleReducer>[1][] = [
        { type: "SELECT_CELL", row: 0, col: 2 },
        { type: "TOGGLE_DIRECTION" },
        { type: "MOVE_SELECTION", dr: 1, dc: 0 },
        { type: "NEXT_WORD" },
        { type: "PREV_WORD" },
        { type: "DELETE_LETTER" },
      ];
      for (const move of moves) {
        expect(puzzleReducer(skippedA, move).typedThrough).toEqual([]);
      }
      // A tap back onto the same square, then the A: judged like any letter.
      const tapped = puzzleReducer(skippedA, { type: "SELECT_CELL", row: 0, col: 2 });
      expect(type(tapped, "A").rejection).toMatchObject({ row: 0, col: 2, letter: "A" });
    });

    it("survives the room's own writes and starts empty with a new grid", () => {
      const skippedA = type(fill(loadedState(), 0, 1, "A"), "C", "me");
      const remote = fill(skippedA, 2, 2, "T");
      expect(remote.typedThrough).toEqual(["A"]);
      const hydrated = puzzleReducer(skippedA, { type: "HYDRATE_CELLS", cells: skippedA.playerCells, score: skippedA.score });
      expect(hydrated.typedThrough).toEqual(["A"]);
      expect(puzzleReducer(skippedA, { type: "LOAD_PUZZLE", puzzle: makeTestPuzzle() }).typedThrough).toEqual([]);
      expect(puzzleReducer(skippedA, { type: "RESET" }).typedThrough).toEqual([]);
    });

    it("a typed-through letter is no claim and no score", () => {
      let s = fill(loadedState(), 0, 1, "A");
      s = type(s, "C", "me");
      const claims = s.claims.length;
      const score = s.score;
      s = type(s, "A", "me");
      expect(s.claims).toHaveLength(claims);
      expect(s.score).toBe(score);
    });

    it("keeps no list while autocheck is off", () => {
      let s = puzzleReducer(loadedState(), { type: "SET_AUTOCHECK", autocheck: false });
      s = puzzleReducer(s, { type: "SELECT_CELL", row: 0, col: 1 });
      s = type(s, "A");
      s = puzzleReducer(s, { type: "SELECT_CELL", row: 0, col: 0 });
      s = type(s, "C");
      expect(s.selectedCell).toEqual({ row: 0, col: 2 });
      expect(s.typedThrough).toEqual([]);
    });
  });
});
