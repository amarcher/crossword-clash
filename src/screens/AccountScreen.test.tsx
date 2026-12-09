// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { User } from "@supabase/supabase-js";
import "../i18n/i18n";
import { AccountScreen } from "./AccountScreen";
import { ConfirmProvider } from "../components/ConfirmDialog";
import type { AccountContextValue } from "../contexts/AccountContext";
import type { SolveRow } from "../lib/solveHistory";
import type { SoloProgressStore } from "../lib/soloProgress";
import type { DailyIndexEntry } from "../lib/dailyIndex";
import type { Puzzle } from "../types/puzzle";

const navigate = vi.fn();
vi.mock("../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
vi.mock("../lib/analytics", () => ({ track: vi.fn() }));
vi.mock("../routeModules", () => ({ prefetchOnIntent: () => ({}), prefetchRoute: vi.fn() }));
const friendsFlag = { on: false };
vi.mock("../lib/friends", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/friends")>()), friendsEnabled: () => friendsFlag.on }));
const friends = vi.hoisted(() => ({
  value: { active: true, ready: true, friendships: { friends: [] as { userId: string; username: string; since: string }[], incoming: [] as { userId: string; username: string }[], outgoing: [] }, respond: vi.fn(async () => {}) },
}));
vi.mock("../contexts/FriendsContext", () => ({ useFriends: () => friends.value }));

const context: { value: AccountContextValue } = { value: null as unknown as AccountContextValue };
vi.mock("../contexts/AccountContext", () => ({ useAccountContext: () => context.value, useMaybeAccount: () => context.value }));

const game = { handleSoloPuzzleLoaded: vi.fn(async () => {}), setSoloTheme: vi.fn() };
vi.mock("../contexts/GameContext", () => ({ useGame: () => game, loadSavedSession: () => null }));

let history: { signedIn: boolean; summary: { solveCount: number } | null; rows: SolveRow[] | null; loading: boolean; failed: boolean };
let streaks = { daily: 0, nyt: 0 };
let bestTimes: Record<string, number> = {};
vi.mock("../hooks/useSolveHistory", () => ({ useSolveHistory: () => history, useStreaks: () => streaks, useBestTimes: () => bestTimes }));

let store: SoloProgressStore = {};
vi.mock("../lib/soloProgress", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/soloProgress")>()), loadProgressStore: () => store }));
vi.mock("../lib/soloStats", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/soloStats")>()), loadSoloTimer: () => null }));

const puzzle = { title: "Game Night", width: 5, height: 5, cells: [], clues: [] } as unknown as Puzzle;
const dailies: DailyIndexEntry[] = [
  { day: "2026-10-20", slot: "mini", title: "Game Night", theme: "Board games", author: "", width: 5, height: 5, clues: 10, identity: "mini-id", blocks: "" },
];
vi.mock("../lib/dailyIndex", () => ({ knownPublishedIndex: () => dailies, loadPublishedIndex: async () => dailies }));
const fetchDailyForDay = vi.fn(async () => ({ puzzle, theme: "Board games" }));
vi.mock("../lib/dailyFeed", () => ({ fetchDailyForDay: (...args: unknown[]) => fetchDailyForDay(...(args as [])) }));

const plusFlag = { on: false };
// Your puzzles reads the server; these tests run with community puzzles off.
vi.mock("../lib/community", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/community")>()), communityEnabled: () => false }));
vi.mock("../lib/plus", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/plus")>()), plusEnabled: () => plusFlag.on }));
vi.mock("../components/Plus/PlusPurchaseControls", () => ({ PlusPurchaseControls: () => <div data-testid="purchase-controls">Renews on…</div> }));
const signOut = vi.fn(async () => {});
vi.mock("../lib/account", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/account")>()), signOut: () => signOut() }));

const user = { id: "u1", is_anonymous: false, user_metadata: { full_name: "Ada Lovelace" }, app_metadata: { provider: "google" }, aud: "authenticated", created_at: "" } as unknown as User;

function account(overrides: Partial<AccountContextValue>): AccountContextValue {
  return {
    user,
    profile: { user_id: "u1", username: "ada_l", display_name: null },
    ready: true,
    profileReady: true,
    sheetOpen: false,
    available: true,
    setProfile: vi.fn(),
    plus: false,
    plusReady: true,
    entitlements: [],
    refreshEntitlements: vi.fn(async () => {}),
    plusRow: null,
    sessionUserId: "u1",
    openAccount: vi.fn(),
    openPaywall: vi.fn(),
    signIn: vi.fn(),
    ...overrides,
  };
}

const solve = (over: Partial<SolveRow>): SolveRow => ({
  puzzle_key: "k",
  title: "T",
  source: "daily",
  mode: "solo",
  seconds: 102,
  completed_day: "2026-10-20",
  completed_at: "2026-10-20T10:00:00Z",
  ...over,
});

const renderScreen = () =>
  render(
    <MemoryRouter initialEntries={["/account"]}>
      <ConfirmProvider>
        <AccountScreen />
      </ConfirmProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  context.value = account({});
  history = { signedIn: true, summary: { solveCount: 7 }, rows: [], loading: false, failed: false };
  streaks = { daily: 3, nyt: 0 };
  bestTimes = {};
  store = {};
  plusFlag.on = false;
  friendsFlag.on = false;
  friends.value = { active: true, ready: true, friendships: { friends: [], incoming: [], outgoing: [] }, respond: vi.fn(async () => {}) };
});
afterEach(() => {
  cleanup();
  navigate.mockClear();
  game.handleSoloPuzzleLoaded.mockClear();
  game.setSoloTheme.mockClear();
  fetchDailyForDay.mockClear();
  signOut.mockClear();
});

describe("AccountScreen (/account)", () => {
  it("sends an anonymous visitor to the menu with the sign-in sheet open", () => {
    const openAccount = vi.fn();
    context.value = account({ user: null, profile: null, openAccount });
    renderScreen();
    expect(navigate).toHaveBeenCalledWith("/menu", { replace: true });
    expect(openAccount).toHaveBeenCalledWith({ placement: "account-page" });
    expect(screen.queryByText("ada_l")).toBeNull();
  });

  it("waits for the session before deciding, and offers nothing where accounts aren't available", () => {
    context.value = account({ ready: false, user: null });
    renderScreen();
    expect(navigate).not.toHaveBeenCalled();
    cleanup();
    const openAccount = vi.fn();
    context.value = account({ available: false, openAccount });
    renderScreen();
    expect(navigate).toHaveBeenCalledWith("/menu", { replace: true });
    expect(openAccount).not.toHaveBeenCalled();
  });

  it("shows who is signed in, the overview numbers, and the username picker on Change username", () => {
    const openAccount = vi.fn();
    context.value = account({ openAccount });
    renderScreen();
    expect(screen.getByText("ada_l")).toBeTruthy();
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Leaderboard eligible" })).toBeNull();
    expect(screen.getByText("Who sees your solves")).toBeTruthy();
    expect(screen.getByText("Signed in with Google")).toBeTruthy();
    expect(screen.getByText("Daily streak").parentElement!.parentElement!.textContent).toContain("3 days");
    expect(screen.getByText("Solves synced").parentElement!.parentElement!.textContent).toContain("7");
    fireEvent.click(screen.getByRole("button", { name: "Change username" }));
    expect(openAccount).toHaveBeenCalledWith({ view: "username", placement: "account-page" });
    expect(screen.queryByText("Crossword Clash Plus")).toBeNull();
  });

  it("lists recent solves newest first with date, time and source, and links the archive", () => {
    history.rows = [
      solve({ puzzle_key: "a", title: "Old One", completed_day: "2026-10-18", completed_at: "2026-10-18T10:00:00Z", source: "other", mode: "import" }),
      solve({ puzzle_key: "legacy:daily:2026-10-19", title: "", mode: "import", seconds: null, completed_day: "2026-10-19", completed_at: "2026-10-19T10:00:00Z" }),
      solve({ puzzle_key: "b", title: "Game Night", seconds: 17 }),
      solve({ puzzle_key: "c", title: "Big Race", source: "nyt", mode: "versus", seconds: null, completed_day: "2026-10-21", completed_at: "2026-10-21T10:00:00Z" }),
    ];
    renderScreen();
    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => li.querySelector("p")!.textContent)).toEqual(["Big Race", "Game Night", "Old One"]);
    expect(items[0].textContent).toContain("NYT");
    expect(items[0].textContent).toContain("Solved");
    expect(items[1].textContent).toContain("0:17");
    expect(items[1].textContent).toContain("Daily");
    expect(items[1].textContent).toContain("Oct 20");
    expect(items[2].textContent).toContain("1:42");
    expect(screen.getByRole("link", { name: /All past puzzles/ }).getAttribute("href")).toBe("/archive");
  });

  it("explains an empty, loading or failed history", () => {
    renderScreen();
    expect(screen.getByText(/No solves yet/)).toBeTruthy();
    cleanup();
    // A history still loading holds the page (it draws once, in one piece) until it has waited long enough.
    vi.useFakeTimers();
    history = { signedIn: true, summary: null, rows: null, loading: true, failed: false };
    renderScreen();
    expect(screen.queryByText("Loading your solves…")).toBeNull();
    act(() => void vi.advanceTimersByTime(1500));
    expect(screen.getByText("Loading your solves…")).toBeTruthy();
    vi.useRealTimers();
    cleanup();
    history = { signedIn: true, summary: null, rows: null, loading: false, failed: true };
    renderScreen();
    expect(screen.getByText(/couldn't be loaded/)).toBeTruthy();
  });

  it("lists the puzzles in progress by name (never an unknown import) and resumes one on the daily path", async () => {
    store = {
      "mini-id": { key: "mini-id", cells: {}, elapsedMs: 61_000, updatedAt: 20, filled: 2, total: 21 },
      "unknown-id": { key: "unknown-id", cells: {}, elapsedMs: 1, updatedAt: 30, filled: 1, total: 9 },
    };
    renderScreen();
    const section = screen.getByRole("region", { name: "In progress" }) ?? screen.getByText("In progress").closest("section")!;
    const resumes = within(section).getAllByRole("button", { name: /Resume/ });
    expect(resumes).toHaveLength(1);
    expect(section.textContent).toContain("Game Night");
    expect(section.textContent).toContain("Daily Mini · Oct 20");
    expect(section.textContent).toContain("2 of 21 filled · 1:01");

    fireEvent.click(resumes[0]);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/solo/play"));
    expect(fetchDailyForDay).toHaveBeenCalledWith("2026-10-20", "mini");
    expect(game.handleSoloPuzzleLoaded).toHaveBeenCalledWith(puzzle);
    expect(game.setSoloTheme).toHaveBeenCalledWith("Board games");
  });

  it("drops a solved puzzle's record from the in-progress list", () => {
    store = {
      "mini-id": { key: "mini-id", cells: {}, elapsedMs: 61_000, updatedAt: 20, filled: 2, total: 21 },
    };
    bestTimes = { "mini-id": 90 };
    renderScreen();
    const section = screen.getByText("In progress").closest("section")!;
    expect(section.textContent).not.toContain("Game Night");
    expect(within(section).queryByRole("button", { name: /Resume/ })).toBeNull();
    expect(section.textContent).toContain("Nothing half-finished");
  });

  it("shows the Plus card only behind the launch switch: the pitch, or the subscriber controls", () => {
    plusFlag.on = true;
    const openPaywall = vi.fn();
    context.value = account({ openPaywall });
    renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "About Plus" }));
    expect(openPaywall).toHaveBeenCalledWith({ placement: "account-page", returnTo: "/account" });
    expect(screen.queryByTestId("purchase-controls")).toBeNull();
    cleanup();
    context.value = account({ plus: true });
    renderScreen();
    expect(screen.getByTestId("purchase-controls")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "About Plus" })).toBeNull();
  });

  it("shows the Friends section only with the switch on: the requests waiting with Accept, the friend count and Manage, or the username prompt", async () => {
    renderScreen();
    expect(screen.queryByRole("heading", { name: "Friends" })).toBeNull();
    cleanup();

    friendsFlag.on = true;
    friends.value = {
      active: true,
      ready: true,
      friendships: { friends: [{ userId: "b", username: "bob", since: "2026-10-01T00:00:00Z" }], incoming: [{ userId: "a", username: "alicia" }], outgoing: [] },
      respond: vi.fn(async () => {}),
    };
    renderScreen();
    const section = screen.getByRole("heading", { name: "Friends" }).closest("section")!;
    expect(within(section).getByText("@alicia")).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(friends.value.respond).toHaveBeenCalledWith("a", true));
    expect(within(section).getByText("1 friend")).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: "Manage" }));
    expect(navigate).toHaveBeenCalledWith("/race/friends");
    cleanup();

    friends.value = { active: true, ready: true, friendships: { friends: [], incoming: [], outgoing: [] }, respond: vi.fn(async () => {}) };
    renderScreen();
    expect(screen.getByText("0 friends")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add friends" })).toBeTruthy();
    cleanup();

    const openAccount = vi.fn();
    context.value = account({ profile: null, openAccount });
    friends.value = { active: false, ready: true, friendships: { friends: [], incoming: [], outgoing: [] }, respond: vi.fn(async () => {}) };
    renderScreen();
    const prompt = screen.getByRole("heading", { name: "Friends" }).closest("section")!;
    expect(within(prompt).getByText("Pick a username to add friends")).toBeTruthy();
    fireEvent.click(within(prompt).getByRole("button", { name: "Choose a username" }));
    expect(openAccount).toHaveBeenCalledWith({ view: "username", placement: "account-page" });
  });

  it("signs out without reopening the sheet, and Delete account opens the confirm", () => {
    const openAccount = vi.fn();
    context.value = account({ openAccount });
    const view = renderScreen();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete account" })[0]);
    expect(openAccount).toHaveBeenCalledWith({ view: "delete", placement: "account-page" });
    fireEvent.click(screen.getAllByRole("button", { name: "Sign out" })[0]);
    expect(signOut).toHaveBeenCalledTimes(1);
    // The session is gone: back to the menu, and no sign-in sheet for someone who just left.
    openAccount.mockClear();
    context.value = account({ user: null, profile: null, openAccount });
    view.rerender(
      <MemoryRouter initialEntries={["/account"]}>
        <ConfirmProvider>
          <AccountScreen />
        </ConfirmProvider>
      </MemoryRouter>,
    );
    expect(navigate).toHaveBeenCalledWith("/menu", { replace: true });
    expect(openAccount).not.toHaveBeenCalled();
  });
});

vi.mock("../components/Push", () => ({ ReminderSwitch: () => null, NotificationSettings: () => null }));

