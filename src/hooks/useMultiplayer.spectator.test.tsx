// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Player } from "../types/game";
import { useMultiplayer } from "./useMultiplayer";

/**
 * The TV view watches a room under the host's account, and the host usually
 * plays on a phone signed in to the same account (Andrew, 2026-12-05: the TV
 * showed none of his letters). The hook is real; Supabase is a fake Realtime
 * channel whose broadcasts the test fires by hand.
 */
type Handler = (arg: { payload: Record<string, unknown> }) => void;
const fake = vi.hoisted(() => {
  const handlers: Record<string, Handler[]> = {};
  const state = {
    handlers,
    subscribeCb: null as null | ((status: string) => Promise<void> | void),
    track: vi.fn((..._args: unknown[]) => Promise.resolve("ok")),
    channel: {} as Record<string, unknown>,
  };
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "update", "single"]) chain[m] = () => chain;
  chain.then = (cb: (r: { data: { short_code: string }; error: null }) => void) => {
    cb({ data: { short_code: "ABC123" }, error: null });
    return Promise.resolve();
  };
  state.channel = {
    on(type: string, filter: { event: string }, cb: Handler) {
      (handlers[`${type}:${filter.event}`] ??= []).push(cb);
      return state.channel;
    },
    subscribe(cb: (status: string) => Promise<void>) {
      state.subscribeCb = cb;
      return state.channel;
    },
    presenceState: () => ({}),
    track: (...args: unknown[]) => state.track(...args),
    untrack: () => Promise.resolve("ok"),
    send: () => Promise.resolve("ok"),
    unsubscribe: () => Promise.resolve("ok"),
  };
  return Object.assign(state, { client: { channel: () => state.channel, from: () => chain } });
});
const services = vi.hoisted(() => ({
  fetchGameState: vi.fn(),
  claimCellOnServer: vi.fn(async () => true),
  startGame: vi.fn(async () => true),
  recordRaceFinish: vi.fn(async () => {}),
}));

vi.mock("../lib/supabaseClient", () => ({ supabase: fake.client }));
vi.mock("../lib/puzzleService", () => services);

// The phone's player row: the same account the TV is signed in to.
const me: Player = { id: "me", gameId: "g1", userId: "me", displayName: "Archer", color: "#3b82f6", score: 0 };
const other: Player = { id: "al", gameId: "g1", userId: "al", displayName: "Alicia", color: "#ef4444", score: 0 };
const puzzle = { cells: [[{ solution: "H" }, { solution: "I" }]] };

async function mount(spectator: boolean) {
  const dispatch = vi.fn();
  const onCellClaimed = vi.fn();
  const onWrongLetter = vi.fn();
  renderHook(() =>
    useMultiplayer({ gameId: "g1", userId: "me", puzzle, dispatch, playerCells: {}, totalWhiteCells: 2, spectator, onCellClaimed, onWrongLetter }),
  );
  await waitFor(() => expect(fake.subscribeCb).not.toBeNull());
  await act(async () => {
    await fake.subscribeCb!("SUBSCRIBED");
  });
  dispatch.mockClear();
  return { dispatch, onCellClaimed, onWrongLetter };
}
const fire = (event: string, payload: Record<string, unknown>) =>
  act(async () => {
    for (const h of fake.handlers[`broadcast:${event}`] ?? []) h({ payload });
  });

beforeEach(() => {
  for (const k of Object.keys(fake.handlers)) delete fake.handlers[k];
  fake.subscribeCb = null;
  fake.track.mockClear();
  services.fetchGameState.mockResolvedValue({ players: [me, other], status: "active", cells: {}, settings: null, startedAt: null, completedAt: null });
});
afterEach(cleanup);

describe("useMultiplayer as a spectator on a player's account", () => {
  it("shows the letters and wrong letters of the player signed in to the same account", async () => {
    const { dispatch, onCellClaimed, onWrongLetter } = await mount(true);
    await fire("cell_claimed", { row: 0, col: 0, letter: "H", playerId: "me" });
    expect(dispatch).toHaveBeenCalledWith({ type: "REMOTE_CELL_CLAIM", row: 0, col: 0, letter: "H", playerId: "me" });
    expect(onCellClaimed).toHaveBeenCalledWith(0, 0, "H", "me");
    await fire("wrong_letter", { row: 0, col: 1, expected: "I", attempted: "X", direction: "across", playerId: "me" });
    expect(onWrongLetter).toHaveBeenCalledWith(0, 1, "I", "X", "across", "me");
  });

  it("never tracks itself into presence as that player", async () => {
    await mount(true);
    expect(fake.track).not.toHaveBeenCalled();
  });

  it("a player still drops its own echoes and tracks itself", async () => {
    const { dispatch, onWrongLetter } = await mount(false);
    expect(fake.track).toHaveBeenCalledWith(expect.objectContaining({ user_id: "me" }));
    await fire("cell_claimed", { row: 0, col: 0, letter: "H", playerId: "me" });
    await fire("wrong_letter", { row: 0, col: 1, expected: "I", attempted: "X", direction: "across", playerId: "me" });
    expect(dispatch).not.toHaveBeenCalled();
    expect(onWrongLetter).not.toHaveBeenCalled();
    await fire("cell_claimed", { row: 0, col: 1, letter: "I", playerId: "al" });
    expect(dispatch).toHaveBeenCalledWith({ type: "REMOTE_CELL_CLAIM", row: 0, col: 1, letter: "I", playerId: "al" });
  });
});
