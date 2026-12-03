/**
 * Cross-day daily leaderboards — one per daily slot (mini, large).
 *
 * One row per (day, slot, user) in the Supabase `daily_results` table: the
 * player's best finish time on that calendar day's daily in that slot, whether
 * it came from a solo solve or a live race. Everything that *decides* a value — the day key,
 * "is this puzzle today's daily?", and competition ranking — is a PURE function
 * here, unit-tested in dailyLeaderboard.test.ts. The Supabase I/O at the bottom
 * degrades to a no-op / empty board when the client isn't configured, so the
 * offline solo path is untouched.
 */

import type { User } from "@supabase/supabase-js";
import { fetchRaceVisibility } from "./race";
import { Capacitor } from "@capacitor/core";
import { supabase } from "./supabaseClient";
import { isTestDevice } from "./testDevice";
import { dayKey, puzzleIdentity } from "./soloStats";
import { DAILY_SLOTS, currentDailyPuzzle, type DailySlot } from "./dailyFeed";
import type { Puzzle } from "../types/puzzle";
import { displayableName } from "./nameFilter";
import { isRealPlayerName } from "./playerName";

// --- Types ---

export type DailyMode = "solo" | "race";

export interface DailyResultEntry {
  userId: string;
  displayName: string;
  mode: DailyMode;
  /** Finish time, whole seconds. */
  seconds: number;
  /**
   * False when the time was made in solo play with Autocheck off (letters
   * typed freely, judged at the end — soloSettings.ts); the board marks such
   * rows. Absent means on: every row before 2026-10-28, and every race.
   */
  autocheck?: boolean;
}

export interface RankedDailyEntry extends DailyResultEntry {
  /** 1-based placement using standard competition ranking ("1224"). */
  rank: number;
  /**
   * The viewer's own time shown on a board it was never posted to: where it
   * would have placed (see `withUnpostedTime`). Display only; no row exists.
   */
  unposted?: boolean;
}

/**
 * A daily finish the viewer just made, held in GameContext while (and after)
 * it is posted, so the board can wait for the round trip instead of racing
 * it, and can show the viewer's own row before the server answers.
 *
 * A finish made under the anonymous default name is parked here *unposted*
 * (`posted: false`): the row exists on this device only until the finisher
 * signs it (`signDailyResult`), so the public board never fills with
 * "Player" rows.
 */
/** A board: one per daily slot, plus the Plus bonus puzzle's (migration 20261120000000_bonus_board.sql). */
export type BoardSlot = DailySlot | "bonus";

export interface PendingDailyResult {
  day: string;
  slot: BoardSlot;
  entry: DailyResultEntry;
  /** The room the finish came from (a race); null for a solo finish. */
  gameId: string | null;
  /** Whether the finish was sent to the board (or is on its way). */
  posted: boolean;
  /** A held solo finish cannot be posted by the name form or sharing. */
  postingHold?: "checking" | "disabled" | "unavailable";
  /** Resolves once the submission has finished (it never rejects). */
  settled: Promise<void>;
}

// --- Pure ---

/** The leaderboard day key for a given moment — local calendar day, matching
 *  the daily-mini rotation (dayNumber in dailyMinis.ts uses local Y/M/D). */
export function todayKey(now: Date = new Date()): string {
  return dayKey(now);
}

/**
 * Which daily a loaded puzzle IS for the given moment — "mini", "midi", "large", or
 * null for neither. Compared by puzzle identity (title + dimensions +
 * solution grid), so an imported copy of an unrelated puzzle can never post
 * to a daily board. A slot whose feed hasn't answered yet can't match; the
 * hooks re-check once it has.
 */
export function todaysDailySlot(
  puzzle: Pick<Puzzle, "title" | "width" | "height" | "cells"> | null,
  now: Date = new Date(),
): DailySlot | null {
  if (!puzzle) return null;
  const identity = puzzleIdentity(puzzle);
  for (const slot of DAILY_SLOTS) {
    const daily = currentDailyPuzzle(slot, now);
    if (daily && puzzleIdentity(daily.puzzle) === identity) return slot;
  }
  return null;
}

/** Whether a loaded puzzle is one of today's dailies. */
export function isTodaysDaily(
  puzzle: Pick<Puzzle, "title" | "width" | "height" | "cells"> | null,
  now: Date = new Date(),
): boolean {
  return todaysDailySlot(puzzle, now) !== null;
}

