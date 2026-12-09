import { useTranslation } from "react-i18next";
import { PlusBadgeFor } from "../ui/PlusBadge";
import { useEffect, useState } from "react";
import { SETTLE_MS } from "../../hooks/useSettled";
import { usePlusBadgesKnown } from "../../lib/plusBadges";
import { formatDuration } from "../../lib/soloStats";
import type { RankedDailyEntry } from "../../lib/dailyLeaderboard";

const MEDAL: Record<number, string> = {
  1: "bg-gold-400 text-ink shadow-[0_1px_0_rgb(255_255_255/0.5)_inset]",
  2: "bg-gold-100 text-gold-700 ring-1 ring-gold-400/50",
  3: "bg-gold-50 text-gold-700 ring-1 ring-gold-100",
};

interface BoardTableProps {
  rows: readonly RankedDailyEntry[];
  /** The viewer: their row is tinted and marked "You". */
  userId?: string | null;
  /** Today's board for a player without an account: their unposted row carries a Sign in control. */
  onUnpostedSignIn?: () => void;
}

/**
 * Whether a board's rows can be drawn: loaded, and their names' Plus badges
 * answered (or SETTLE_MS after the rows came), so the table opens once with
 * everything in it (Andrew, 2026-12-02: names and badges arriving after the
 * board drew, and the page under it pushed down). Until then the board keeps
 * its loading panel and nothing under it is drawn.
 */
export function useBoardReady(rows: readonly RankedDailyEntry[] | null): boolean {
  const badges = usePlusBadgesKnown((rows ?? []).filter((e) => !e.unposted).map((e) => ({ userId: e.userId })));
  const loaded = rows !== null;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => setWaited(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [loaded]);
  return loaded && (badges || waited);
}

/**
 * A board's ranked rows: rank, name, time. Races and replays are no longer
 * offered row by row (Andrew, 2026-12-03): Play asks who to race, and
 * "Watch you vs. the board" whose solves to watch.
 */
export function BoardTable({ rows, userId, onUnpostedSignIn }: BoardTableProps) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line bg-surface-sunken/60 text-xs font-semibold uppercase tracking-[0.08em] text-subtle">
          <th scope="col" className="w-14 py-2.5 pl-4 pr-2 text-left">#</th>
          <th scope="col" className="w-full px-2 py-2.5 text-left">{t("completion.player")}</th>
          <th scope="col" className="py-2.5 pl-2 pr-4 text-right">{t("leaderboard.time")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((e) => {
          const isMe = userId === e.userId;
          return (
            <tr
              key={e.userId}
              data-unposted={e.unposted || undefined}
              // Every row is as tall as one with a Watch button, so a board is evenly spaced.
              className={`h-14 ${e.unposted ? "bg-surface-sunken/70 font-semibold text-ink" : isMe ? "bg-brand-50 font-semibold text-ink" : "text-ink-soft"}`}
            >
              <td className="py-2.5 pl-4 pr-2">
                <span
                  className={`grid size-8 place-items-center rounded-full text-sm font-bold tabular-nums ${
                    e.unposted ? "border border-dashed border-brand-500 text-brand-700" : MEDAL[e.rank] ?? "text-muted"
                  }`}
                >
                  {e.rank > 0 ? e.rank : "–"}
                </span>
              </td>
              {/* w-full + max-w-0: the name column takes what the rank and time leave and truncates inside it. Without w-full it collapsed to a few letters on a phone. */}
              <td className="w-full max-w-0 px-2 py-2.5">
                {/* An unposted row beside its Sign in has little room in a narrow column: its chip drops under "You" rather than run into the time. */}
                <div className={`flex min-w-0 items-center gap-x-2 gap-y-0.5 ${e.unposted ? "flex-wrap" : ""}`}>
                  {/* The viewer's unposted time is simply "You": beside its chip a name had no room. */}
                  <span className={e.unposted ? "shrink-0" : "min-w-[4ch] truncate"}>{e.unposted ? t("leaderboard.you") : e.displayName}</span>
                  {!e.unposted && <PlusBadgeFor userId={e.userId} />}
                  {isMe && !e.unposted && (
                    <span className="shrink-0 rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      {t("leaderboard.you")}
                    </span>
                  )}
                  {e.unposted ? (
                    <span className="shrink-0 rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted ring-1 ring-line">
                      {t("leaderboard.notOnBoard")}
                    </span>
                  ) : (
                    // A solo time is the ordinary one and carries no tag (the tag cost the name its room, Andrew 2026-11-20).
                    e.mode === "race" && (
                      <span className="hidden shrink-0 rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted min-[380px]:inline">
                        {t("leaderboard.modeRace")}
                      </span>
                    )
                  )}
                  {e.autocheck === false && (
                    <span className="shrink-0 rounded-full bg-gold-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gold-700">
                      {t("autocheck.noAutocheck")}
                    </span>
                  )}
                </div>
              </td>
              <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right tabular-nums">
                <span className="inline-flex items-center gap-2">
                  {formatDuration(e.seconds)}
                  {e.unposted && onUnpostedSignIn && (
                    <button type="button" onClick={onUnpostedSignIn} className="inline-flex min-h-8 cursor-pointer items-center rounded-full bg-brand-600 px-3 text-xs font-bold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
                      {t("guestOffer.rowSignIn")}
                    </button>
                  )}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
