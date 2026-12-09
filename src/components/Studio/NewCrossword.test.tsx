// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyGrid } from "../../lib/seedgrid/grid";
import { NewCrossword, type LayoutOutcome } from "./NewCrossword";

const ideas = vi.hoisted(() => ({ fetchThemeIdeas: vi.fn() }));
vi.mock("../../lib/seedgrid/themeIdeas", async (orig) => ({ ...(await orig<typeof import("../../lib/seedgrid/themeIdeas")>()), fetchThemeIdeas: ideas.fetchThemeIdeas }));
vi.mock("../../hooks/useStudioToken", () => ({ useStudioToken: () => "" }));

const FOUND = [
  { answer: "TOUCHDOWNUNDER", display: "Touchdown Under", why: "touchdown + Down Under" },
  { answer: "GOALPOSTMALONE", display: "Goal Post Malone", why: "goal post + Post Malone" },
  { answer: "FIRSTDOWNBEAT", display: "First Downbeat", why: "first down + downbeat" },
];

function setup(over: Partial<Parameters<typeof NewCrossword>[0]> = {}) {
  const layOut = vi.fn(async (size: number): Promise<LayoutOutcome> => ({ grid: emptyGrid(size, size), minScore: 50 }));
  const onStart = vi.fn();
  const onClose = vi.fn();
  const onOpen = vi.fn();
  render(<NewCrossword initialSize={7} recent={[]} engineReady access={{ admin: false, plus: true }} layOut={layOut} onStart={onStart} onOpen={onOpen} onClose={onClose} desktop={false} {...over} />);
  return { layOut, onStart, onClose, onOpen };
}
const size = () => screen.getByRole("group", { name: "Grid size" }).querySelector("output")?.textContent;

beforeEach(() => ideas.fetchThemeIdeas.mockReset().mockResolvedValue(FOUND));
afterEach(cleanup);

