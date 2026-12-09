import { beforeEach, describe, expect, it, vi } from "vitest";

const race = vi.hoisted(() => ({
  fetchRaceCandidates: vi.fn(),
  fetchSolveTrace: vi.fn(),
  fetchOwnSolveTrace: vi.fn(),
  loadTrace: vi.fn(),
}));
const friends = vi.hoisted(() => ({ fetchProfileByUsername: vi.fn() }));
vi.mock("./race", async (orig) => ({ ...(await orig<typeof import("./race")>()), ...race }));
vi.mock("./friends", async (orig) => ({ ...(await orig<typeof import("./friends")>()), ...friends }));

import { loadNamedRace } from "./viewerRace";
import { RACE_FRIEND_COLORS, RACE_SELF_COLOR } from "./friendRace";

const events = (n: number) => Array.from({ length: n }, (_, i) => [i * 1000, i, "A"] as [number, number, string]);

describe("a shared race's solvers, by the link's names", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    race.fetchRaceCandidates.mockResolvedValue([{ userId: "u-ann", username: "Ann", seconds: 25, friend: true }]);
    friends.fetchProfileByUsername.mockImplementation(async (name: string) => (name === "ben" ? { userId: "u-ben", username: "ben" } : null));
    race.fetchSolveTrace.mockImplementation(async (id: string) => ({ seconds: id === "u-ann" ? 25 : 39, events: events(3), withLetters: true }));
    race.fetchOwnSolveTrace.mockResolvedValue({ seconds: 22, events: events(4) });
    race.loadTrace.mockReturnValue(null);
  });

  it("loads every named solver's recording, friend or not, the viewer's own first", async () => {
    const found = await loadNamedRace("u-me", "key", ["ann", "archer", "ben"], 22, "archer");
    expect(found?.solves.map((s) => [s.id, s.name, s.color, s.seconds])).toEqual([
      ["u-me", "archer", RACE_SELF_COLOR, 22],
      ["u-ann", "ann", RACE_FRIEND_COLORS[0], 25],
      ["u-ben", "ben", RACE_FRIEND_COLORS[1], 39],
    ]);
    expect(found?.letters).toBe(true);
    expect(found?.own).toBe(true);
    // A candidate is found without a profile read; a stranger by their username.
    expect(friends.fetchProfileByUsername).toHaveBeenCalledTimes(1);
    expect(race.fetchSolveTrace).toHaveBeenCalledTimes(2);
  });

  it("is no race when a named solver cannot be found or has no recording to show", async () => {
    expect(await loadNamedRace("u-me", "key", ["ann", "nobody"], 22, "archer")).toBeNull();
    race.fetchSolveTrace.mockRejectedValueOnce(new Error("races:not_available"));
    expect(await loadNamedRace("u-me", "key", ["ann", "ben"], 22, "archer")).toBeNull();
    expect(await loadNamedRace("u-me", "key", [], 22, "archer")).toBeNull();
  });

  it("keeps letters out until the server gives them, and for a locked puzzle", async () => {
    race.fetchSolveTrace.mockResolvedValue({ seconds: 25, events: [[0, 0, 1]], withLetters: false });
    expect((await loadNamedRace("u-me", "key", ["ann", "ben"], undefined, "archer"))?.letters).toBe(false);
    race.fetchSolveTrace.mockResolvedValue({ seconds: 25, events: events(2), withLetters: true });
    const locked = await loadNamedRace("u-me", "key", ["ann", "ben"], undefined, "archer", true);
    expect(locked?.letters).toBe(false);
    expect(locked?.solves.every((s) => s.events.every((e) => typeof e[2] === "number"))).toBe(true);
  });
});
