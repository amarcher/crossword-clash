// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "../i18n/i18n";
import type { StudioAccount } from "../hooks/useStudioAccount";
import type { LoadEvent } from "../lib/seedgrid/engineClient";
import { initialStudioState } from "../lib/seedgrid/studioState";

/**
 * The studio on a phone: one screen with a bottom tab bar (Grid · Words ·
 * Clues · More), the word-list download step on a first open, the admin
 * panels absent in the apps, and the app's own Play test and Export paths.
 */
const state: {
  account: StudioAccount;
  native: boolean;
  /** How the fake engine answers `load()`: a download with progress, straight away, or a failure (then success). */
  load: "download" | "ready" | "fail-once";
  /** What the fake engine says fits each entry (the heatmap's counts). */
  counts: Record<string, number>;
} = { account: null as unknown as StudioAccount, native: false, load: "ready", counts: {} };
const loads: number[] = [];
let failures = 0;

vi.mock("../lib/seedgrid/engineClient", () => {
  class EngineClient {
    load(onEvent?: (e: LoadEvent) => void) {
      loads.push(Date.now());
      if (state.load === "fail-once" && failures++ === 0) return Promise.reject(new Error("word list 503"));
      if (state.load === "download") {
        return new Promise<number>((resolve) => {
          setTimeout(() => {
            onEvent?.({ kind: "progress", progress: { loaded: 0, total: 7_000_000 } });
            onEvent?.({ kind: "progress", progress: { loaded: 3_500_000, total: 7_000_000 } });
            setTimeout(() => {
              onEvent?.({ kind: "list", source: "network", bytes: 7_000_000, stored: true });
              resolve(5000);
            }, 250);
          }, 0);
        });
      }
      return Promise.resolve(5000);
    }
    restart = () => Promise.resolve(5000);
    dispose = () => undefined;
    options = async () => ({ ok: true, counts: state.counts, words: [{ word: "ABCDE", score: 50 }] });
    classify = async () => ({});
    fill = async () => ({ ok: false, reason: "timeout", ms: 1 });
    skeleton = async () => ({ grid: null, attempts: 0, minScore: 50 });
  }
  return { EngineClient, STUDIO_WORD_LIST_URL: "https://abc.supabase.co/storage/v1/object/public/seedgrid/words-production.dict" };
});
const draftClueOptions = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("../lib/seedgrid/studioClaude", async (importOriginal) => ({ ...(await importOriginal<typeof import("../lib/seedgrid/studioClaude")>()), draftClueOptions }));
vi.mock("../hooks/useStudioAccount", () => ({ useStudioAccount: () => state.account }));
vi.mock("../hooks/useStudioToken", () => ({ useStudioToken: () => "", setStudioToken: () => undefined }));
const navigate = vi.fn();
vi.mock("../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => state.native, getPlatform: () => (state.native ? "ios" : "web") } }));
const exportNatively = vi.fn(async (_file: unknown) => "shared" as const);
vi.mock("../lib/nativeExport", () => ({ exportNatively: (file: unknown) => exportNatively(file), nativeExportAvailable: () => state.native }));
vi.mock("../lib/communityPuzzles", () => ({ fetchMyPuzzles: async () => [] }));
// The admin panels talk to Supabase; a heading each is all this test needs of them.
vi.mock("../components/Studio/DailyQueue", () => ({ DailyQueue: () => <h2>Daily queue</h2> }));
vi.mock("../components/Studio/Insights", () => ({ Insights: () => <h2>Insights</h2> }));
vi.mock("../components/Studio/Reports", () => ({ Reports: () => <h2>Reports</h2> }));
vi.mock("../components/Studio/StudioAccount", () => ({ StudioAccount: () => null }));

import { StudioScreen } from "./StudioScreen";

const user = { id: "u1", is_anonymous: false } as StudioAccount["user"];
function account(over: Partial<StudioAccount> = {}): StudioAccount {
  return { user, admin: false, ready: true, plus: true, plusReady: true, plusRow: null, refreshEntitlements: vi.fn(async () => {}), ...over };
}

/** A finished 5×5 (every square a letter) saved as the open draft, so Play test and Export are enabled. */
function seedCompleteDraft() {
  const s = initialStudioState(5);
  s.grid = { ...s.grid, cells: Array(25).fill("A"), locked: Array(25).fill(true) };
  s.title = "Test Puzzle";
  localStorage.setItem("crossword-clash:studio", JSON.stringify(s));
}

function matchMedia(desktop: boolean, wide = false) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({ matches: query.includes("100rem") ? wide : desktop && query.includes("min-width"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
}

/** The studio past its opening "New crossword" screen (a blank puzzle opens on it); `{ keepNew: true }` leaves it up. */
const renderStudio = (opts: { keepNew?: boolean } = {}) => {
  const utils = render(
    <MemoryRouter initialEntries={["/studio"]}>
      <StudioScreen />
    </MemoryRouter>,
  );
  const fresh = screen.queryByRole("dialog", { name: "New crossword" });
  if (fresh && !opts.keepNew) fireEvent.click(within(fresh).getByRole("button", { name: "Close" }));
  return utils;
};

const panel = (id: string) => document.getElementById(`studio-panel-${id}`) as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  state.account = account();
  state.native = false;
  state.load = "ready";
  state.counts = { "1A": 7 };
  loads.length = 0;
  failures = 0;
  navigate.mockClear();
  exportNatively.mockClear();
  matchMedia(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("StudioScreen on a phone", () => {
  it("offers AI clues from the Grid tab once the grid is full, opening the Clues tab where the draft runs", async () => {
    seedCompleteDraft();
    renderStudio();
    fireEvent.click(within(panel("grid")).getByRole("button", { name: /Draft all clues/ }));
    expect(panel("clues").hidden).toBe(false);
    await waitFor(() => expect(draftClueOptions).toHaveBeenCalledTimes(1));
  });

  it("reads out the tightest square while the heatmap is on", async () => {
    renderStudio();
    await waitFor(() => expect(within(panel("grid")).getByText(/tightest square: 7 words/)).toBeTruthy());
    fireEvent.click(within(panel("grid")).getByRole("button", { name: /Heatmap/ }));
    expect(within(panel("grid")).queryByText(/tightest square/)).toBeNull();
  });

  it("keeps the tools right under the grid, above the word chips and the clue bar, and the strip at a fixed height", async () => {
    renderStudio();
    const strip = await screen.findByRole("group", { name: "Words for 1 Across" });
    const fill = within(panel("grid")).getByRole("button", { name: "Fill" });
    // Fill comes before everything whose height changes with the selection, so it never moves.
    expect(fill.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fill.compareDocumentPosition(screen.getByLabelText("Clue for 1 Across")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.className).toMatch(/min-h-\[5\.375rem\]/);
  });

  it("holds the strip's and clue bar's place on a black square, hidden from everyone", async () => {
    renderStudio();
    await screen.findByRole("group", { name: "Words for 1 Across" });
    expect(screen.queryByTestId("under-grid-placeholder")).toBeNull();
    fireEvent.click(within(panel("grid")).getByRole("button", { name: "Toggle black square" }));
    const holder = await screen.findByTestId("under-grid-placeholder");
    expect(screen.queryByRole("group", { name: /Words for/ })).toBeNull();
    expect(holder.getAttribute("aria-hidden")).toBe("true");
    expect(holder.hasAttribute("inert")).toBe(true);
    expect(holder.className).toMatch(/invisible/);
    // The same pieces as the real thing: a strip-tall box and a two-line clue bar.
    expect(holder.querySelector(".min-h-\\[5\\.375rem\\]")).toBeTruthy();
    expect(holder.querySelector("input")).toBeTruthy();
    const fill = within(panel("grid")).getByRole("button", { name: "Fill" });
    expect(fill.compareDocumentPosition(holder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("puts Draft clues under the clue bar on a phone, never in the toolbar above it", () => {
    seedCompleteDraft();
    renderStudio();
    const draft = within(panel("grid")).getByRole("button", { name: /Draft all clues/ });
    const clueInput = within(panel("grid")).getByLabelText("Clue for 1 Across");
    expect(clueInput.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const fill = within(panel("grid")).getByRole("button", { name: "New fill" });
    expect(fill.parentElement?.contains(draft)).toBe(false);
  });

  it("writes a word from the strip under the grid without leaving the Grid tab", async () => {
    renderStudio();
    const strip = await screen.findByRole("group", { name: "Words for 1 Across" });
    fireEvent.click(await within(strip).findByRole("button", { name: "Write ABCDE" }));
    expect(panel("grid").hidden).toBe(false);
    await waitFor(() => expect(document.querySelector(".grid-shell")?.textContent).toMatch(/A.*B.*C.*D.*E/));
    // Once the entry is written the strip keeps to one link, which pulls the full list up over the tools; the grid stays on screen.
    fireEvent.click(within(strip).getByRole("button", { name: /Other words for 1 Across/ }));
    expect(screen.getByRole("dialog", { name: "Words for 1 Across" })).toBeTruthy();
    expect(panel("grid").hidden).toBe(false);
  });

  it("clues the selected entry from the bar under a finished grid, the same text the Clues tab holds", () => {
    seedCompleteDraft();
    renderStudio();
    fireEvent.change(within(panel("grid")).getByLabelText("Clue for 1 Across"), { target: { value: "Shout of discovery" } });
    expect((within(panel("clues")).getByLabelText("Clue for 1 across") as HTMLInputElement).value).toBe("Shout of discovery");
  });

  it("shows one tab at a time and switches panels from the bottom bar", async () => {
    renderStudio();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Grid", "Clues", "More"]);
    expect(screen.getByRole("tab", { name: "Grid" }).getAttribute("aria-selected")).toBe("true");
    expect(panel("grid").hidden).toBe(false);
    expect(panel("clues").hidden).toBe(true);
    expect(panel("more").hidden).toBe(true);
    // The grid, its title and toolbar are on the first tab; Play test and Export are not (they live under More).
    expect(within(panel("grid")).getByRole("grid", { name: "Puzzle grid" })).toBeTruthy();
    expect(within(panel("grid")).getByLabelText("Title")).toBeTruthy();
    expect(within(panel("grid")).getByRole("button", { name: /Fill/ })).toBeTruthy();
    expect(within(panel("grid")).queryByRole("button", { name: /Play test/ })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Clues" }));
    expect(panel("clues").hidden).toBe(false);
    expect(within(panel("clues")).getByRole("heading", { name: "Clues" })).toBeTruthy();
    // Export belongs to More on a phone.
    expect(within(panel("clues")).queryByRole("button", { name: /Export/ })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "More" }));
    expect(panel("more").hidden).toBe(false);
    const more = within(panel("more"));
    expect(more.getByRole("heading", { name: "My puzzles" })).toBeTruthy();
    expect(more.getByRole("heading", { name: "Theme entries" })).toBeTruthy();
    expect(more.getByRole("heading", { name: "Rules" })).toBeTruthy();
    expect(more.getByRole("button", { name: /Play test/ })).toBeTruthy();
    expect(more.getByRole("button", { name: /Export \.ipuz/ })).toBeTruthy();
    expect(more.getByRole("button", { name: /Export \.puz/ })).toBeTruthy();
  });

  it("writes a word from the pulled-up list with the grid still in view, and the list stays up", async () => {
    renderStudio();
    const strip = await screen.findByRole("group", { name: "Words for 1 Across" });
    fireEvent.click(await within(strip).findByRole("button", { name: /All 1 words/ }));
    const sheet = screen.getByRole("dialog", { name: "Words for 1 Across" });
    fireEvent.click(await within(sheet).findByRole("button", { name: "ABCDE" }));
    expect(screen.getByRole("tab", { name: "Grid" }).getAttribute("aria-selected")).toBe("true");
    const cells = within(panel("grid")).getAllByRole("gridcell");
    expect(cells.slice(0, 5).map((c) => c.textContent?.replace(/\d/g, ""))).toEqual(["A", "B", "C", "D", "E"]);
    expect(screen.getByRole("dialog", { name: "Words for 1 Across" })).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Close the word list" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves between entries from the clue bar, by its arrows or a sideways swipe, across then down and around", () => {
    renderStudio();
    const grid = within(panel("grid"));
    expect(grid.getByLabelText("Clue for 1 Across")).toBeTruthy();
    fireEvent.click(grid.getByRole("button", { name: "Next entry" }));
    expect(grid.getByLabelText("Clue for 6 Across")).toBeTruthy();
    fireEvent.click(grid.getByRole("button", { name: "Previous entry" }));
    fireEvent.click(grid.getByRole("button", { name: "Previous entry" }));
    expect(grid.getByLabelText("Clue for 5 Down")).toBeTruthy();
    // A swipe right goes back, a swipe left forward; a short or mostly vertical drag does nothing.
    const bar = grid.getByLabelText("Clue for 5 Down").closest("div.touch-pan-y")!;
    fireEvent.pointerDown(bar, { pointerType: "touch", clientX: 300, clientY: 10 });
    fireEvent.pointerUp(bar, { pointerType: "touch", clientX: 200, clientY: 14 });
    expect(grid.getByLabelText("Clue for 1 Across")).toBeTruthy();
    fireEvent.pointerDown(bar, { pointerType: "touch", clientX: 100, clientY: 10 });
    fireEvent.pointerUp(bar, { pointerType: "touch", clientX: 120, clientY: 90 });
    expect(grid.getByLabelText("Clue for 1 Across")).toBeTruthy();
  });

  it("offers Fill from the start and disables it, saying why, when an entry has no word that fits", async () => {
    renderStudio();
    const fill = () => within(panel("grid")).getByRole("button", { name: /^Fill$/ }) as HTMLButtonElement;
    await waitFor(() => expect(fill().disabled).toBe(false));
    cleanup();
    state.counts = { "1A": 0 };
    renderStudio();
    expect(await within(panel("grid")).findByText(/No word fits 1 Across/)).toBeTruthy();
    expect(fill().disabled).toBe(true);
  });

  it("shows the word-list download with progress on a first open, then the word count", async () => {
    state.load = "download";
    renderStudio();
    await waitFor(() => expect(screen.getByRole("progressbar", { name: "Word list download" })).toBeTruthy());
    expect(screen.getByText("Downloading the word list")).toBeTruthy();
    expect(screen.getByText(/7 MB, once per device/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50"));
    await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(screen.getByText("5,000 words")).toBeTruthy();
  });

  it("offers a retry when the list cannot be downloaded, and the editor stays on screen", async () => {
    state.load = "fail-once";
    renderStudio();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("couldn't download its word list");
    expect(alert.textContent).toContain("word list 503");
    // Not a blank screen: the grid is there, Fill just waits for the list.
    expect(screen.getByRole("grid", { name: "Puzzle grid" })).toBeTruthy();
    expect((screen.getByRole("button", { name: /Fill/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(loads).toHaveLength(2);
    await waitFor(() => expect((screen.getByRole("button", { name: /Fill/ }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("never renders the admin panels in a mobile build, even for an admin; the web phone layout keeps them under More", () => {
    state.account = account({ admin: true });
    renderStudio();
    fireEvent.click(screen.getByRole("tab", { name: "More" }));
    expect(within(panel("more")).getByRole("heading", { name: "Daily queue" })).toBeTruthy();
    expect(within(panel("more")).getByRole("heading", { name: "Insights" })).toBeTruthy();
    cleanup();

    vi.stubEnv("MODE", "mobile");
    renderStudio();
    fireEvent.click(screen.getByRole("tab", { name: "More" }));
    expect(screen.queryByRole("heading", { name: "Daily queue" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Insights" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Reports" })).toBeNull();
    expect(within(panel("more")).getByRole("heading", { name: "My puzzles" })).toBeTruthy();
  });

  it("in the app, Play test hands the puzzle to the solver in place and Export goes through the share sheet", async () => {
    seedCompleteDraft();
    state.native = true;
    renderStudio();
    fireEvent.click(screen.getByRole("tab", { name: "More" }));
    const more = within(panel("more"));
    fireEvent.click(more.getByRole("button", { name: /Play test/ }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0]).toMatch(/^\/#puzzle=/);

    fireEvent.click(more.getByRole("button", { name: /Export \.ipuz/ }));
    await waitFor(() => expect(exportNatively).toHaveBeenCalledTimes(1));
    const file = exportNatively.mock.calls[0][0] as unknown as { name: string; bytes: Uint8Array; title: string };
    expect(file.name).toBe("testpuzzle.ipuz");
    expect(file.title).toBe("Test Puzzle");
    expect(JSON.parse(new TextDecoder().decode(file.bytes)).title).toBe("Test Puzzle");

    fireEvent.click(more.getByRole("button", { name: /Export \.puz/ }));
    await waitFor(() => expect(exportNatively).toHaveBeenCalledTimes(2));
    const puz = exportNatively.mock.calls[1][0] as unknown as { name: string; bytes: Uint8Array };
    expect(puz.name).toBe("testpuzzle.puz");
    expect(new TextDecoder("latin1").decode(puz.bytes.subarray(2, 14))).toBe("ACROSS&DOWN\0");
  });

  it("on the web, Play test opens a new tab and Export downloads a file", () => {
    seedCompleteDraft();
    const open = vi.fn();
    vi.stubGlobal("open", open);
    const createObjectURL = vi.fn(() => "blob:puzzle");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderStudio();
    fireEvent.click(screen.getByRole("tab", { name: "More" }));
    const more = within(panel("more"));
    fireEvent.click(more.getByRole("button", { name: /Play test/ }));
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/#puzzle=/), "_blank", "noopener");
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(more.getByRole("button", { name: /Export \.ipuz/ }));
    return waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(exportNatively).not.toHaveBeenCalled();
      click.mockRestore();
    });
  });
});

describe("StudioScreen on a desktop", () => {
  it("keeps the three-column desk with no tab bar, Play test in the toolbar and Export in the clue panel", () => {
    matchMedia(true);
    renderStudio();
    expect(screen.queryByRole("tablist", { name: "Studio sections" })).toBeNull();
    const grid = screen.getByRole("region", { name: "Grid" });
    expect(within(grid).getByRole("button", { name: /Play test/ })).toBeTruthy();
    // The clues share the right column with the word list, a tab each; both stay mounted.
    // A hidden panel has no accessible name, so find it by the id its tab points at.
    const clues = document.getElementById(screen.getByRole("tab", { name: /^Clues/ }).getAttribute("aria-controls")!)!;
    expect(clues.hidden).toBe(true);
    expect(within(clues).getByRole("button", { name: /Export \.ipuz/, hidden: true })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "My puzzles" })).toBeTruthy();
  });

  it("switches the right column between the words and the clues", () => {
    matchMedia(true);
    renderStudio();
    const tabs = screen.getByRole("tablist", { name: "Words or clues" });
    expect(screen.getByRole("tabpanel", { name: "Words" })).toBeTruthy();
    fireEvent.click(within(tabs).getByRole("tab", { name: /Clues/ }));
    expect(screen.getByRole("tabpanel", { name: /Clues/ })).toBeTruthy();
    expect(screen.queryByRole("tabpanel", { name: "Words" })).toBeNull();
  });

  it("shows the words and the clues side by side, with no tabs, on a window wider than any iPad", () => {
    matchMedia(true, true);
    renderStudio();
    expect(screen.queryByRole("tablist", { name: "Words or clues" })).toBeNull();
    expect(screen.getByRole("region", { name: "Words" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Clues" })).getByRole("button", { name: /Export \.ipuz/ })).toBeTruthy();
  });
});
