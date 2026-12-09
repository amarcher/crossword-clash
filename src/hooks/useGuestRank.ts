import { useEffect, useState } from "react";
import { fetchDailyLeaderboard, type PendingDailyResult } from "../lib/dailyLeaderboard";
import { guestRank } from "../lib/guestOffer";

const BOARD_LIMIT = 50;

/**
 * Where a parked finish would stand on its board today (guestOffer.ts), for
 * the finish screen's rank tile. Null until the board answers, when it cannot
 * be read, and when nothing is parked: the offer then names no rank.
 */
export function useGuestRank(pending: PendingDailyResult | null | undefined): number | null {
  const day = pending?.day;
  const slot = pending?.slot;
  const seconds = pending?.entry.seconds;
  const userId = pending?.entry.userId;
  const [answer, setAnswer] = useState<{ key: string; rank: number | null } | null>(null);
  const key = day && slot && seconds !== undefined ? `${day}|${slot}|${seconds}` : null;

  useEffect(() => {
    if (!key || !day || !slot || seconds === undefined) return;
    let alive = true;
    void fetchDailyLeaderboard(day, slot, BOARD_LIMIT).then((rows) => {
      if (alive) setAnswer({ key, rank: guestRank(rows.filter((r) => r.userId !== userId), seconds, BOARD_LIMIT) });
    });
    return () => {
      alive = false;
    };
  }, [key, day, slot, seconds, userId]);

  return key && answer?.key === key ? answer.rank : null;
}
