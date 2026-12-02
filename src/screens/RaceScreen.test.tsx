// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "../i18n/i18n";
import type { FriendsContextValue } from "../contexts/FriendsContext";
import type { RoomInvite } from "../lib/friends";

const navigate = vi.fn();
const pickPuzzle = vi.hoisted(() => ({ choose: vi.fn(), busy: null as string | null, error: null as string | null }));
vi.mock("../hooks/usePickPuzzle", async (orig) => ({ ...(await orig<typeof import("../hooks/usePickPuzzle")>()), usePickPuzzle: () => pickPuzzle }));
const today = vi.hoisted(() => ({ dailies: {} as Record<string, unknown> }));
vi.mock("../hooks/useNextUp", () => ({ useTodaysDailies: () => today.dailies }));
vi.mock("../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
vi.mock("../lib/analytics", () => ({ track: vi.fn() }));
type Stub = { title: string; width: number; height: number; cells: { row: number; col: number; solution: string | null }[][] };
const game = { urlPuzzle: null as Stub | null, setUrlPuzzle: vi.fn(), handleSoloPuzzleLoaded: vi.fn(async () => true) };
vi.mock("../contexts/GameContext", () => ({ useGame: () => game }));
const account = { user: null as { id: string } | null, profile: null as { username: string } | null, available: true, ready: true, plusReady: true, profileReady: true, openAccount: vi.fn() };
vi.mock("../contexts/AccountContext", () => ({ useAccountContext: () => account, useMaybeAccount: () => null }));
const friends = vi.hoisted(() => ({ value: {} as FriendsContextValue }));
vi.mock("../contexts/FriendsContext", () => ({ useFriends: () => friends.value }));

const solved = vi.hoisted(() => ({ solves: {} as Record<string, { mode: string; day: string }>, recorded: [] as { userId: string; username: string; seconds: number; friend: boolean }[] }));
vi.mock("../hooks/useFriendSolves", () => ({ useFriendSolves: () => solved.solves }));
vi.mock("../hooks/useRace", () => ({ useRaceCandidates: () => solved.recorded }));
const best = vi.hoisted(() => ({ times: {} as Record<string, number> }));
vi.mock("../hooks/useSolveHistory", () => ({ useBestTimes: () => best.times }));
vi.mock("../components/Friends/SendTimeButton", () => ({ SendTimeButton: ({ friendName, seconds }: { friendName: string; seconds: number }) => <button>Send time {friendName} {seconds}</button> }));
vi.mock("../components/Race/WatchSolveButton", () => ({ WatchSolveButton: ({ friendName }: { friendName: string }) => <button>Watch {friendName}</button> }));

const { RaceScreen } = await import("./RaceScreen");

function friendsValue(over: Partial<FriendsContextValue> = {}): FriendsContextValue {
  return {
    active: true,
    ready: true,
    friendships: { friends: [], incoming: [], outgoing: [] },
    invites: [],
    openInvites: [],
    unseenInvites: [],
    sentInvites: [],
    roomJoined: null,
    blocked: [],
    refresh: vi.fn(async () => {}),
    request: vi.fn(async () => "pending" as const),
    respond: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    block: vi.fn(async () => {}),
    unblock: vi.fn(async () => {}),
    invite: vi.fn(async () => {}),
    beat: vi.fn(async () => {}),
    markSeen: vi.fn(async () => {}),
    decline: vi.fn(async () => {}),
    nudge: vi.fn(async () => 60),
    dismissRoomJoined: vi.fn(),
    ...over,
  };
}

const alicia = { userId: "a", username: "alicia", since: "2026-10-01T00:00:00Z" };
const invite: RoomInvite = {
  id: "i1",
  kind: "room",
  from: { userId: "a", username: "alicia" },
  createdAt: new Date().toISOString(),
  seenAt: null,
  room: { gameId: "g1", code: "KQ7MXB", status: "waiting", title: "Birds of a feather", width: 15, height: 15 },
  link: null,
  response: null,
};

/** The screen's block headings in page order. */
const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

beforeEach(() => {
  navigate.mockClear();
  sessionStorage.clear();
  game.urlPuzzle = null;
  account.user = { id: "me" };
  account.profile = { username: "me" };
  account.openAccount.mockClear();
  friends.value = friendsValue();
});
afterEach(cleanup);

const renderScreen = () =>
  render(
    <MemoryRouter initialEntries={["/race"]}>
      <RaceScreen />
    </MemoryRouter>,
  );

describe("RaceScreen (/race, spec §3.6)", () => {
  it("shows a signed-out visitor the code first, then Start a room and a quiet sign-in row, nothing about friends", () => {
    account.user = null;
    account.profile = null;
    friends.value = friendsValue({ active: false });
    renderScreen();
    expect(headings()).toEqual(["Join with a code", "Start a room", "Sign in to keep a friends list"]);
    expect(screen.queryByText("Friends")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(account.openAccount).toHaveBeenCalledWith({ placement: "race", returnTo: "/race" });
  });

  it("asks a signed-in account without a username to choose one", () => {
    account.profile = null;
    friends.value = friendsValue({ active: false });
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Choose a username" }));
    expect(account.openAccount).toHaveBeenCalledWith({ view: "username", placement: "race" });
  });

  it("shows an account with no friends the code first and an Add friends card that opens the friends list", () => {
    renderScreen();
    expect(headings()).toEqual(["Join with a code", "Start a room", "Add friends to race them in a tap"]);
    fireEvent.click(screen.getByRole("button", { name: "Add friends" }));
    expect(navigate).toHaveBeenCalledWith("/race/friends");
  });

  it("a first friend request with no friends yet shows the friends block with the request link instead of the Add friends card", () => {
    friends.value = friendsValue({ friendships: { friends: [], incoming: [{ userId: "d", username: "dana", createdAt: "2026-11-02T00:00:00Z" }], outgoing: [] } });
    renderScreen();
    expect(headings()).toEqual(["Friends", "Start a room", "Join with a code"]);
    expect(screen.getByRole("link", { name: "1 request" }).getAttribute("href")).toBe("/race/friends");
    expect(screen.queryByRole("button", { name: "Add friends" })).toBeNull();
  });

  it("puts friends first once there are some; Challenge remembers the friend and starts the host flow through the picker", () => {
    friends.value = friendsValue({ friendships: { friends: [alicia], incoming: [], outgoing: [] } });
    renderScreen();
    expect(headings()).toEqual(["Friends", "Start a room", "Join with a code"]);
    expect(screen.getByText("@alicia")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Challenge" }));
    expect(sessionStorage.getItem("crossword-clash:pending-challenge")).toBe("a");
    expect(navigate).toHaveBeenCalledWith("/pick-puzzle?intent=race");
  });

  it("Start opens the room at once on today's first unsolved daily", () => {
    const mini = { title: "Honest Abe", width: 1, height: 1, cells: [[{ row: 0, col: 0, solution: "A" }]] };
    today.dailies = { mini: { puzzle: mini }, midi: null, large: null };
    pickPuzzle.choose.mockClear();
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(pickPuzzle.choose).toHaveBeenCalledWith(mini, "default");
    today.dailies = {};
  });

  it("with the daily tile's puzzle as the chip, Challenge and Start open the room on it", () => {
    game.urlPuzzle = { title: "Shapes and shadows", width: 1, height: 1, cells: [[{ row: 0, col: 0, solution: "A" }]] };
    friends.value = friendsValue({ friendships: { friends: [alicia], incoming: [], outgoing: [] } });
    renderScreen();
    expect(screen.getByText("Racing: Shapes and shadows")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(pickPuzzle.choose).toHaveBeenLastCalledWith(game.urlPuzzle, "default");
    expect(sessionStorage.getItem("crossword-clash:pending-challenge")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    expect(game.setUrlPuzzle).toHaveBeenCalledWith(null);
  });

  it("a friend who already solved the chip's puzzle is offered as a solve to watch, not a live challenge", () => {
    game.urlPuzzle = { title: "Shapes and shadows", width: 1, height: 1, cells: [[{ row: 0, col: 0, solution: "A" }]] };
    const bo = { userId: "b", username: "bo", since: "2026-10-01T00:00:00Z" };
    const cy = { userId: "c", username: "cy", since: "2026-10-01T00:00:00Z" };
    friends.value = friendsValue({ friendships: { friends: [alicia, bo, cy], incoming: [], outgoing: [] } });
    // alicia solved it and her solve was kept; bo solved it with nothing kept; cy has not.
    solved.solves = { a: { mode: "solo", day: "2026-11-18" }, b: { mode: "solo", day: "2026-11-18" } };
    solved.recorded = [{ userId: "a", username: "alicia", seconds: 60, friend: true }];
    renderScreen();
    expect(screen.getByRole("button", { name: "Watch alicia" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Challenge" })).toHaveLength(1);
    // The chip stands alone only where there is no solve to watch.
    expect(screen.getAllByText("Solved")).toHaveLength(1);
    // Once the viewer has solved it too, the friend who has not is sent the viewer's time instead of a live room.
    cleanup();
    game.urlPuzzle = { ...game.urlPuzzle, ref: { day: "2026-11-18", slot: "mini" } } as typeof game.urlPuzzle;
    best.times = new Proxy({}, { get: () => 62 });
    renderScreen();
    expect(screen.queryByRole("button", { name: "Challenge" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send time cy 62" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Watch alicia" })).toBeTruthy();
    best.times = {};
    solved.solves = {};
    solved.recorded = [];
  });

  it("puts invites from friends first; Join marks the invite seen and lands on the join screen with the code", () => {
    friends.value = friendsValue({ friendships: { friends: [alicia], incoming: [], outgoing: [] }, openInvites: [invite], invites: [invite] });
    renderScreen();
    expect(headings()).toEqual(["From your friends", "Friends", "Start a room", "Join with a code"]);
    expect(screen.getByText("Opened a room · Birds of a feather · 15×15")).toBeTruthy();
    // The invites block's Join comes before the code card's.
    fireEvent.click(screen.getAllByRole("button", { name: "Join" })[0]);
    expect(friends.value.markSeen).toHaveBeenCalledWith(["i1"]);
    expect(navigate).toHaveBeenCalledWith("/join?join=KQ7MXB");
  });

  it("takes a typed code to the join screen, and not before six characters", () => {
    renderScreen();
    const field = screen.getByLabelText("Room code");
    const joinButton = () => screen.getByRole("button", { name: "Join" });
    expect(joinButton()).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "kq7m" } });
    expect(joinButton()).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "https://crosswordclash.com/?join=KQ7MXB" } });
    expect(joinButton()).toHaveProperty("disabled", false);
    fireEvent.submit(field.closest("form")!);
    expect(navigate).toHaveBeenCalledWith("/join?join=KQ7MXB", { state: { auto: true } });
  });
});