/** The leaderboard route for a slot; the mini keeps its original URL, the bonus has its own page. */
export function leaderboardPath(slot: BoardSlot, day?: string | null): string {
  const path = slot === "bonus" ? "/bonus/leaderboard" : slot === "mini" ? "/daily/leaderboard" : `/daily/leaderboard/${slot}`;
  return day ? `${path}?day=${day}` : path;
}

/**
 * The apps' slide for a switch between board tabs. The boards are siblings, so
 * their paths say nothing about which way to go: Daily Plus → Midi → Daily Plus
 * slid in from the right both times (Andrew, 2026-12-03). The tabs keep a trail
 * of the boards left behind, in the history entry's state (they replace the
 * entry): a board on the trail is a step back and pops the trail to it; any
 * other board is a step forward and pushes the one being left.
 */
export function boardTabMove(
  trail: readonly string[],
  current: string,
  target: string,
): { direction: "forward" | "back"; trail: string[] } {
  const at = trail.lastIndexOf(target);
  if (at >= 0) return { direction: "back", trail: trail.slice(0, at) };
  return { direction: "forward", trail: [...trail, current] };
}

/** The tab trail kept in a board's history state, or none. */
export function boardTrailOf(state: unknown): string[] {
  const trail = (state as { boardTrail?: unknown } | null)?.boardTrail;
  return Array.isArray(trail) ? trail.filter((p): p is string => typeof p === "string") : [];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The past day a board link asks for (`?day=YYYY-MM-DD`), or null for today's
 * board: a missing, malformed or impossible date, today itself, a day yet to
 * come, and a day before the first published daily (`first`, when known) all
 * mean today. Days are local calendar days, as everywhere on the board.
 */
export function boardDay(param: string | null | undefined, today: string, first?: string | null): string | null {
  if (!param || !DAY.test(param)) return null;
  const [y, m, d] = param.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (dayKey(date) !== param) return null; // 2026-02-31 and the like
  if (param >= today) return null;
  if (first && param < first) return null;
  return param;
}

/** `day` moved by `delta` calendar days (local), as "YYYY-MM-DD". */
export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + delta));
}

/**
 * Where a time would have placed on a board it is not on: one past every
 * faster time (a tie shares the rank), out of the board plus this one.
 */
export function wouldHaveRanked(entries: readonly DailyResultEntry[], seconds: number): { rank: number; of: number } {
  return { rank: 1 + entries.filter((e) => e.seconds < seconds).length, of: entries.length + 1 };
}

/**
 * A board with the viewer's unposted time slotted in where it would have
 * placed, marked `unposted`. The posted rows keep their own ranks: nothing
 * about the board changes, the viewer only sees where they would stand
 * (Andrew, 2026-11-10: a past day's board "doesn't write to it because you
 * only have that day to do the daily"). A viewer already on the board gets
 * the board back unchanged.
 */
export function withUnpostedTime(entries: readonly RankedDailyEntry[], mine: DailyResultEntry | null): RankedDailyEntry[] {
  if (!mine || entries.some((e) => e.userId === mine.userId)) return [...entries];
  const { rank } = wouldHaveRanked(entries, mine.seconds);
  const at = entries.findIndex((e) => e.seconds > mine.seconds);
  const row: RankedDailyEntry = { ...mine, rank, unposted: true };
  return at < 0 ? [...entries, row] : [...entries.slice(0, at), row, ...entries.slice(at)];
}

/**
 * Sort by time ascending and assign standard competition ranks — ties share a
 * rank and the next distinct time skips past them (1, 2, 2, 4).
 */
export function rankEntries(entries: readonly DailyResultEntry[]): RankedDailyEntry[] {
  const sorted = [...entries].sort((a, b) => a.seconds - b.seconds);
  let lastSeconds: number | null = null;
  let lastRank = 0;
  return sorted.map((e, i) => {
    const rank = e.seconds === lastSeconds ? lastRank : i + 1;
    lastSeconds = e.seconds;
    lastRank = rank;
    return { ...e, rank };
  });
}

