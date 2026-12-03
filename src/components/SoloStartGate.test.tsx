// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import "../i18n/i18n";
import { SoloStartGate } from "./SoloStartGate";

const tick = (n: number) => { for (let i = 0; i < n; i++) act(() => { vi.advanceTimersByTime(1000); }); };

describe("SoloStartGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("counts 3, 2, 1 and then starts on its own, once", () => {
    const onStart = vi.fn();
    render(<SoloStartGate title="Mouse House" detail="5×5 · 10 clues" onStart={onStart} onBack={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Mouse House" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole("status").textContent).toBe("Starting in 2…");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onStart).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("starts at once on Start now, and leaves on Go back or Escape without starting", () => {
    const onStart = vi.fn();
    const onBack = vi.fn();
    render(<SoloStartGate title="Mouse House" onStart={onStart} onBack={onBack} />);
    fireEvent.click(screen.getByRole("button", { name: "Start now" }));
    expect(onStart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  const who = [
    { userId: "a", username: "ayang329", seconds: 97, friend: true },
    { userId: "m", username: "Minna", seconds: 125, friend: true },
    { userId: "b", username: "benthomas", seconds: 141, friend: false },
  ];
  const raceWith = (over = {}) => ({ ready: true, candidates: who, preselect: [] as string[], onPick: vi.fn(async () => true), ...over });
  const box = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

  it("Race anyone?: friends, then the leaderboard, friends ticked; the button races them, then counts saying who", async () => {
    const onStart = vi.fn();
    const race = raceWith();
    render(<SoloStartGate title="Mouse House" race={race} onStart={onStart} onBack={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Race anyone?" })).toBeTruthy();
    expect(screen.getByText("Mouse House")).toBeTruthy();
    expect(screen.getAllByRole("group").map((g) => g.querySelector("legend")?.textContent)).toEqual(["Friends", "On the leaderboard"]);
    expect([box(/ayang329/).checked, box(/Minna/).checked, box(/benthomas/).checked]).toEqual([true, true, false]);
    // Nothing counts while the player chooses.
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(box(/benthomas/));
    expect(box(/benthomas/).checked).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Race 3 solves" })); });
    expect(race.onPick).toHaveBeenLastCalledWith(["a", "m", "b"]);
    expect(screen.getByText("Racing ayang329, Minna and 1 more")).toBeTruthy();
    tick(3);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("with nobody ticked the button is Solve it; Just solve it skips the race too", () => {
    const race = raceWith();
    const { unmount } = render(<SoloStartGate title="Mouse House" race={race} onStart={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(box(/ayang329/));
    fireEvent.click(box(/Minna/));
    expect(screen.queryByRole("button", { name: "Just solve it" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Solve it" }));
    expect(race.onPick).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
    unmount();

    render(<SoloStartGate title="Mouse House" race={race} onStart={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Just solve it" }));
    expect(race.onPick).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
  });

  it("a failed load keeps the list, saying so; three ticks at most", async () => {
    const race = raceWith({ candidates: [...who, { userId: "z", username: "zed", seconds: 200, friend: false }], onPick: vi.fn().mockResolvedValueOnce(false) });
    render(<SoloStartGate title="Mouse House" race={race} onStart={vi.fn()} onBack={vi.fn()} />);
    fireEvent.click(box(/benthomas/));
    expect(box(/zed/).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Race 3 solves" })); });
    expect(screen.getByRole("alert").textContent).toBe("Couldn't load that solve. Try again.");
    expect(screen.getByRole("dialog", { name: "Race anyone?" })).toBeTruthy();
  });

  it("a Race tap that named someone ticks them alone; Go back leaves", () => {
    const onBack = vi.fn();
    render(<SoloStartGate title="Mouse House" race={raceWith({ preselect: ["m"] })} onStart={vi.fn()} onBack={onBack} />);
    expect([box(/ayang329/).checked, box(/Minna/).checked]).toEqual([false, true]);
    expect(screen.getByRole("button", { name: "Race 1 solve" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("offers the live room as a row, saying it is for friends who haven't solved it", () => {
    const live = { names: ["ben"], onChoose: vi.fn() };
    render(<SoloStartGate title="Mouse House" race={raceWith()} live={live} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("start-race-live").textContent).toBe("Live race with friendsben hasn't solved it yet");
    fireEvent.click(screen.getByTestId("start-race-live"));
    expect(live.onChoose).toHaveBeenCalledTimes(1);
  });

  it("with nobody to race but a room to make, asks Play solo or a live race", () => {
    const live = { names: [], onChoose: vi.fn() };
    render(<SoloStartGate title="Mouse House" race={raceWith({ candidates: [] })} live={live} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByText("How do you want to play?")).toBeTruthy();
    expect(screen.getByTestId("start-ask-live").textContent).toBe("Live race with friendsFriends who haven't solved it yet");
    fireEvent.click(screen.getByTestId("start-ask-live"));
    expect(live.onChoose).toHaveBeenCalledTimes(1);
  });

  it("waits for the list that decides the screen, then shows Race anyone? when it has anyone", () => {
    const live = { names: [], onChoose: vi.fn() };
    const { rerender } = render(<SoloStartGate title="Mouse House" race={raceWith({ ready: false, candidates: [] })} live={live} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("start-waiting")).toBeTruthy();
    rerender(<SoloStartGate title="Mouse House" race={raceWith()} live={live} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("start-race")).toBeTruthy();
  });

  it("with nobody to race either way, and when solo was already chosen, it is the countdown alone", () => {
    const { unmount } = render(<SoloStartGate title="Mouse House" race={raceWith({ candidates: [] })} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
    unmount();
    render(<SoloStartGate title="Mouse House" answered race={raceWith({ ready: false })} live={{ names: ["ben"], onChoose: vi.fn() }} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
    expect(screen.queryByTestId("start-ask")).toBeNull();
  });

  it("never shows the count while a list that decides the screen is awaited", () => {
    render(<SoloStartGate title="Mouse House" race={raceWith({ ready: false, candidates: [] })} onStart={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByTestId("start-waiting")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start now" })).toBeNull();
  });

  it("waits briefly for the list, then counts without it; an answer after that does not pull the card back", () => {
    const onStart = vi.fn();
    const { rerender } = render(<SoloStartGate title="Mouse House" race={raceWith({ ready: false, candidates: [] })} onStart={onStart} onBack={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toBe("Getting ready…");
    act(() => { vi.advanceTimersByTime(1200); });
    expect(screen.getByRole("status").textContent).toBe("Starting in 3…");
    rerender(<SoloStartGate title="Mouse House" race={raceWith()} onStart={onStart} onBack={vi.fn()} />);
    expect(screen.queryByTestId("start-race")).toBeNull();
    tick(3);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

});
