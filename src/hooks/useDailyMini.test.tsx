// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDailyFeedMemory } from "../lib/dailyFeed";
import { puzzleToTransferFormat } from "../lib/puzzleUrl";
import { currentDailyMini } from "../lib/dailyFeed";
import { useDailyPuzzle, useToday } from "./useDailyMini";

/** A feed that answers every day's midi with a puzzle titled after the day. */
function feedByDay() {
  const base = puzzleToTransferFormat(currentDailyMini(new Date(2026, 0, 1)).puzzle);
  return vi.fn(async (url: string) => {
    const day = /(\d{4}-\d{2}-\d{2})\.json/.exec(url)?.[1] ?? "none";
    return { ok: true, status: 200, json: async () => ({ puzzle: { ...base, title: `Midi ${day}` } }) };
  });
}

describe("the dailies follow the calendar while the page stays open", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    resetDailyFeedMemory();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("names the new day when the page comes back to the foreground", () => {
    vi.setSystemTime(new Date(2026, 10, 28, 22, 0));
    const { result } = renderHook(() => useToday());
    expect(result.current).toBe("2026-11-28");
    vi.setSystemTime(new Date(2026, 10, 29, 22, 11));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe("2026-11-29");
  });

  it("replaces yesterday's midi with today's on a menu left mounted overnight", async () => {
    const fetchMock = feedByDay();
    vi.stubGlobal("fetch", fetchMock);
    vi.setSystemTime(new Date(2026, 10, 28, 22, 0));
    const { result } = renderHook(() => useDailyPuzzle("midi"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current?.puzzle.title).toBe("Midi 2026-11-28");

    // The app sat in the background until the next evening.
    vi.setSystemTime(new Date(2026, 10, 29, 22, 11));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current?.puzzle.title).toBe("Midi 2026-11-29");
  });

  it("notices midnight on a page that never left the foreground", async () => {
    vi.stubGlobal("fetch", feedByDay());
    vi.setSystemTime(new Date(2026, 10, 28, 23, 59, 30));
    const { result } = renderHook(() => useDailyPuzzle("midi"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current?.puzzle.title).toBe("Midi 2026-11-28");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    expect(result.current?.puzzle.title).toBe("Midi 2026-11-29");
  });
});