/**
 * The board with the viewer's own finish folded in: a fetched row for the
 * same user keeps its name but never a slower time than the finish just
 * made; a missing row (replication lag, a failed post) is added. Re-ranked.
 */
export function mergeOwnResult(
  entries: readonly RankedDailyEntry[],
  own: DailyResultEntry | null | undefined,
): RankedDailyEntry[] {
  if (!own) return [...entries];
  const plain: DailyResultEntry[] = entries.map(({ rank: _rank, ...e }) => e);
  const mine = plain.find((e) => e.userId === own.userId);
  if (mine) {
    if (own.seconds < mine.seconds) {
      mine.seconds = own.seconds;
      mine.mode = own.mode;
      mine.autocheck = own.autocheck;
    }
  } else {
    plain.push({ ...own });
  }
  return rankEntries(plain);
}

/**
 * The origins whose finishes go on the public board. Vercel preview
 * deployments and local dev share the production Supabase project, so a
 * test solve on either would otherwise land on the live leaderboard (one
 * did, on 2026-10-27). The native apps serve from a local WebView origin
 * and always post.
 */
export const BOARD_ORIGINS: readonly string[] = ["https://crosswordclash.com", "https://www.crosswordclash.com"];

/** Whether a page served from `origin` (or a native app) posts to the board. */
export function boardPostsFrom(origin: string, native: boolean): boolean {
  return native || BOARD_ORIGINS.includes(origin);
}

/** Whether this page posts to the board — production and the apps only, never a test device. */
export function boardPostsHere(): boolean {
  if (isTestDevice()) return false;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return boardPostsFrom(origin, Capacitor.isNativePlatform());
}

/** Whether a pending finish belongs to the board being shown. */
export function pendingResultFor(
  pending: PendingDailyResult | null | undefined,
  day: string,
  slot: BoardSlot,
): PendingDailyResult | null {
  return pending && pending.day === day && pending.slot === slot ? pending : null;
}

/**
 * A submission only replaces an existing result when it is strictly faster.
 */
export function shouldReplace(existingSeconds: number | null, newSeconds: number): boolean {
  if (!Number.isFinite(newSeconds) || newSeconds < 0) return false;
  return existingSeconds == null || newSeconds < existingSeconds;
}

// --- Impure: Supabase I/O (no-ops offline) ---

export interface SubmitDailyResultInput {
  day: string;
  /** Which daily board; defaults to the mini. */
  slot?: BoardSlot;
  userId: string;
  displayName: string;
  mode: DailyMode;
  seconds: number;
  gameId?: string | null;
  /** Solo with Autocheck off → false; omitted (races, older callers) means on. */
  autocheck?: boolean;
}

/**
 * Record a daily finish: the player's first for the day, never replaced.
 * Best-effort: failures are logged and swallowed — a leaderboard hiccup must
 * never break the completion flow. A no-op off the production origin
 * (`boardPostsHere`), so previews and dev never write to the live board.
 */
export async function submitDailyResult(input: SubmitDailyResultInput): Promise<void> {
  if (!supabase || !boardPostsHere()) return;
  const seconds = Math.max(0, Math.floor(input.seconds));
  const slot = input.slot ?? "mini";
  try {
    const { data: existing } = await supabase
      .from("daily_results")
      .select("id, seconds")
      .eq("day", input.day)
      .eq("slot", slot)
      .eq("user_id", input.userId)
      .maybeSingle();

    // The board takes a player's first solve of the day's puzzle (Andrew,
    // 2026-11-19): a later one was made knowing the answers, so a time already
    // there stands, whatever the new one is.
    if (existing) return;
    if (!shouldReplace(null, seconds)) return;

    const row = {
      day: input.day,
      slot,
      user_id: input.userId,
      display_name: displayableName(input.displayName).slice(0, 40),
      mode: input.mode,
      seconds,
      game_id: input.gameId ?? null,
      autocheck: input.autocheck ?? true,
    };

    const { error } = await supabase
      .from("daily_results")
      .upsert(row, { onConflict: "day,slot,user_id" });
    if (error) console.error("Failed to submit daily result:", error);
  } catch (err) {
    console.error("Failed to submit daily result:", err);
  }
}

/**
 * Rename the player's existing entry for a day — used when a finisher signs
 * the board after their time was already submitted under the anonymous
 * default. A plain UPDATE (not upsert) because submitDailyResult's keep-best
 * rule would refuse to touch a row without a strictly faster time.
 * Best-effort like submitDailyResult.
 */