describe("NewCrossword", () => {
  it("takes any size from 5 to 15, by the stepper or a shortcut, and starts an empty grid", () => {
    const { onStart } = setup();
    expect(size()).toBe("7×7");
    fireEvent.click(screen.getByRole("button", { name: "One larger" }));
    expect(size()).toBe("8×8");
    fireEvent.click(screen.getByRole("button", { name: /Full/ }));
    expect(size()).toBe("15×15");
    expect((screen.getByRole("button", { name: "One larger" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Mini/ }));
    expect((screen.getByRole("button", { name: "One smaller" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Start with an empty 5×5" }));
    expect(onStart).toHaveBeenCalledWith({ size: 5, grid: null, minScore: undefined, theme: "" });
  });

  it("on a phone lays the typed words out as a second step, with another layout and a way back", async () => {
    const { layOut, onStart } = setup();
    fireEvent.change(screen.getByLabelText(/WORDS TO BUILD AROUND/), { target: { value: "candles, present" } });
    expect(within(screen.getByRole("list", { name: "Words read" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["CANDLES 7", "PRESENT 7"]);
    expect(screen.getByText("Two 7s mirror each other.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lay out a 7×7 grid" }));
    await waitFor(() => expect(layOut).toHaveBeenCalledWith(7, ["CANDLES", "PRESENT"]));
    await screen.findByRole("img", { name: "A 7 by 7 grid laid out around your words" });
    fireEvent.click(screen.getByRole("button", { name: /Another layout/ }));
    await waitFor(() => expect(layOut).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole("button", { name: "Start building" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ size: 7, theme: "", minScore: 50 }));
    expect(onStart.mock.calls[0][0].grid).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change words" }));
    expect(screen.getByLabelText(/WORDS TO BUILD AROUND/)).toBeTruthy();
  });

  it("grows the grid to the longest word, and says what the engine said when nothing lays out", async () => {
    const { layOut } = setup({ initialSize: 5 });
    layOut.mockResolvedValueOnce({ grid: null, minScore: 50, message: "No 8×8 layout holds these words." });
    fireEvent.change(screen.getByLabelText(/WORDS TO BUILD AROUND/), { target: { value: "starfish" } });
    expect(screen.getByText("The longest answer has 8 letters, so the grid will be 8×8.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lay out a 8×8 grid" }));
    expect(await screen.findByText("No 8×8 layout holds these words.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Start building" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks a big grid for a mashup, lists answers by length, and won't offer one that repeats a picked word", async () => {
    const { onStart } = setup({ initialSize: 15 });
    expect(screen.getByRole("button", { name: "Mashup" }).getAttribute("aria-pressed")).toBe("true");
    const find = screen.getByRole("button", { name: "Find theme answers" }) as HTMLButtonElement;
    expect(find.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Football × Music" }));
    fireEvent.click(find);
    const first = await screen.findByRole("checkbox", { name: /Touchdown Under/ });
    expect(ideas.fetchThemeIdeas).toHaveBeenCalledWith(expect.anything(), { kind: "mashup", a: "Football", b: "Music" }, 15, []);
    expect(screen.getByRole("group", { name: "14 LETTERS" })).toBeTruthy();
    fireEvent.click(first);
    const clash = screen.getByRole("checkbox", { name: /First Downbeat/ }) as HTMLInputElement;
    expect(clash.disabled).toBe(true);
    expect(screen.getByText("Shares DOWN with TOUCHDOWNUNDER")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Goal Post Malone/ }));
    expect(screen.getByText("Two 14s mirror each other.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lay out a 15×15 grid" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start building" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ size: 15, theme: "Football × Music" }));
  });

  it("More ideas asks again without what was offered and keeps the picks; My words is the plain box", async () => {
    setup({ initialSize: 11 });
    fireEvent.click(screen.getByRole("button", { name: "One theme" }));
    fireEvent.change(screen.getByLabelText("Theme"), { target: { value: "Things that fly" } });
    ideas.fetchThemeIdeas.mockResolvedValueOnce([{ answer: "PAPERPLANE", display: "Paper plane", why: "folded" }]);
    fireEvent.click(screen.getByRole("button", { name: "Find theme answers" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Paper plane/ }));
    ideas.fetchThemeIdeas.mockResolvedValueOnce([{ answer: "HOTAIRBALLOON".slice(0, 10), display: "Hot air ball", why: "drifts" }]);
    fireEvent.click(screen.getByRole("button", { name: /More ideas/ }));
    await screen.findByRole("checkbox", { name: /Hot air ball/ });
    expect(ideas.fetchThemeIdeas).toHaveBeenLastCalledWith(expect.anything(), { kind: "theme", theme: "Things that fly" }, 11, ["PAPERPLANE"]);
    expect((screen.getByRole("checkbox", { name: /Paper plane/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "My words" }));
    expect(screen.getByLabelText(/YOUR THEME ANSWERS/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("says so when nobody may ask the AI or the request fails, and still offers the empty grid", async () => {
    const { onStart } = setup({ initialSize: 15, access: { admin: false, plus: false } });
    fireEvent.click(screen.getByRole("button", { name: "Football × Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Find theme answers" }));
    expect(screen.getByRole("alert").textContent).toContain("Sign in with Plus");
    expect(ideas.fetchThemeIdeas).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Skip, start with an empty grid" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ size: 15, grid: null }));
    cleanup();
    setup({ initialSize: 15 });
    ideas.fetchThemeIdeas.mockRejectedValueOnce(new Error("Too many AI requests this hour. Try again later."));
    fireEvent.click(screen.getByRole("button", { name: "Football × Music" }));
    fireEvent.click(screen.getByRole("button", { name: "Find theme answers" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many AI requests");
  });

  it("on a wide screen is a dialog whose grid follows the words; a recent puzzle opens from it; Escape and the backdrop close", async () => {
    vi.useFakeTimers();
    const recent = [{ id: "p1", updatedAt: 1, state: { title: "Make a Wish", grid: emptyGrid(7, 7) } }] as never;
    const { layOut, onOpen, onClose } = setup({ desktop: true, recent });
    fireEvent.click(screen.getByRole("button", { name: /Make a Wish/ }));
    expect(onOpen).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/WORDS TO BUILD AROUND/), { target: { value: "candles, present" } });
    expect(layOut).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(layOut).toHaveBeenCalledWith(7, ["CANDLES", "PRESENT"]);
    expect((screen.getByRole("button", { name: "Start building" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("new-crossword-backdrop"));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "New crossword" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
