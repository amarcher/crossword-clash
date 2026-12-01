import { useEffect, useState } from "react";
import { useHydrated } from "../lib/hydration";
import { todayKey, todaysDailySlot } from "../lib/dailyLeaderboard";
import { DAILY_SLOTS, knownDailyPuzzle, refreshDailyPuzzle, resolveDailyPuzzle, type DailySlot } from "../lib/dailyFeed";
import type { DailyMini } from "../lib/dailyMinis";
import type { Puzzle } from "../types/puzzle";

/** How often an open page checks whether the local day has changed. */
const DAY_CHECK_MS = 60_000;

/**
 * The local calendar day, kept current while the page stays open: re-read
 * when the page comes back to the foreground and once a minute. An app left
 * in the background overnight is the same mounted menu the next evening, and
 * without this it went on showing yesterday's dailies (solved, if the player
 * had solved them) until the app was restarted.
 */
export function useToday(): string {
  const [day, setDay] = useState(() => todayKey());
  useEffect(() => {
    const check = () => setDay(todayKey());
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    const timer = setInterval(check, DAY_CHECK_MS);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      clearInterval(timer);
    };
  }, []);
  return day;
}

/**
 * Today's puzzle in a daily slot. Undefined only while the feed is being
 * asked for the first time today; null when the slot has no puzzle today
 * (only the large can be null — the mini falls back to the bundled rotation).
 */
export function useDailyPuzzle(slot: DailySlot): DailyMini | null | undefined {
  // The prerendered menu carries the placeholder (the answer is date-dependent
  // and per-visitor), so hydration starts unknown too; the effect below reads
  // the cached answer right after.
  const hydrated = useHydrated();
  const [daily, setDaily] = useState<DailyMini | null | undefined>(() => (hydrated ? knownDailyPuzzle(slot) : undefined));
  const unknown = daily === undefined;
  const day = useToday();

  useEffect(() => {
    // Re-read synchronously on a slot change so the previous slot's puzzle
    // never shows under the new slot's name, and on a new day so yesterday's
    // puzzle never stands in for today's.
    const ready = knownDailyPuzzle(slot);
    setDaily(ready);
    let alive = true;
    if (ready !== undefined) {
      // A remembered puzzle paints at once; a copy corrected since (dailyFeed's PRESENT_TTL_MS) replaces it.
      void refreshDailyPuzzle(slot).then((fresh) => {
        if (alive && fresh) setDaily(fresh);
      });
      return () => {
        alive = false;
      };
    }
    void resolveDailyPuzzle(slot).then((resolved) => {
      if (alive) setDaily(resolved);
    });
    return () => {
      alive = false;
    };
  }, [slot, unknown, day]);

  return daily;
}

/**
 * Today's daily mini — the remote feed's when it has one, else the bundled
 * rotation. Null only while the feed is being asked for the first time today.
 */
export function useDailyMini(): DailyMini | null {
  return useDailyPuzzle("mini") ?? null;
}

/**
 * Which daily the loaded puzzle is ("mini", "midi", "large", or null). Re-checks
 * once every slot's feed has answered, so a player who arrived straight on
 * a play screen (a race joiner, a refresh) is still matched against the
 * feed's puzzles.
 */
export function useTodaysDailySlot(
  puzzle: Pick<Puzzle, "title" | "width" | "height" | "cells"> | null,
): DailySlot | null {
  const [slot, setSlot] = useState(() => todaysDailySlot(puzzle));
  const day = useToday();

  useEffect(() => {
    let alive = true;
    setSlot(todaysDailySlot(puzzle));
    void Promise.all(DAILY_SLOTS.map((s) => resolveDailyPuzzle(s))).then(() => {
      if (alive) setSlot(todaysDailySlot(puzzle));
    });
    return () => {
      alive = false;
    };
  }, [puzzle, day]);

  return slot;
}

/** Whether the loaded puzzle is one of today's dailies. */
export function useIsTodaysDaily(
  puzzle: Pick<Puzzle, "title" | "width" | "height" | "cells"> | null,
): boolean {
  return useTodaysDailySlot(puzzle) !== null;
}