export async function updateDailyDisplayName(
  day: string,
  userId: string,
  displayName: string,
  slot: BoardSlot = "mini",
): Promise<void> {
  if (!supabase || !boardPostsHere()) return;
  if (!displayName.trim()) return;
  const name = displayableName(displayName).slice(0, 40);
  try {
    const { error } = await supabase
      .from("daily_results")
      .update({ display_name: name })
      .eq("day", day)
      .eq("slot", slot)
      .eq("user_id", userId);
    if (error) console.error("Failed to update daily display name:", error);
  } catch (err) {
    console.error("Failed to update daily display name:", err);
  }
}

/**
 * Park a finish for the board and post it when it carries a real name. The
 * anonymous default ("Player" in any language) is never posted: the finish
 * stays on this device, the completion modal and the board offer the sign
 * form, and `signDailyResult` posts it the moment a name lands. A signed-in
 * account's username is already a real name, so it posts at once.
 */
export function postDailyResult(
  day: string,
  slot: BoardSlot,
  entry: DailyResultEntry,
  gameId: string | null = null,
): PendingDailyResult {
  if (!isRealPlayerName(entry.displayName)) {
    return { day, slot, entry, gameId, posted: false, settled: Promise.resolve() };
  }
  return { day, slot, entry, gameId, posted: true, settled: submitDailyResult({ day, slot, gameId, ...entry }) };
}

/**
 * Prepare a finish for the board under the one rule (Andrew, 2026-11-19; the
 * server holds it too, migration 20261202000000): being on a board means your
 * solve can be watched. A player with no account is never posted (the finish
 * is parked until they make one); an account whose solves are hidden from
 * everyone is held ("disabled") until it chooses who may watch.
 */
export async function prepareDailyResult(
  day: string,
  slot: BoardSlot,
  entry: DailyResultEntry,
  user: Pick<User, "id" | "is_anonymous">,
  gameId: string | null = null,
): Promise<PendingDailyResult> {
  const parked: PendingDailyResult = { day, slot, entry, gameId, posted: false, settled: Promise.resolve() };
  if (user.is_anonymous) return parked;
  try {
    if ((await fetchRaceVisibility(user.id)) === "hidden") return { ...parked, postingHold: "disabled" };
    return postDailyResult(day, slot, entry, gameId);
  } catch {
    return { ...parked, postingHold: "unavailable" };
  }
}

const PARKED_KEY = "crossword-clash:parked-finish";

/** Keep a finish that is parked for want of an account (today only: loadParkedFinish drops an older one); anything else clears it. */
export function saveParkedFinish(pending: PendingDailyResult | null): void {
  try {
    if (pending && !pending.posted && !pending.postingHold) {
      localStorage.setItem(PARKED_KEY, JSON.stringify({ day: pending.day, slot: pending.slot, entry: pending.entry, gameId: pending.gameId }));
    } else if (!pending || pending.posted) {
      localStorage.removeItem(PARKED_KEY);
    }
  } catch {
    // Storage is a convenience here: without it the finish is simply not carried across a reload.
  }
}

