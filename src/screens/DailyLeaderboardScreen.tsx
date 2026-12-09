import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useParams, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ChevronRight, Loader2, Trophy, Users, WifiOff, PlayCircle } from "lucide-react";
import { PageShell, type ShellWidth } from "../components/PageShell";
import { BoardSignForm } from "../components/BoardSignForm";
import { BoardJoinPrompt } from "../components/BoardJoinPrompt";
import { GuestBoardOffer } from "../components/GuestBoardOffer";
import { useBoardJoin } from "../hooks/useBoardJoin";
import { Button, Card, Presence } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useRaceName } from "../hooks/useRaceName";
import { useGame } from "../contexts/GameContext";
import { useDailyPuzzle } from "../hooks/useDailyMini";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { DAILY_SLOTS, isDailySlot, type DailySlot, displayTheme } from "../lib/dailyFeed";
import type { DailyMini } from "../lib/dailyMinis";
import {
  boardDay,
  boardPostsHere,
  cachedDailyLeaderboard,
  fetchDailyLeaderboard,
  prefetchDailyLeaderboards,
  mergeOwnResult,
  pendingResultFor,
  shiftDay,
  signDailyResult,
  dailyPostingNotice,
  todayKey,
  updateDailyDisplayName,
  withUnpostedTime,
  type RankedDailyEntry,
} from "../lib/dailyLeaderboard";
import { BOARD_CARDS, fetchBonusCards } from "../lib/bonus";
import { knownPublishedIndex, loadPublishedIndex, type DailyIndexEntry } from "../lib/dailyIndex";
import { friendsEnabled } from "../lib/friends";
import { useFriends } from "../contexts/FriendsContext";
import { isRealPlayerName, savePlayerName } from "../lib/playerName";
import { formatDuration, puzzleIdentity } from "../lib/soloStats";
import { useBestTimes, useSolveHistory } from "../hooks/useSolveHistory";
import { groupFinishSeconds } from "../lib/groupFinish";
import { BoardTable, useBoardReady } from "../components/Leaderboard/BoardTable";
import { BoardTabs } from "../components/Leaderboard/BoardTabs";
import { BoardPoster } from "../components/Leaderboard/BoardPoster";
import { PosterGrid, posterSquaresFromBlocks, posterSquaresFromPuzzle } from "../components/Leaderboard/PosterGrid";
import { WatchPicker } from "../components/Leaderboard/WatchPicker";
import { PinnedAction } from "../components/Leaderboard/PinnedAction";
import { supabase } from "../lib/supabaseClient";
import { track } from "../lib/analytics";
import { useMaybeAccount } from "../contexts/AccountContext";
import { prefetchRaceCandidates, useRaceCandidates } from "../hooks/useRace";
import { fetchOwnSolveTrace, fetchSolveTrace, loadTrace } from "../lib/race";
import { RACE_FRIEND_COLORS, RACE_SELF_COLOR, type RaceSolve } from "../lib/friendRace";
import { fetchDailyForDay } from "../lib/dailyFeed";
import { FriendRaceDialog } from "../components/Race/FriendRaceDialog";
import type { Puzzle } from "../types/puzzle";
import { readFriendsOnly, subscribeFriendsOnly, writeFriendsOnly } from "../lib/boardPrefs";
import { useTransitionNavigate } from "../hooks/useTransitionNavigate";

/** Tailwind's `lg` breakpoint (64rem) — the width at which the boards spread out. */
const LG_QUERY = "(min-width: 64rem)";

/** Medal treatment for the podium, all in gold tokens (gold -> pale gold). */

const TITLE: Record<DailySlot, string> = {
  mini: "leaderboard.title",
  midi: "leaderboard.titleMidi",
  large: "leaderboard.titleLarge",
};
const SLOT_LABEL: Record<DailySlot, string> = {
  mini: "menu.dailyMiniEyebrow",
  midi: "menu.dailyMidiEyebrow",
  large: "menu.dailyLargeEyebrow",
};
const PLAY_TODAY: Record<DailySlot, string> = {
  mini: "leaderboard.playToday",
  midi: "leaderboard.playTodayMidi",
  large: "leaderboard.playTodayLarge",
};

/** Column count → the lg grid and the shell width that fits it (spelled out for Tailwind's scanner). */
const WIDE_GRID: Record<number, { grid: string; width: ShellWidth }> = {
  1: { grid: "", width: "2xl" },
  2: { grid: "lg:grid-cols-2 lg:gap-6", width: "5xl" },
  // Three boards reach past the shell on a screen with the room, so the site bar stays where every page has it.
  3: { grid: "lg:grid-cols-3 lg:gap-5 min-[1300px]:-mx-24 min-[1300px]:gap-6", width: "5xl" },
};


