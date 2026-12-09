import { wouldHaveRanked, type DailyResultEntry } from "./dailyLeaderboard";

/**
 * The offer a player without an account gets after a daily (Andrew,
 * 2026-12-09; mockups https://claude.ai/artifact/PqkD2PZiUnhnghdvmJSCJU):
 * where their time would stand on the day's board, with the sign-in buttons
 * right there. Guests finished about a quarter of all solves and none could
 * post; the old offer was one grey "Create an account to post your time"
 * button that said nothing of the rank.
 */

/** The streak lengths at which the offer leads with the streak instead of the rank. */
export const STREAK_MILESTONES: readonly number[] = [3, 7, 14, 30];

export function isStreakMilestone(streak: number | undefined): boolean {
  return streak !== undefined && STREAK_MILESTONES.includes(streak);
}

export type GuestOfferKind = "rank" | "streak";

export function guestOfferKind(streak: number | undefined): GuestOfferKind {
  return isStreakMilestone(streak) ? "streak" : "rank";
}

/**
 * Where a time would stand among a board's fetched rows, or null when it
 * cannot be known: the board is read `limit` rows at a time, so a time slower
 * than a full page's last row may have any number of rows ahead of it.
 */
export function guestRank(rows: readonly DailyResultEntry[], seconds: number, limit: number): number | null {
  const { rank } = wouldHaveRanked(rows, seconds);
  return rows.length >= limit && rank > limit ? null : rank;
}