/** Today's parked finish, if this device kept one. */
export function loadParkedFinish(): PendingDailyResult | null {
  try {
    const raw = localStorage.getItem(PARKED_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as Partial<PendingDailyResult>;
    const entry = kept.entry;
    if (kept.day !== todayKey() || !kept.slot || !entry || typeof entry.userId !== "string" || typeof entry.displayName !== "string" || !Number.isFinite(entry.seconds)) return null;
    return { day: kept.day, slot: kept.slot, entry, gameId: kept.gameId ?? null, posted: false, settled: Promise.resolve() };
  } catch {
    return null;
  }
}

/** Copy used on both the finish and the board while a result is held. A "disabled" hold has the join prompt instead (useBoardJoin). */
export function dailyPostingNotice(pending: PendingDailyResult | null | undefined): string | null {
  if (!pending?.postingHold || pending.postingHold === "disabled") return null;
  return `leaderboardSettings.${pending.postingHold}`;
}

/**
 * Sign a parked finish: an unposted one is posted now under the name (the
 * board awaits the new `settled`); a posted one is renamed in place through
 * `updateDailyDisplayName`. Returns the replacement for GameContext.
 */
export function signDailyResult(pending: PendingDailyResult, name: string): PendingDailyResult {
  const displayName = name.trim();
  if (!displayName || pending.postingHold) return pending;
  const entry = { ...pending.entry, displayName };
  if (pending.posted) {
    void updateDailyDisplayName(pending.day, pending.entry.userId, displayName, pending.slot);
    return { ...pending, entry };
  }
  const settled = submitDailyResult({ day: pending.day, slot: pending.slot, gameId: pending.gameId, ...entry });
  return { ...pending, entry, posted: true, settled };
}

// The last answer for each board this session, so switching tabs or filters
// draws at once and the fetch only corrects it (stale-while-revalidate).
const boardCache = new Map<string, RankedDailyEntry[]>();
const boardKey = (day: string, slot: BoardSlot, limit: number, onlyUsers?: readonly string[] | null) =>
  `${day}|${slot}|${limit}|${onlyUsers ? [...onlyUsers].sort().join(",") : "*"}`;

/**
 * The board as last fetched this session, or null when it has not been. A
 * friends-only board not fetched yet is drawn from the everyone board's rows
 * (which may miss a friend outside the fastest `limit` until the fetch lands).
 */
export function cachedDailyLeaderboard(
  day: string,
  slot: BoardSlot = "mini",
  limit = 50,
  onlyUsers?: readonly string[] | null,
): RankedDailyEntry[] | null {
  const exact = boardCache.get(boardKey(day, slot, limit, onlyUsers));
  if (exact || !onlyUsers) return exact ?? null;
  if (onlyUsers.length === 0) return [];
  const everyone = boardCache.get(boardKey(day, slot, limit, null));
  if (!everyone) return null;
  const ids = new Set(onlyUsers);
  return rankEntries(everyone.filter((e) => ids.has(e.userId)).map(({ rank: _rank, ...entry }) => entry));
}

/**
 * Fetch the day's boards the session has not seen, ahead of the tap on their
 * tab, so switching draws at once. `shown` are the boards on screen, which
 * fetch for themselves.
 */
export function prefetchDailyLeaderboards(day: string, shown: readonly BoardSlot[], onlyUsers?: readonly string[] | null): void {
  for (const slot of [...DAILY_SLOTS, "bonus"] as BoardSlot[]) {
    if (shown.includes(slot)) continue;
    const only = slot === "bonus" ? null : onlyUsers;
    if (!boardCache.has(boardKey(day, slot, 50, only))) void fetchDailyLeaderboard(day, slot, 50, only);
  }
}

/** Test seam: forget every cached board. */
export function clearDailyLeaderboardCache(): void {
  boardCache.clear();
}

/**
 * Today's board for a slot: entries ranked by time, capped at `limit` fastest.
 * Returns [] offline or on error.
 */
export async function fetchDailyLeaderboard(
  day: string,
  slot: BoardSlot = "mini",
  limit = 50,
  /**
   * Only these players' rows (the friends-only board: the viewer and their
   * friends), ranked among themselves. Asked of the server, so a friend
   * outside the fastest `limit` is still found. An empty list is an empty board.
   */
  onlyUsers?: readonly string[] | null,
): Promise<RankedDailyEntry[]> {
  if (!supabase) return [];
  if (onlyUsers && onlyUsers.length === 0) return [];
  try {
    let query = supabase
      .from("daily_results")
      .select("user_id, display_name, mode, seconds, autocheck")
      .eq("day", day)
      .eq("slot", slot);
    if (onlyUsers) query = query.in("user_id", [...onlyUsers]);
    const { data, error } = await query.order("seconds", { ascending: true }).order("created_at", { ascending: true }).limit(limit);
    if (error || !data) return [];
    const rows = rankEntries(
      data.map((r) => ({
        userId: r.user_id,
        displayName: displayableName(r.display_name),
        mode: (r.mode === "race" ? "race" : "solo") as DailyMode,
        seconds: r.seconds,
        // Null (a row older than the column) means on.
        autocheck: r.autocheck !== false,
      })),
    );
    boardCache.set(boardKey(day, slot, limit, onlyUsers), rows);
    return rows;
  } catch {
    return [];
  }
}