const STEP_BUTTON =
  "grid size-11 shrink-0 place-items-center rounded-xl text-ink-soft hover:bg-surface-sunken active:bg-line disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-brand-500";

/** Message panel used for the loading / empty / offline states. */
function BoardMessage({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted">
      <span className="grid size-10 place-items-center rounded-full bg-surface-sunken text-subtle">{icon}</span>
      <p>{children}</p>
    </div>
  );
}

/**
 * Cross-day leaderboards, one per daily slot — /daily/leaderboard for the
 * mini, /daily/leaderboard/midi and /large for the others: today's fastest
 * solves (solo + live races) with the viewer's own row highlighted (the streak
 * lives in the menu's top bar since 2026-12-02). Offline (no Supabase env) it
 * degrades to a friendly note — the solo path never breaks.
 *
 * On a phone the page is the route's one board. From `lg` up it uses the
 * width: today's boards side by side in slot order (a slot with nothing
 * published shows nothing), each with its own sign form and Play / Race.
 *
 * A finish made just before arriving is held in GameContext: a board's first
 * fetch waits for that submission to land (so the first finisher of the day
 * never sees an empty board), the viewer's own row shows at once, and the
 * board refetches whenever the tab comes back (navigation audit §3, item 9).
 * A finish under the default name is parked unposted — it shows here, on
 * this device, with the sign form that posts it — and a page that is not
 * production (a preview, local dev) posts nothing and says so.
 */
