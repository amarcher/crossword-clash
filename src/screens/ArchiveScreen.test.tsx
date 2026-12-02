// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "../i18n/i18n";
import { ArchiveScreen } from "./ArchiveScreen";
import { indexEntryFor, resetDailyIndexMemory, type DailyIndexEntry } from "../lib/dailyIndex";
import { parseDailyFeedEntry } from "../lib/dailyFeed";
import { longDay, monthOf, shiftMonth, toDate, fromDate } from "../lib/archive";
import { dayKey, formatDuration } from "../lib/soloStats";
import type { TransferPuzzle } from "../lib/puzzleNormalizer";
import type { Puzzle } from "../types/puzzle";

const navigate = vi.fn();
const pickPuzzle = vi.hoisted(() => ({ choose: vi.fn(), busy: null as string | null, error: null as string | null }));
vi.mock("../hooks/usePickPuzzle", async (orig) => ({ ...(await orig<typeof import("../hooks/usePickPuzzle")>()), usePickPuzzle: () => pickPuzzle }));
vi.mock("../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
vi.mock("../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "me" }, loading: false }) }));
vi.mock("../lib/analytics", () => ({ track: vi.fn() }));

const game = {
  handleSoloPuzzleLoaded: vi.fn(async () => {}),
  setSoloTheme: vi.fn(),
  setUrlPuzzle: vi.fn(),
};
let savedSession: { puzzle: Puzzle; playerCells: Record<string, unknown>; gameId: null } | null = null;
vi.mock("../contexts/GameContext", () => ({ useGame: () => game, loadSavedSession: () => savedSession }));

let bestTimes: Record<string, number> = {};
let repairOffer: { day: string; streak: number } | null = null;
vi.mock("../hooks/useSolveHistory", () => ({ useBestTimes: () => bestTimes, useRepairOffer: () => repairOffer, useSolveHistory: () => ({ loading: false }) }));

// null = no AccountProvider (nothing locked); set per test to gate.
const openAccount = vi.fn();
const openPaywall = vi.fn();
let accountState: { available: boolean; ready: boolean; user: { id: string } | null; plus?: boolean; plusReady?: boolean; openAccount: typeof openAccount; openPaywall: typeof openPaywall } | null = null;
vi.mock("../contexts/AccountContext", () => ({ useMaybeAccount: () => accountState }));
// The Plus launch switch, off by default (today's behaviour).
const plusFlag = { on: false };
vi.mock("../lib/plus", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/plus")>()), plusEnabled: () => plusFlag.on }));

function transfer(title: string, theme: string): { theme: string; puzzle: TransferPuzzle } {
  return {
    theme,
    puzzle: {
      title,
      author: "Crossword Clash",
      size: { rows: 3, cols: 3 },
      grid: ["C", "A", "T", "A", ".", "O", "B", "E", "T"],
      gridnums: [1, 0, 2, 0, 0, 0, 3, 0, 0],
      clues: { across: ["1. Feline", "3. Wager"], down: ["1. Taxi", "2. Digit"] },
      answers: { across: ["CAT", "BET"], down: ["CAB", "TOT"] },
    },
  };
}

const today = dayKey(new Date());
const shift = (n: number) => {
  const d = toDate(today);
  d.setDate(d.getDate() + n);
  return fromDate(d);
};
const yesterday = shift(-1);
const tomorrow = shift(1);
const lastWeek = shift(-8);
const longAgo = shift(-40);

const FEEDS = {
  [`/daily-puzzles/${today}.json`]: transfer("Movie Night", "Movies"),
  [`/daily-puzzles/midi/${today}.json`]: transfer("Bard on Screen", "Shakespeare"),
  [`/daily-puzzles/large/${yesterday}.json`]: transfer("Split Decision", "Ocean"),
  [`/daily-puzzles/${lastWeek}.json`]: transfer("Old News", "Papers"),
  [`/daily-puzzles/${longAgo}.json`]: transfer("Ancient History", "Ruins"),
  [`/daily-puzzles/${tomorrow}.json`]: transfer("Not Yet", "Future"),
};
const dailies = Object.fromEntries(Object.entries(FEEDS).map(([k, v]) => [k, parseDailyFeedEntry(v)!]));
const entries: DailyIndexEntry[] = [
  indexEntryFor(today, "mini", dailies[`/daily-puzzles/${today}.json`]),
  indexEntryFor(today, "midi", dailies[`/daily-puzzles/midi/${today}.json`]),
  indexEntryFor(yesterday, "large", dailies[`/daily-puzzles/large/${yesterday}.json`]),
  indexEntryFor(lastWeek, "mini", dailies[`/daily-puzzles/${lastWeek}.json`]),
  indexEntryFor(longAgo, "mini", dailies[`/daily-puzzles/${longAgo}.json`]),
  indexEntryFor(tomorrow, "mini", dailies[`/daily-puzzles/${tomorrow}.json`]),
];
const months = [...new Set([monthOf(longAgo), monthOf(lastWeek), monthOf(yesterday), monthOf(today), monthOf(tomorrow)])].sort();

let indexDown = false;
const fetched: string[] = [];

/** The month the calendar is showing; every render opens on today's. */
let shownMonth = monthOf(today);

/** Pages the calendar to the month of `day`, in either direction. */
function toMonthOf(day: string) {
  const target = monthOf(day);
  while (shownMonth !== target) {
    const back = shownMonth > target;
    fireEvent.click(screen.getByRole("button", { name: back ? "Previous month" : "Next month" }));
    shownMonth = shiftMonth(shownMonth, back ? -1 : 1);
  }
}

/**
 * The calendar cell for `day`, paging to its month first: yesterday and last
 * week sit on the previous month's page during the first days of a month.
 */
function dayCell(day: string) {
  toMonthOf(day);
  return screen.getByRole("button", { name: new RegExp(`^${longDay(day, "en")}:`) });
}

function renderScreen(path = "/archive") {
  shownMonth = monthOf(today);
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ArchiveScreen />
    </MemoryRouter>,
  );
}

describe("ArchiveScreen (/archive)", () => {
  beforeEach(() => {
    fetched.length = 0;
    indexDown = false;
    bestTimes = {};
    repairOffer = null;
    savedSession = null;
    accountState = null;
    plusFlag.on = false;
    openAccount.mockClear();
    openPaywall.mockClear();
    resetDailyIndexMemory();
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      if (url === "/daily-puzzles/index.json") {
        return indexDown ? { ok: false, status: 500, json: async () => null } : { ok: true, status: 200, json: async () => ({ first: yesterday, last: tomorrow, months }) };
      }
      const month = /\/daily-puzzles\/index\/(\d{4}-\d{2})\.json$/.exec(url)?.[1];
      if (month) return { ok: true, status: 200, json: async () => entries.filter((e) => monthOf(e.day) === month) };
      const feed = FEEDS[url as keyof typeof FEEDS];
      return { ok: !!feed, status: feed ? 200 : 404, json: async () => feed ?? null };
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    navigate.mockClear();
    game.handleSoloPuzzleLoaded.mockClear();
    game.setSoloTheme.mockClear();
    game.setUrlPuzzle.mockClear();
  });

  it("opens on today, shows each daily's status, and never lists a future day", async () => {
    bestTimes = { [entries[0].identity]: 102 };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    // Only the months that have started were fetched; tomorrow's entry is filtered out.
    expect(fetched.filter((u) => u.includes("/index/")).every((u) => u <= `/daily-puzzles/index/${monthOf(today)}.json`)).toBe(true);
    expect(screen.queryByText("Not Yet")).toBeNull();
    expect(screen.getByText("1 of 5 solved · 4 to catch up on")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: new RegExp(longDay(today, "en")) })).toBeTruthy();
    expect(screen.getByText(formatDuration(102))).toBeTruthy();
    expect(screen.getByRole("button", { name: "View" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    const cell = dayCell(today);
    expect(cell.getAttribute("aria-current")).toBe("date");
    expect(cell.getAttribute("aria-label")).toContain(`Daily Mini solved in ${formatDuration(102)}`);
    expect(cell.getAttribute("aria-label")).toContain("Daily Midi unsolved");
  });

  it("opens on the day a link names, and each puzzle links to that day's leaderboard (today's without a day)", async () => {
    // From a past board's "Play this puzzle": /archive?day=<yesterday>.
    renderScreen(`/archive?day=${yesterday}`);
    await waitFor(() => expect(screen.getByText("Split Decision")).toBeTruthy());
    expect(screen.queryByText("Movie Night")).toBeNull();
    expect(screen.getByRole("link", { name: "Leaderboard for Split Decision" }).getAttribute("href")).toBe(`/daily/leaderboard/large?day=${yesterday}`);

    cleanup();
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    expect(screen.getByRole("link", { name: "Leaderboard for Movie Night" }).getAttribute("href")).toBe("/daily/leaderboard");
    expect(screen.getByRole("link", { name: "Leaderboard for Bard on Screen" }).getAttribute("href")).toBe("/daily/leaderboard/midi");

    // A day yet to come in the link is ignored: today.
    cleanup();
    renderScreen(`/archive?day=${tomorrow}`);
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    expect(screen.queryByText("Not Yet")).toBeNull();
  });

  it("picking another day lists it, and Play loads that day's puzzle straight into solo play", async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    fireEvent.click(dayCell(yesterday));
    expect(screen.getByText("Split Decision")).toBeTruthy();
    expect(screen.queryByText("Movie Night")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/solo/play"));
    expect(fetched).toContain(`/daily-puzzles/large/${yesterday}.json`);
    expect(game.handleSoloPuzzleLoaded).toHaveBeenCalledTimes(1);
    expect((game.handleSoloPuzzleLoaded.mock.calls[0] as unknown[])[0]).toMatchObject({ title: "Split Decision" });
    expect(game.setSoloTheme).toHaveBeenCalledWith("Ocean");
  });

  it("with the TV intent, a day's one action hands its puzzle to the TV layout as a deep link, and the back control returns to the chooser", async () => {
    renderScreen("/archive?intent=tv");
    await screen.findAllByRole("button", { name: /^Host .* on TV$/ });
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Race a friend/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to the TV" }).getAttribute("href")).toBe("/host/import");
    fireEvent.click(screen.getByRole("button", { name: "Host Bard on Screen on TV" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/host#puzzle=/)));
  });

  it("in pick mode, a day's one action picks its puzzle for the room", async () => {
    pickPuzzle.choose.mockClear();
    renderScreen("/archive?pick=next");
    await waitFor(() => expect(screen.getByText("Bard on Screen")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: "Pick" })[0]);
    await waitFor(() => expect(pickPuzzle.choose).toHaveBeenCalledTimes(1));
    expect(game.handleSoloPuzzleLoaded).not.toHaveBeenCalled();
  });

  it("gives a day's puzzle one Play button; racing it is asked after Play", async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText("Bard on Screen")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /Race/ })).toBeNull();
  });

  it("offers to resume the saved solo game and marks it in progress", async () => {
    savedSession = { puzzle: dailies[`/daily-puzzles/midi/${today}.json`].puzzle, playerCells: { "0,0": { letter: "C", correct: true } }, gameId: null };
    renderScreen();
    // The title appears twice: in the resume card and in today's list.
    await waitFor(() => expect(screen.getAllByText("Bard on Screen")).toHaveLength(2));
    const card = screen.getByRole("region", { name: "Pick up where you left off" });
    expect(within(card).getByText("Bard on Screen")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Resume" })).toHaveLength(2);
    expect(screen.getByText("0 of 5 solved · 5 to catch up on")).toBeTruthy();
  });

  it("marks every puzzle in the progress store in progress and resumes the most recently touched one", async () => {
    const mini = entries[0];
    const large = entries[2];
    localStorage.setItem(
      "crossword-clash:solo-progress",
      JSON.stringify({
        [mini.identity]: { key: mini.identity, cells: { "0,0": { letter: "C", correct: true } }, elapsedMs: 4000, updatedAt: 10, filled: 1, total: 8 },
        [large.identity]: { key: large.identity, cells: { "0,0": { letter: "C", correct: true }, "0,2": { letter: "T", correct: true } }, elapsedMs: 61_000, updatedAt: 20, filled: 2, total: 8 },
      }),
    );
    renderScreen();
    await waitFor(() => expect(screen.getAllByText("Split Decision")).toHaveLength(1));
    const card = screen.getByRole("region", { name: "Pick up where you left off" });
    expect(within(card).getByText("Split Decision")).toBeTruthy();
    expect(within(card).getByText(/2 of 8 filled · 1:01/)).toBeTruthy();
    // Today's mini is in progress too: its row says Resume, and the count treats both as unsolved.
    expect(screen.getAllByRole("button", { name: "Resume" })).toHaveLength(2);
    expect(screen.getByText("0 of 5 solved · 5 to catch up on")).toBeTruthy();
    const todayCell = dayCell(today);
    expect(todayCell.getAttribute("aria-label")).toContain("Daily Mini in progress");
    localStorage.clear();
  });

  it("locks days older than a week for an anonymous visitor who could sign in, and opens the account sheet", async () => {
    accountState = { available: true, ready: true, user: null, plusReady: true, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    // Today is open: Play is offered (for both of today's unsolved dailies).
    expect(screen.getAllByRole("button", { name: "Play" })).toHaveLength(2);
    const oldCell = dayCell(lastWeek);
    expect(oldCell.getAttribute("aria-label")).toContain("locked, sign in to play");
    fireEvent.click(oldCell);
    expect(screen.getByText("Old News")).toBeTruthy();
    expect(screen.getByText("Sign in to play puzzles older than 7 days")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Race a friend/ })).toBeNull();
    // The locked card's own Sign in (the site bar has one too now).
    const locked = screen.getByText("Sign in to play puzzles older than 7 days").closest("section")!;
    fireEvent.click(within(locked).getByRole("button", { name: "Sign in" }));
    expect(openAccount).toHaveBeenCalledWith({ placement: "archive" });
  });

  it("does not lock anything for a signed-in account, or where no account can be offered", async () => {
    accountState = { available: true, ready: true, user: { id: "me" }, plusReady: true, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    fireEvent.click(dayCell(lastWeek));
    expect(screen.getByText("Old News")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.queryByText(/Sign in to play/)).toBeNull();
    cleanup();

    accountState = { available: false, ready: true, user: null, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    fireEvent.click(dayCell(lastWeek));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.queryByText(/Sign in to play/)).toBeNull();
  });

  it("with Plus live: a free account plays 30 days and sees the Plus card beyond, Plus plays everything, anonymous keeps the 7-day sign-in rule", async () => {
    plusFlag.on = true;
    // A free account: 8 days ago is open, 40 days ago asks for Plus.
    accountState = { available: true, ready: true, user: { id: "me" }, plus: false, plusReady: true, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    // The backlog pitch sits up top, dated from the first published day, before any locked day is picked.
    expect(screen.getByText(/^Every daily since .+, with Plus$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "About Plus" }));
    expect(openPaywall).toHaveBeenCalledWith({ placement: "archive", feature: "archive", returnTo: "/archive" });
    openPaywall.mockClear();
    fireEvent.click(dayCell(lastWeek));
    expect(screen.getByText("Old News")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    // 40 days ago is on an earlier month's page; dayCell pages there.
    const oldCell = dayCell(longAgo);
    expect(oldCell.getAttribute("aria-label")).toContain("locked, Plus plays every day");
    fireEvent.click(oldCell);
    expect(screen.getByText("Ancient History")).toBeTruthy();
    expect(screen.getByText("Go Plus to play puzzles older than 30 days")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "About Plus" })[1]);
    expect(openPaywall).toHaveBeenCalledWith({ placement: "archive", feature: "archive" });
    expect(openAccount).not.toHaveBeenCalled();
    cleanup();

    // Plus: nothing locked, and no pitch.
    accountState = { available: true, ready: true, user: { id: "me" }, plus: true, plusReady: true, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    expect(screen.queryByText(/with Plus$/)).toBeNull();
    fireEvent.click(dayCell(longAgo));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(screen.queryByText(/Go Plus/)).toBeNull();
    cleanup();

    // Anonymous: the 7-day sign-in rule, unchanged.
    accountState = { available: true, ready: true, user: null, plus: false, plusReady: true, openAccount, openPaywall };
    renderScreen();
    await waitFor(() => expect(screen.getByText("Movie Night")).toBeTruthy());
    fireEvent.click(dayCell(lastWeek));
    expect(screen.getByText("Sign in to play puzzles older than 7 days")).toBeTruthy();
  });

  it("opens on the missed day while a streak repair is on offer: Plus is told what a solve does, a free account gets the pitch", async () => {
    plusFlag.on = true;
    repairOffer = { day: yesterday, streak: 12 };
    accountState = { available: true, ready: true, user: { id: "me" }, plus: true, plusReady: true, openAccount, openPaywall };
    const first = renderScreen();
    // The screen opened on the missed day's month, which on the 1st is last month.
    shownMonth = monthOf(yesterday);
    const row = await screen.findByTestId("archive-repair");
    expect(row.textContent).toContain("Repair your 12-day streak");
    expect(row.textContent).toContain("Solve any of this day's puzzles today");
    expect(within(row).queryByRole("button")).toBeNull();
    expect(screen.getByText("Split Decision")).toBeTruthy();
    // Another day's panel says nothing about it.
    fireEvent.click(dayCell(today));
    expect(screen.queryByTestId("archive-repair")).toBeNull();
    first.unmount();

    accountState = { ...accountState, plus: false };
    renderScreen();
    fireEvent.click(within(await screen.findByTestId("archive-repair")).getByRole("button", { name: "Repair with Plus" }));
    expect(openPaywall).toHaveBeenCalledWith({ placement: "streak-archive", feature: "streak", returnTo: "/archive" });
  });

  it("says so when the index cannot be read", async () => {
    indexDown = true;
    renderScreen();
    await waitFor(() => expect(screen.getByText("The archive couldn't be loaded right now.")).toBeTruthy());
  });
});