export function DailyLeaderboardScreen() {
  const { t } = useTranslation();
  const params = useParams();
  const routeSlot: DailySlot = isDailySlot(params.slot) ? params.slot : "mini";
  const wide = useMediaQuery(LG_QUERY);
  const { user } = useAuth();
  const { i18n } = useTranslation();
  const today = todayKey();

  // Past boards (Andrew, 2026-11-10): `?day=YYYY-MM-DD` shows that day's
  // board, read-only. The daily index names the day's puzzles (title, theme
  // and the identity the viewer's own time is filed under) and bounds how far
  // back the stepper goes; until it answers, a past day still shows its rows.
  const [search, setSearch] = useSearchParams();
  const [index, setIndex] = useState<DailyIndexEntry[] | null>(() => knownPublishedIndex(today));
  useEffect(() => {
    let alive = true;
    void loadPublishedIndex(today).then((entries) => {
      if (alive && entries) setIndex(entries);
    });
    return () => {
      alive = false;
    };
  }, [today]);
  const first = useMemo(() => (index && index.length > 0 ? index.reduce((min, e) => (e.day < min ? e.day : min), index[0].day) : null), [index]);
  const pastDay = boardDay(search.get("day"), today, first);
  const day = pastDay ?? today;
  const past = pastDay !== null;
  const pastBySlot = useMemo(() => {
    const bySlot: Partial<Record<DailySlot, DailyIndexEntry>> = {};
    if (pastDay && index) for (const e of index) if (e.day === pastDay) bySlot[e.slot] = e;
    return bySlot;
  }, [pastDay, index]);
  const goToDay = useCallback(
    (next: string) => {
      const params = new URLSearchParams(search);
      if (next >= today) params.delete("day");
      else params.set("day", next);
      setSearch(params);
    },
    [search, setSearch, today],
  );
  const dayLabel = useMemo(() => {
    const [y, m, d] = day.split("-").map(Number);
    return new Intl.DateTimeFormat(i18n.language, { weekday: "short", month: "short", day: "numeric" }).format(new Date(y, m - 1, d));
  }, [day, i18n.language]);

  // Friends only (same day): the viewer and their friends, ranked among
  // themselves. Offered once there is a friend to show; remembered per device.
  const friends = useFriends();
  const friendIds = useMemo(
    () => (friendsEnabled() && friends.active ? friends.friendships.friends.map((f) => f.userId) : []),
    [friends.active, friends.friendships.friends],
  );
  const canFilter = !!user && friendIds.length > 0;
  const friendsOnly = useSyncExternalStore(subscribeFriendsOnly, readFriendsOnly, () => false);
  const chooseFriendsOnly = useCallback(
    (on: boolean) => {
      writeFriendsOnly(on);
      track("leaderboard_filter", { friends_only: on, slot: routeSlot });
    },
    [routeSlot],
  );
  const only = useMemo(() => (canFilter && friendsOnly && user ? [user.id, ...friendIds] : null), [canFilter, friendsOnly, user, friendIds]);
  const onlyKey = only ? only.join(",") : "";


  // Undefined while a feed answers; null when the slot has nothing today.
  const dailies: Record<DailySlot, DailyMini | null | undefined> = {
    mini: useDailyPuzzle("mini"),
    midi: useDailyPuzzle("midi"),
    large: useDailyPuzzle("large"),
  };

  useEffect(() => {
    if (supabase) track("leaderboard_viewed", { day, slot: routeSlot });
  }, [day, routeSlot]);

  // Wide: every slot with a puzzle that day (today, a feed still answering
  // keeps its column until it says null, like the menu's tiles; a past day,
  // the slots the index lists). Phone: the route's.
  const wideSlots = past ? DAILY_SLOTS.filter((slot) => pastBySlot[slot]) : DAILY_SLOTS.filter((slot) => dailies[slot] !== null);
  const slots: readonly DailySlot[] = wide && wideSlots.length > 0 ? wideSlots : [routeSlot];
  // The tabs not on screen are fetched ahead of the tap.
  const shownKey = slots.join(",");
  useEffect(() => {
    if (supabase) prefetchDailyLeaderboards(day, slots, only);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, onlyKey, shownKey]);
  // So are the friends' race buttons of every tab, which would otherwise
  // arrive after the board and push the page down.
  // And the Daily Plus tab's cards (its title, day stepper and Play button wait on them), with its race button.
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void fetchBonusCards(BOARD_CARDS).then((cards) => {
      const card = cards.find((c) => c.day === day);
      if (live && user && card) prefetchRaceCandidates([card.identity]);
    });
    return () => {
      live = false;
    };
  }, [day, user]);
  useEffect(() => {
    if (!supabase || !user) return;
    let live = true;
    void loadPublishedIndex(todayKey())
      .then((entries) => {
        if (live && entries) prefetchRaceCandidates(entries.filter((e) => e.day === day).map((e) => e.identity));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [day, user]);
  const layout = WIDE_GRID[slots.length] ?? WIDE_GRID[3];
  const sideBySide = slots.length > 1;
  const when = past ? dayLabel : t("leaderboard.today");
  const stepper = {
    onPrevious: () => goToDay(shiftDay(day, -1)),
    onNext: () => goToDay(shiftDay(day, 1)),
    previousDisabled: !first || day <= first,
    nextDisabled: !past,
  };

  // Whose times, and the way back to today: under the tabs on a phone, beside the day on a wide screen.
  const whose = canFilter && (
    <div role="group" aria-label={t("leaderboard.whose")} className="inline-flex rounded-xl bg-surface-sunken p-1 ring-1 ring-line">
      {([false, true] as const).map((on) => (
        <button
          key={String(on)}
          type="button"
          aria-pressed={friendsOnly === on}
          onClick={() => chooseFriendsOnly(on)}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 ${
            friendsOnly === on ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink"
          }`}
        >
          {on && <Users className="size-4" aria-hidden="true" />}
          {t(on ? "leaderboard.friends" : "leaderboard.everyone")}
        </button>
      ))}
    </div>
  );
  const backToToday = past && (
    <p className="text-center text-xs text-muted">
      <button type="button" onClick={() => goToDay(today)} className="font-semibold text-brand-700 underline-offset-2 hover:underline">
        {t("leaderboard.backToToday")}
      </button>
    </p>
  );
  const tabs = <BoardTabs active={routeSlot} day={past ? day : null} slots={wideSlots.length > 0 ? wideSlots : DAILY_SLOTS} />;

  return (
    <PageShell width="md" widthMd="5xl" widthLg={layout.width} bar={{ backLabel: t("completion.backToMenu") }}>
      <div className="mt-4 grid gap-4 sm:mt-6">
        {/* Side by side, the page names the day and steps it; each board's poster names its puzzle. */}
        {sideBySide && (
          <>
            <h1 className="text-center font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              {t(past ? "leaderboard.titleAllPast" : "leaderboard.titleAll")}
            </h1>
            {tabs}
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <div data-testid="board-day" className="flex items-center gap-1">
                <button type="button" className={STEP_BUTTON} onClick={stepper.onPrevious} disabled={stepper.previousDisabled} aria-label={t("leaderboard.previousDay")}>
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </button>
                <p className="min-w-32 text-center text-sm font-semibold text-ink tabular-nums" aria-live="polite">
                  {when}
                </p>
                <button type="button" className={STEP_BUTTON} onClick={stepper.onNext} disabled={stepper.nextDisabled} aria-label={t("leaderboard.nextDay")}>
                  <ChevronRight className="size-5" aria-hidden="true" />
                </button>
              </div>
              {whose}
            </div>
            {backToToday}
          </>
        )}

        {/* Columns as tall as the tallest, so each board's actions sit at its foot on one line
            (Andrew, 2026-12-04); the boards keep their own height and the gap is the page. */}
        <div data-testid="boards" className={`grid items-stretch gap-4 ${layout.grid}`}>
          {slots.map((slot) => (
            // Keyed by what the board shows, so a new day or filter starts from that board's last answer, or its loading state.
            <SlotBoard
              key={`${slot}:${day}:${onlyKey}`}
              slot={slot}
              day={day}
              when={when}
              past={past}
              info={past ? pastBySlot[slot] ?? null : null}
              only={only}
              daily={past ? null : dailies[slot]}
              labelled={sideBySide}
              stepper={sideBySide ? undefined : stepper}
              underPoster={
                sideBySide ? undefined : (
                  <>
                    {tabs}
                    {(whose || backToToday) && (
                      <div className="grid justify-items-center gap-2">
                        {whose}
                        {backToToday}
                      </div>
                    )}
                  </>
                )
              }
            />
          ))}
        </div>
      </div>
    </PageShell>
  );
}

interface SlotBoardProps {
  slot: DailySlot;
  /** The board's day: today, or a past day shown read-only. */
  day: string;
  past: boolean;
  /** A past day's puzzle as the daily index lists it; null today, or when the index does not know it. */
  info: DailyIndexEntry | null;
  /** The friends-only board: these players' rows and no others. */
  only: readonly string[] | null;
  /** Today's puzzle; null on a past day. */
  daily: DailyMini | null | undefined;
  /** Side by side: the page carries the title, the tabs and the day; the poster's heading is an h2. */
  labelled: boolean;
  /** "Today", or the past day's date: the poster's eyebrow. */
  when: string;
  /** The day's arrows, on the page's one board's poster. */
  stepper?: { onPrevious: () => void; onNext: () => void; previousDisabled: boolean; nextDisabled: boolean };
  /** What sits between the poster and the table on a phone: the tabs, whose times, the way back to today. */
  underPoster?: React.ReactNode;
}

/** One slot's board: its poster, the table, the sign form when the viewer's row needs a name, and Play / Watch. */
function SlotBoard({ slot, day, when, past, info, only, daily, labelled, stepper, underPoster }: SlotBoardProps) {
  const { t } = useTranslation();
  const ownName = useRaceName();
  const navigate = useTransitionNavigate();
  const { user } = useAuth();
  const game = useGame();
  const bestTimes = useBestTimes();

  const postsHere = boardPostsHere();
  // A past day takes no new time: nothing is pending, signed or posted there.
  const pending = past ? null : pendingResultFor(game.pendingDailyResult, day, slot);
  const own = pending?.posted ? pending.entry : null;
  const privateFinish = pending && !pending.posted ? pending.entry : null;
  const postingNotice = dailyPostingNotice(pending);
  const boardJoin = useBoardJoin(past ? null : pending);

  // null = loading; [] = loaded empty. A board already fetched this session
  // starts from that answer, and the fetch below corrects it.
  const [entries, setEntries] = useState<RankedDailyEntry[] | null>(() =>
    supabase ? cachedDailyLeaderboard(day, slot, 50, only) : [],
  );

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const load = async () => {
      // A finish posted from this tab lands before the board is read.
      if (pending) await pending.settled;
      const rows = await fetchDailyLeaderboard(day, slot, 50, only);
      if (alive) setEntries(mergeOwnResult(rows, pending?.posted ? pending.entry : null));
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
    // `pending` is replaced by a new finish and by signing one (which posts it).
    // `only` is fixed for this board's life (the parent keys the board by it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, day, pending]);

  // The recorded solves on this puzzle (race.ts; free since 2026-11-19): raced
  // from the puzzle's start card after Play, watched beside the viewer's own
  // from "Watch you vs. the board" once solved.
  const account = useMaybeAccount();
  const puzzleKey = past ? info?.identity ?? null : daily ? puzzleIdentity(daily.puzzle) : null;
  const solvedHere = !!own || !!privateFinish || (!!entries && !!user && entries.some((e) => e.userId === user.id));
  const raceCandidates = useRaceCandidates(puzzleKey, true);
  // Watching takes an account. A solver without one still gets "Watch you vs. the board" when anyone else is on it: it opens sign-in.
  const guest = !!user?.is_anonymous && !!account?.available;
  const guestCanWatch = guest && (entries ?? []).some((e) => e.userId !== user?.id);
  const openAccount = account?.openAccount;
  const signInToWatch = useCallback(() => openAccount?.({ placement: "board-watch" }), [openAccount]);

  // While the server answers, the viewer's posted finish is already a row
  // (rank unknown yet, drawn as "–").
  const shown = useMemo<RankedDailyEntry[] | null>(() => {
    if (entries !== null) return own ? mergeOwnResult(entries, own) : entries;
    return own ? [{ ...own, rank: 0 }] : null;
  }, [entries, own]);
  const loading = supabase !== null && entries === null;

  // Guests sign private finishes explicitly. The same form can rename a
  // default-name row from an older client; held results cannot be posted.
  const myEntry = shown?.find((e) => e.userId === user?.id);
  const signEntry = privateFinish ?? myEntry;
  const needsName = !past && !!user && !user.is_anonymous && !!signEntry && !pending?.postingHold && (privateFinish || !isRealPlayerName(signEntry.displayName)) && postsHere;
  const unposted = !!pending && !pending.posted;
  const [signedAs, setSignedAs] = useState<string | null>(null);
  const saveName = useCallback(
    (trimmed: string) => {
      if (!trimmed || !user || pending?.postingHold) return;
      game.setDisplayName(trimmed);
      savePlayerName(trimmed);
      if (pending) game.setPendingDailyResult(signDailyResult(pending, trimmed));
      else void updateDailyDisplayName(day, user.id, trimmed, slot);
      setSignedAs(trimmed);
      // Reflect immediately in the fetched rows (the pending finish carries the name itself).
      setEntries((prev) =>
        prev?.map((e) => (e.userId === user.id ? { ...e, displayName: trimmed } : e)) ?? prev,
      );
    },
    [user, game, day, slot, pending],
  );

  // Solved today's slot: the finish just made, the board's own row, or a best
  // time on record for this puzzle (local stats or the account's history).
  const identity = past ? info?.identity ?? null : daily ? puzzleIdentity(daily.puzzle) : null;
  const solvedSeconds = pending?.entry.seconds ?? myEntry?.seconds ?? (identity ? bestTimes[identity] : undefined);
  const solved = typeof solvedSeconds === "number";
  // Finished in a room on a shared grid: no time of one's own, so no row on
  // the board, but the day is done and the board should say so rather than
  // offer the puzzle as untouched (Andrew, 2026-11-16). From the account's
  // history (any device) or this device's record of the room's time.
  const { rows: historyRows } = useSolveHistory();
  const groupSeconds = !solved ? groupFinishSeconds(identity) : null;
  const playedAsGroup = !solved && !!identity && (groupSeconds !== null || !!historyRows?.some((r) => r.puzzle_key === identity && r.mode !== "solo" && r.mode !== "import" && r.seconds === null));
  const myRank = !privateFinish && myEntry && myEntry.rank > 0 ? myEntry.rank : null;

  // A past board the viewer was not on, for a puzzle they have since solved:
  // their time is slotted in where it would have placed, marked as not on the
  // board. Nothing is written; a daily ranks only on its own day.
  // Today, a finish parked because the player has no account gets the same
  // row (Andrew, 2026-12-09): the table used to leave it out altogether.
  const guestFinish = !past && boardJoin?.kind === "account" && postsHere ? privateFinish : null;
  const rows = useMemo<RankedDailyEntry[] | null>(() => {
    if (shown === null) return shown;
    if (guestFinish) return withUnpostedTime(shown, guestFinish);
    if (!past || myEntry || !user || typeof solvedSeconds !== "number") return shown;
    return withUnpostedTime(shown, { userId: user.id, displayName: game.displayName, mode: "solo", seconds: solvedSeconds });
  }, [past, shown, myEntry, user, solvedSeconds, game.displayName, guestFinish]);
  const guestRow = guestFinish ? rows?.find((e) => e.unposted) ?? null : null;
  const signInFromRow = useCallback(() => openAccount?.({ placement: "board-row" }), [openAccount]);
  const wouldBe = past && !myEntry ? rows?.find((e) => e.unposted) ?? null : null;

  const playToday = useCallback(async () => {
    track("mode_selected", { mode: "daily", slot });
    if (!daily) return;
    if (await game.handleSoloPuzzleLoaded(daily.puzzle) === false) return;
    game.setSoloTheme(daily.theme);
    navigate("/solo/play");
  }, [game, daily, slot, navigate]);
  // Finished in a room: the line that says so, and View, which opens the puzzle on that
  // room's result (RoomResultScreen), today's board and a past day's alike.
  const viewGroup = async () => {
    const found = daily ?? (await fetchDailyForDay(day, slot));
    if (!found || (await game.handleSoloPuzzleLoaded(found.puzzle)) === false) return;
    game.setSoloTheme(found.theme);
    navigate("/solo/play");
  };
  const groupLine = (
    <>
      <p data-testid="group-line" className="rounded-xl bg-brand-50 px-4 py-3 text-center text-sm text-brand-700 ring-1 ring-brand-100">
        <span className="flex items-center justify-center gap-2 font-semibold tabular-nums">
          <Check className="size-4 shrink-0" aria-hidden="true" />
          {groupSeconds !== null ? t("leaderboard.groupPlayedIn", { time: formatDuration(groupSeconds) }) : t("leaderboard.groupPlayed")}
        </span>
        <span className="mt-0.5 block text-pretty">{t("leaderboard.groupNotRanked")}</span>
      </p>
      <Button size="lg" variant="secondary" block onClick={() => void viewGroup()}>
        {t("menu.dailyView")}
      </Button>
    </>
  );

  // Race before the viewer has solved the puzzle; Watch after, here on the
  // board (Andrew, 2026-11-16: see how anyone on it solved). The viewer's own
  // solve plays with it when the account has a recording of it kept.
  // A finish in a room counts: the answers are known, so the rows are watched, not raced (Andrew, 2026-11-21).
  const canWatch = solvedHere || solved || playedAsGroup;
  const [theRace, setTheRace] = useState<{ puzzle: Puzzle; solves: RaceSolve[]; letters: boolean } | null>(null);
  // The puzzle itself: today's is loaded; a past day's is fetched once the viewer
  // has solved it, for the poster's letters and the replays.
  const [pastPuzzle, setPastPuzzle] = useState<Puzzle | null>(null);
  useEffect(() => {
    if (!past || !canWatch) return;
    let live = true;
    void fetchDailyForDay(day, slot)
      .then((d) => live && d && setPastPuzzle(d.puzzle))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [past, canWatch, day, slot]);
  const boardPuzzle = daily?.puzzle ?? pastPuzzle;

  // "Watch you vs. the board" (Andrew, 2026-12-03): one button once solved, which
  // asks whose solves to play beside yours, in place of a Watch on every row.
  const others = useMemo(() => raceCandidates.filter((c) => c.userId !== user?.id), [raceCandidates, user]);
  const [picking, setPicking] = useState(false);
  const ownRecording = useCallback(async () => {
    if (!puzzleKey || !user) return null;
    const mine = await fetchOwnSolveTrace(user.id, puzzleKey).catch(() => null);
    if (mine && mine.events.length > 0) return mine;
    // This device's recording, when the solve was never filed.
    const kept = loadTrace(puzzleKey);
    return typeof solvedSeconds === "number" && kept && !kept.partial && kept.events.length > 0 ? { seconds: solvedSeconds, events: kept.events } : null;
  }, [puzzleKey, user, solvedSeconds]);
  const watchSolves = useCallback(
    async (userIds: string[]) => {
      if (!puzzleKey) return;
      try {
        const [board, mine, ...theirs] = await Promise.all([
          boardPuzzle ?? fetchDailyForDay(day, slot).then((d) => d?.puzzle ?? null),
          canWatch ? ownRecording() : null,
          ...userIds.map((id) => fetchSolveTrace(id, puzzleKey).catch(() => null)),
        ]);
        if (!board) return;
        const solves: RaceSolve[] = mine && user ? [{ id: user.id, name: ownName, color: RACE_SELF_COLOR, ...mine }] : [];
        theirs.forEach((trace, i) => {
          if (!trace || trace.events.length === 0) return;
          const name = others.find((c) => c.userId === userIds[i])?.username ?? "";
          solves.push({ id: userIds[i], name, color: RACE_FRIEND_COLORS[i % RACE_FRIEND_COLORS.length], seconds: trace.seconds, events: trace.events });
        });
        if (solves.length === 0) return;
        setPicking(false);
        // Letters only once the viewer has solved it (the server strips them before): nothing is given away.
        setTheRace({ puzzle: board, solves, letters: canWatch });
        track("replay_watched", { racing: !!mine, placement: "leaderboard", solves: solves.length, solved: canWatch });
      } catch (err) {
        console.warn("Leaderboard replay:", err);
      }
    },
    [puzzleKey, boardPuzzle, day, slot, canWatch, ownRecording, user, ownName, others],
  );

  // The poster: the puzzle's name, its theme as is, and its grid (letters in once solved).
  const title = past ? info?.title ?? null : daily?.puzzle.title ?? null;
  const theme = past ? (info && info.theme && info.theme.trim().toLowerCase() !== info.title.trim().toLowerCase() ? info.theme : "") : displayTheme(daily);
  const squares = useMemo(() => {
    if (boardPuzzle) return posterSquaresFromPuzzle(boardPuzzle, canWatch);
    return info?.blocks ? posterSquaresFromBlocks(info.blocks, info.width) : null;
  }, [boardPuzzle, canWatch, info]);
  const emptyMessage = only ? "leaderboard.emptyFriends" : past ? "leaderboard.emptyPast" : "leaderboard.empty";

  // Whose solves can be picked: the race list, or for a guest anyone else on the board (the button opens sign-in).
  const canPickSolves = guest ? guestCanWatch : others.length > 0;
  // Once solved: the white button that asks whose solves to watch beside yours (a guest signs in first).
  const watchButton = canWatch && canPickSolves && (
    <Button size="lg" variant="secondary" block onClick={guest ? signInToWatch : () => setPicking(true)} data-testid="watch-vs-board">
      <PlayCircle className="size-4.5" aria-hidden="true" />
      {t("leaderboard.watchVsBoard")}
    </Button>
  );
  // Before it is solved: whose solves to watch, as colour only. `short` is the pinned row's
  // fallback label when the full one does not fit beside Play; its name stays the full one.
  const pickSolves = !canWatch && canPickSolves;
  const watchSolvesButton = (short: boolean, block: boolean) => (
    <Button
      size="lg"
      variant="secondary"
      block={block}
      onClick={guest ? signInToWatch : () => setPicking(true)}
      data-testid="watch-solves"
      aria-label={short ? t("leaderboard.watchSolves") : undefined}
    >
      <PlayCircle className="size-4.5" aria-hidden="true" />
      {t(short ? "leaderboard.watchShort" : "leaderboard.watchSolves")}
    </Button>
  );

  const boardReady = useBoardReady(rows);
  const boardSettled = boardReady || !supabase;
  return (
    <section data-testid={`board-${slot}`} aria-label={t(TITLE[slot])} className="flex min-w-0 flex-col gap-4">
      <BoardPoster
        heading={labelled ? "h2" : "h1"}
        // Side by side the page heading names the day, and a narrow card has room for the slot alone.
        eyebrow={labelled ? t(SLOT_LABEL[slot]) : `${t(SLOT_LABEL[slot])} · ${when}`}
        title={daily === null && !past ? t(TITLE[slot]) : title}
        theme={theme}
        art={squares && <PosterGrid squares={squares} />}
        fade={false}
        compact={labelled}
        stepper={stepper}
      />
      {underPoster}

      <Card className="overflow-hidden">
        {!supabase ? (
          <BoardMessage icon={<WifiOff className="size-5" aria-hidden="true" />}>{t("leaderboard.offline")}</BoardMessage>
        ) : rows === null || !boardReady ? (
          <div role="status">
            <BoardMessage icon={<Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}>
              {t("leaderboard.loading")}
            </BoardMessage>
          </div>
        ) : rows.length === 0 ? (
          <BoardMessage icon={<Trophy className="size-5" aria-hidden="true" />}>{t(emptyMessage)}</BoardMessage>
        ) : (
          <div className="ov-open">
            <div>
            <BoardTable rows={rows} userId={user?.id} onUnpostedSignIn={guestRow ? signInFromRow : undefined} />
            {loading && (
              <p role="status" className="flex items-center justify-center gap-2 border-t border-line px-4 py-2.5 text-center text-xs text-muted">
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {t("leaderboard.posting")}
              </p>
            )}
            </div>
          </div>
        )}
      </Card>

      {/* What sits under the board arrives with its rows: under the loading
          panel it moved when the table replaced it (Andrew, 2026-12-02). */}
      {boardSettled && (
      // mt-auto: side by side, everything under the board drops to the column's foot.
      <div className="ov-after mt-auto grid gap-4">
      {/* Before the viewer has solved it: pick whose solves to watch, as colour only (Andrew, 2026-12-03: "Watch solves", not a race bound to two friends).
          Side by side it sits over Play; on a phone it joins Play in the pinned bar (below). */}
      {pickSolves && labelled && watchSolvesButton(false, true)}

      {pending && !postsHere && (
        <p data-testid="board-not-posted" className="text-center text-xs text-muted">
          {t("leaderboard.notPosted")}
        </p>
      )}

      {postingNotice && postsHere && <p role="status" className="text-center text-sm text-muted">{t(postingNotice)}</p>}

      {boardJoin && postsHere && (boardJoin.kind === "account"
        ? <GuestBoardOffer rank={guestRow && guestRow.rank > 0 && (shown?.length ?? 0) < 50 ? guestRow.rank : null} placement="board" />
        : <BoardJoinPrompt join={boardJoin} />)}

      {(needsName || signedAs) && signEntry && !pending?.postingHold && (
        <BoardSignForm currentName={signEntry.displayName} signedAs={signedAs} unposted={unposted} onSign={saveName} />
      )}

      {past && (
        <div className="grid gap-2.5">
          {solved ? (
            <p
              data-testid="solved-line"
              className="flex items-center justify-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-center text-sm font-semibold text-brand-700 ring-1 ring-brand-100 tabular-nums"
            >
              <Check className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {wouldBe
                  ? t("leaderboard.wouldHavePlaced", { time: formatDuration(solvedSeconds), rank: wouldBe.rank, total: rows?.length ?? 1 })
                  : `${t("leaderboard.solvedIn", { time: formatDuration(solvedSeconds) })}${myRank !== null ? ` · ${t("leaderboard.rankThatDay", { rank: myRank })}` : ""}`}
              </span>
            </p>
          ) : playedAsGroup ? (
            groupLine
          ) : null}
          <PinnedAction pin={!labelled} secondary={pickSolves && !labelled ? watchSolvesButton : undefined}>
            {!solved && !playedAsGroup && info && (
              <Button size="lg" variant="secondary" block onClick={() => navigate(`/archive?day=${day}`)}>
                {t("leaderboard.playThatDay")}
              </Button>
            )}
            {watchButton}
          </PinnedAction>
        </div>
      )}

      {!past && daily !== null && (
        <div className="grid gap-2.5">
          {solved ? (
            <p
              data-testid="solved-line"
              className="flex items-center justify-center gap-2 rounded-xl bg-brand-50 px-4 py-3 text-center text-sm font-semibold text-brand-700 ring-1 ring-brand-100 tabular-nums"
            >
              <Check className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {t("leaderboard.solvedIn", { time: formatDuration(solvedSeconds) })}
                {myRank !== null && ` · ${t("leaderboard.rankToday", { rank: myRank })}`}
              </span>
            </p>
          ) : playedAsGroup ? (
            groupLine
          ) : null}
          {/* On a phone the board's one action is pinned to the bottom of the screen (Andrew, 2026-12-03),
              with Watch solves beside it in the same row (2026-12-04). */}
          <PinnedAction pin={!labelled} secondary={pickSolves && !labelled ? watchSolvesButton : undefined}>
            {!solved && !playedAsGroup && (
              // Racing is asked after Play, on the puzzle's start card (SoloStartGate: Race anyone?).
              <Button size="lg" block onClick={playToday} disabled={!daily} aria-label={t(PLAY_TODAY[slot])}>
                {t("leaderboard.play")}
              </Button>
            )}
            {watchButton}
          </PinnedAction>
          {/* One Play button per puzzle: racing it is asked after Play (SoloStartGate). Solved, the
              board offers no new race (Andrew, 2026-12-02: a board is about this puzzle); Watch is its action. */}
        </div>
      )}
      <Presence>{theRace && <FriendRaceDialog puzzle={theRace.puzzle} solves={theRace.solves} letters={theRace.letters} shareRef={{ day, slot }} onClose={() => setTheRace(null)} />}</Presence>
      <Presence>{picking && <WatchPicker mode={canWatch ? "versus" : "solves"} candidates={others} onWatch={watchSolves} onClose={() => setPicking(false)} />}</Presence>
      </div>
      )}
    </section>
  );
}

