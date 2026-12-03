import { SoloContinue } from "../components/SoloContinue";
import { isStarted } from "../lib/soloProgress";
import { useSoloProgress } from "../hooks/useSoloProgress";
import { formatDuration, puzzleIdentity } from "../lib/soloStats";
import { useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useBoardJoin } from "../hooks/useBoardJoin";
import { useTransitionNavigate } from "../hooks/useTransitionNavigate";
import { CalendarDays, CircleCheck, Flame, Hash, Newspaper, PencilRuler, Smartphone, Swords, Trophy, Tv, Upload, Users } from "lucide-react";
import { Title } from "../components/Title";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { AdSlot } from "../components/AdSlot";
import { LegalLinks } from "../components/LegalLinks";
import { UpdateBanner } from "../components/UpdateBanner";
import { SignedOutNotice } from "../components/Account/SignedOutNotice";
import { AppStoreBanner } from "../components/AppStoreBanner";
import { AccountControl, AccountMenuRow } from "../components/Account";
import { accountsAvailable } from "../lib/account";
import { PendingRequests } from "../components/Friends";
import { RaceRepliesCard } from "../components/Race/RaceRepliesCard";
import { FriendRaceLink } from "../components/Race/FriendRaceLink";
import { prefetchRaceCandidates } from "../hooks/useRace";
import { StreakRepairCard } from "../components/Plus/StreakRepairCard";
import { BonusCard } from "../components/Plus/BonusCard";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabaseClient";
import { useGame } from "../contexts/GameContext";
import { track } from "../lib/analytics";
import { communityEnabled } from "../lib/community";
import { friendsEnabled } from "../lib/friends";
import { useFriends } from "../contexts/FriendsContext";
import { studioRouteEnabled } from "../lib/studioGate";
import { useHydrated } from "../lib/hydration";
import { useDailyMini, useDailyPuzzle } from "../hooks/useDailyMini";
import { displayTheme, type DailySlot } from "../lib/dailyFeed";
import { todayKey, leaderboardPath } from "../lib/dailyLeaderboard";
import type { DailyMini } from "../lib/dailyMinis";
import { useBestTimes, useSolveHistory, useStreaks } from "../hooks/useSolveHistory";
import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
  isAndroidBrowser,
  isDesktopBrowser,
  isIosBrowser,
} from "../lib/platform";
import { nativeNytImportAvailable } from "../lib/nativeNytImport";
import { Button, Card, Eyebrow, ListGroup, ListRow, MiniGridThumb, TransitionLink } from "../components/ui";
import { PAGE_GUTTER } from "../components/PageShell";
import { prefetchOnIntent } from "../routeModules";

interface DailyHeroProps {
  slot: DailySlot;
  /** Null paints the loading placeholder, sized exactly like the loaded tile. */
  daily: DailyMini | null;
  /** Multiplayer is configured: a solved tile links its friends' race. */
  multiplayer: boolean;
  onPlay: () => void;
}

const SLOT_EYEBROW = { mini: "menu.dailyMiniEyebrow", midi: "menu.dailyMidiEyebrow", large: "menu.dailyLargeEyebrow" } as const satisfies Record<DailySlot, string>;

/** One daily's front-door tile: ribbon (eyebrow + theme), title, size line, thumb, actions, board link. */
export function DailyHero({ slot, daily, multiplayer, onPlay }: DailyHeroProps) {
  const { t } = useTranslation();
  const label = t(SLOT_EYEBROW[slot]);
  const progress = useSoloProgress();
  const bestTimes = useBestTimes();
  const key = daily ? puzzleIdentity(daily.puzzle) : null;
  const best = key ? bestTimes[key] : undefined;
  // Solved (a recorded finish): the tile says so in the meta line, the
  // thumbnail and its own fill, and Play becomes View — the puzzle opens on
  // its solved grid, where "Clear & redo" is the explicit way to do it again.
  const solved = typeof best === "number";
  // Finished in a room (a shared grid has no personal time, so no best): the
  // tile says the day is done instead of offering it as untouched (Andrew,
  // 2026-11-14), and View opens the room's result (RoomResultScreen), where
  // solo is still open for a time of one's own.
  const { rows } = useSolveHistory();
  const raced = !solved && !!key && !!rows?.some((r) => r.puzzle_key === key && r.mode !== "solo" && r.mode !== "import");
  const attempt = key ? progress[key] : undefined;
  // A solved puzzle is "in progress" again only once its new attempt has a letter.
  const resumable = !!attempt && isStarted(attempt) && (!solved || attempt.filled > 0);
  return (
    // A named region, so the two dailies' identical "Play" buttons can be told
    // apart by assistive tech and by the e2e suite.
    <Card role="region" aria-label={label} data-menu-card className={`overflow-hidden ${solved || raced ? "bg-brand-50! border-brand-200!" : ""}`} aria-busy={!daily} data-solved={solved || undefined} data-raced={raced || undefined}>
      {/* Which daily this is and its theme, across the card's full width so a long theme wraps
          under the label, never cut off. No rule under it (Andrew, 2026-11-19: clutter), and the
          theme is a badge again, not plain text. */}
      {/* Tall enough for the theme chip from the first frame (padding plus its 24px): the chip arrives with the feed and used to push the card down 8px. */}
      <div data-card-head className="flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-4 sm:min-h-11 sm:px-6 sm:pt-5">
        <Eyebrow className="shrink-0">{label}</Eyebrow>
        {displayTheme(daily) && (
          <span data-theme className="max-w-full min-w-0 truncate rounded-full bg-gold-50 px-2.5 py-0.5 text-xs leading-5 font-semibold text-gold-700 ring-1 ring-gold-100" title={displayTheme(daily)}>
            {displayTheme(daily)}
          </span>
        )}
      </div>
      <div data-card-body className="flex items-start gap-5 px-5 pt-2 pb-4 sm:px-6 sm:pt-2.5 sm:pb-6">
        <div data-card-text className="min-w-0 flex-1">
          {daily ? (
            <>
              <h1 data-card-title className="font-display text-[28px] font-bold leading-tight tracking-tight text-ink sm:text-[32px]">
                {daily.puzzle.title}
              </h1>
              {solved ? (
                <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-brand-700 tabular-nums">
                  <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                  {t("menu.dailySolvedIn", { time: formatDuration(best) })}
                </p>
              ) : raced ? (
                <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-brand-700">
                  <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
                  {t("menu.dailyRaced")}
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {t("menu.dailyMeta", {
                    width: daily.puzzle.width,
                    height: daily.puzzle.height,
                    count: daily.puzzle.clues.length,
                  })}
                </p>
              )}
            </>
          ) : (
            <div className="animate-pulse" aria-hidden="true">
              <div className="h-[35px] w-3/4 rounded-lg bg-surface-sunken sm:h-10" />
              <div className="mt-1 h-5 w-1/2 rounded bg-surface-sunken" />
            </div>
          )}
        </div>
        {/* The wrapper is what a wide menu sizes (index.css, "The menu on a wide window"); on a phone it is just the thumb's box. */}
        <div data-card-thumb className="shrink-0">
          {daily ? (
            <MiniGridThumb puzzle={daily.puzzle} solved={solved || raced} className="w-20 shrink-0 sm:w-28 lg:w-36" />
          ) : (
            <div className="aspect-square w-20 shrink-0 animate-pulse rounded-lg bg-surface-sunken sm:w-28 lg:w-36" aria-hidden="true" />
          )}
        </div>
      </div>
      <div data-card-actions className="flex gap-2.5 px-5 pb-5 sm:px-6 sm:pb-6">
        {/* Buttons, not links, so they warm their screens' chunks by hand. */}
        <Button size="lg" variant={(solved || raced) && !resumable ? "secondary" : "primary"} className="flex-1" onClick={onPlay} disabled={!daily} {...prefetchOnIntent("/solo/play")}>
          {t(resumable ? "soloPause.resume" : solved || raced ? "menu.dailyView" : "menu.dailyPlay")}
        </Button>
      </div>
      {/* The whole strip opens the board, not just the words (Andrew, 2026-11-16): the link's ::after covers it. */}
      <div data-card-foot className="relative flex items-center justify-between gap-3 border-t border-line bg-surface-sunken/60 px-5 py-2.5 hover:bg-surface-sunken sm:px-6">
        <TransitionLink
          to={leaderboardPath(slot)}
          onClick={() => track("mode_selected", { mode: "leaderboard", slot })}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-ink-soft after:absolute after:inset-0 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          <Trophy className="size-4 text-gold-500" aria-hidden="true" />
          {t("menu.dailyLeaderboard")}
        </TransitionLink>
        {/* Solved, and friends have too: the race among them, a button beside the board it belongs with
            (Andrew, 2026-12-02: as a line of text under the time it did not read as something to tap).
            Above the strip's link, whose ::after covers the strip. */}
        {daily && solved && key && multiplayer && (
          <FriendRaceLink puzzle={daily.puzzle} puzzleKey={key} seconds={best} shareRef={{ day: todayKey(), slot }} placement="menu" variant="chip" className="relative z-10" />
        )}
      </div>
    </Card>
  );
}

export function MenuScreen() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  // Pushes run inside the site cross-fade; the play screen gets a plain fade
  // (no bar to morph into) and the grid itself is never a named element.
  const navigate = useTransitionNavigate();
  const { handleSoloPuzzleLoaded, setSoloTheme, pendingDailyResult } = useGame();
  // A sign-in started from a finish returns here: the finish it was for posts now (useBoardJoin).
  useBoardJoin(pendingDailyResult);
  // Multiplayer needs a Supabase user. Whether Supabase is configured at all is
  // known synchronously, so hiding the friends UI in an offline build costs no
  // layout shift; whether auth has resolved is not, so while it is pending (or
  // failed) the friends UI stays mounted and merely disabled — unmounting it
  // after first paint moved everything below by 341px (site-chrome audit, item 6).
  const multiplayer = supabase !== null;
  const disabled = loading || !user;
  // The account's streaks when signed in, this device's otherwise.
  const { daily: streak, nyt: nytStreak } = useStreaks();
  // Device-dependent rows (bookmarklet, app store links) are absent from the
  // prerendered HTML and from the hydration pass, then appear on the next
  // render; a plain client render has them from the start as before.
  const hydrated = useHydrated();
  // Bookmarklet promotion is desktop-only: it needs a bookmarks bar, so on a
  // phone or tablet the row would be a dead end.
  const desktop = useMemo(() => hydrated && isDesktopBrowser(), [hydrated]);

  // Resolve once per render — deterministic per calendar day. The mini always
  // has an answer (bundled fallback); the large exists only on days one was
  // published, and its tile simply isn't there otherwise.
  const dailyMini = useDailyMini();
  const dailyMidi = useDailyPuzzle("midi");
  const dailyLarge = useDailyPuzzle("large");

  const playDaily = useCallback(
    async (daily: DailyMini | null | undefined, slot: DailySlot) => {
      track("mode_selected", { mode: "daily", slot });
      // No import step: load the daily straight into solo play. It carries no
      // file buffer, so handleSoloPuzzleLoaded won't count it as an import.
      if (!daily) return;
      if (await handleSoloPuzzleLoaded(daily.puzzle) === false) return;
      setSoloTheme(daily.theme);
      navigate("/solo/play");
    },
    [handleSoloPuzzleLoaded, setSoloTheme, navigate],
  );
  // The menu row's badge: open invites the player has not seen, else friend
  // requests waiting for an answer (a push for either lands on /race/friends).
  const { unseenInvites, friendships, active: friendsActive } = useFriends();
  // Today's dailies' finished solves to race, asked for now: the puzzle's start card and its
  // board then draw their race offers on the first frame instead of growing a moment later.
  const dailyKeys = [dailyMini, dailyMidi, dailyLarge].map((d) => (d ? puzzleIdentity(d.puzzle) : "")).filter(Boolean).join(" ");
  useEffect(() => {
    if (friendsActive && dailyKeys) prefetchRaceCandidates(dailyKeys.split(" "));
  }, [friendsActive, dailyKeys]);
  const pendingRequests = friendships.incoming.length;

  const nativeNyt = nativeNytImportAvailable();
  const accountsOnMenu = accountsAvailable();
  // Website visitors on an iPhone or iPad get pointed at the app, once it is live.
  const iosAppUrl = useMemo(
    () => (hydrated && import.meta.env.MODE !== "mobile" && isIosBrowser() ? IOS_APP_STORE_URL : null),
    [hydrated],
  );
  const androidAppUrl = useMemo(
    () => (hydrated && import.meta.env.MODE !== "mobile" && isAndroidBrowser() ? ANDROID_PLAY_STORE_URL : null),
    [hydrated],
  );

  return (
    // The class hooks (menu-page, menu-top, …) place everything on a wide
    // window, where the menu is one screen tall (index.css); a phone and any
    // window below lg never match those rules and lay out as plain blocks.
    <div className={`menu-page min-h-app crossword-bg pb-8 pt-3 sm:pt-4 ${PAGE_GUTTER}`}>
      {/* The top bar: the account avatar (or "Sign in") at the right, the one
          place the menu has for it. The row is always 44px tall so the wordmark
          sits at the same height before and after the control appears. The
          page pads no safe area of its own: on the web the browser keeps the
          content clear of the notch (no viewport-fit), and in the apps
          `.native-app #root` already pads every inset, so an inset here would
          push the bar a whole status bar further down. Fixed overlays
          (dialogs, toasts) do read the inset themselves, since they sit
          outside #root's padding. */}
      {/* Phone browsers with no app banner of their own: Android, and iOS outside Safari. */}
      <AppStoreBanner className="menu-banner -mx-4 -mt-3 mb-1 sm:-mt-4 md:-mx-6" />
      <div className="menu-top mx-auto flex min-h-11 w-full max-w-md items-center justify-end gap-3 lg:max-w-5xl">
        {/* The daily streak belongs to the player, not to one puzzle: it sits by the avatar
            (Andrew, 2026-12-02; it was in the mini card's board strip). */}
        {streak > 0 && (
          <span data-testid="menu-streak" className="inline-flex items-center gap-1.5 rounded-full bg-gold-50 px-3 py-1 text-sm font-semibold text-gold-700 tabular-nums ring-1 ring-gold-100">
            <Flame className="size-4 text-gold-500" aria-hidden="true" />
            {t("soloStats.streakDays", { count: streak })}
          </span>
        )}
        <AccountControl placement="menu" />
      </div>
      {/* The wordmark constructs via a one-shot Lottie on the first menu visit of
          the session; later visits show its final frame (see Title). */}
      <Title animate className="menu-title mb-6 mt-1 sm:mb-10 sm:mt-3" />
      {/* Notices above the dailies; on a wide window, the top of the right rail.
          The wrapper has no box of its own, so its children's margins collapse
          through it exactly as before. */}
      <div className="menu-notices">
        {/* The apps only: a newer build is live in the store (see useAppUpdate). */}
        <UpdateBanner className="mx-auto w-full max-w-md lg:max-w-5xl" />
        <SignedOutNotice className="mx-auto mb-6 w-full max-w-md lg:max-w-5xl" />
        <SoloContinue />
      </div>

      <div className="menu-grid mx-auto grid w-full max-w-md gap-8 lg:max-w-5xl lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
        {/* Front door: today's dailies. Never gated on auth loading; the mini
            waits only for the daily feed's first answer of the day (see
            useDailyMini). The large's slot is reserved with a placeholder tile
            while its feed is still unknown (undefined) and collapses only once
            the feed says there is none today (null), so a published large never
            pushes the page down after first paint. */}
        <div className="menu-dailies grid gap-4 lg:sticky lg:top-8">
          <DailyHero
            slot="mini"
            daily={dailyMini}
            multiplayer={multiplayer}
            onPlay={() => void playDaily(dailyMini, "mini")}
          />
          {dailyMidi !== null && (
            <DailyHero
              slot="midi"
              daily={dailyMidi ?? null}
              multiplayer={multiplayer}
              onPlay={() => void playDaily(dailyMidi, "midi")}
            />
          )}
          {dailyLarge !== null && (
            <DailyHero
              slot="large"
              daily={dailyLarge ?? null}
              multiplayer={multiplayer}
              onPlay={() => void playDaily(dailyLarge, "large")}
            />
          )}
          <BonusCard />
        </div>

        <div className="menu-lists grid gap-8">
          <StreakRepairCard />
          <RaceRepliesCard />
          {multiplayer && (
            <section className="grid gap-3" aria-busy={loading || undefined}>
              <Eyebrow as="h2" className="px-1">{t("menu.friendsHeading")}</Eyebrow>
              {pendingRequests > 0 && (
                // A request is answered where the player lands (a push tap, a cold
                // start), not only behind Race friends → Manage.
                <Card className="p-4" aria-label={t("friends.requestsHeading", { count: pendingRequests })}>
                  <PendingRequests />
                </Card>
              )}
              <ListGroup>
                {friendsEnabled() ? (
                  // One row for the social entry points (docs/friends-spec.md §3.6): the
                  // Race friends screen holds invites, friends, Start a room and the code.
                  <ListRow
                    icon={Swords}
                    to="/race"
                    title={
                      <span className="flex items-center gap-2">
                        {t("menu.raceHub")}
                        {unseenInvites.length > 0 ? (
                          <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
                            {t("menu.raceHubInvites", { count: unseenInvites.length })}
                          </span>
                        ) : pendingRequests > 0 ? (
                          <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
                            {t("menu.raceHubRequests", { count: pendingRequests })}
                          </span>
                        ) : null}
                      </span>
                    }
                    disabled={disabled}
                    onClick={() => track("mode_selected", { mode: "race" })}
                  />
                ) : (
                  <>
                    <ListRow
                      icon={Users}
                      to="/host-game/name"
                      title={t("menu.startGame")}
                      disabled={disabled}
                      onClick={() => track("mode_selected", { mode: "host" })}
                    />
                    <ListRow
                      icon={Hash}
                      to="/join"
                      title={t("menu.joinGame")}
                      disabled={disabled}
                      onClick={() => track("mode_selected", { mode: "join" })}
                    />
                  </>
                )}
                {/* A TV board is for a big screen: tablets and wider only (Andrew, 2026-11-13), as is the watch link below. */}
                <ListRow
                  icon={Tv}
                  to="/host"
                  title={t("menu.tvMode")}
                  disabled={disabled}
                  className="max-md:hidden"
                  onClick={() => track("mode_selected", { mode: "tv" })}
                />
              </ListGroup>
              <TransitionLink
                to="/watch"
                className="max-md:hidden justify-self-center inline-flex min-h-11 items-center text-sm font-medium text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-500"
              >
                {t("menu.watchLink")}
              </TransitionLink>
            </section>
          )}

          {/* More puzzles to solve: the backlog, other players' puzzles, your own files. */}
          <section className="grid gap-3">
            <Eyebrow as="h2" className="px-1">{t("menu.moreHeading")}</Eyebrow>
            <ListGroup>
              <ListRow
                icon={CalendarDays}
                to="/archive"
                title={t("menu.pastPuzzles")}
                onClick={() => track("mode_selected", { mode: "archive" })}
              />
              {communityEnabled() && (
                <ListRow
                  icon={Users}
                  to="/puzzles"
                  title={t("menu.communityPuzzles")}
                  onClick={() => track("mode_selected", { mode: "community" })}
                />
              )}
              {/* NYT bookmarklet — the stickiest thing the app does for
                  subscribers. Plain <a>: /install-bookmarklet is a static page. */}
              {desktop && (
                <ListRow
                  icon={Newspaper}
                  href="/install-bookmarklet"
                  title={nytStreak > 0 ? t("menu.nytTileStreak", { count: nytStreak }) : t("menu.nytTile")}
                  onClick={() => track("mode_selected", { mode: "nyt" })}
                />
              )}
              {nativeNyt && (
                <ListRow
                  icon={Newspaper}
                  tone="neutral"
                  to="/nyt-import"
                  title={t("nytImport.title")}
                  onClick={() => track("mode_selected", { mode: "import" })}
                />
              )}
              <ListRow
                icon={Upload}
                tone="neutral"
                to="/solo/import"
                title={t("menu.ownPuzzle")}
                onClick={() => track("mode_selected", { mode: "solo" })}
              />
            </ListGroup>
          </section>

          {/* More from Crossword Clash: the optional account (a benefit for
              anonymous visitors), the app for phone-browser visitors, the
              studio, and Plus — one card, AccountMenuRow owning the group so
              the sign-in row comes first and Plus last whatever the state. */}
          {(accountsOnMenu || iosAppUrl || androidAppUrl || studioRouteEnabled()) && (
            <section className="grid gap-3">
              <Eyebrow as="h2" className="px-1">{t("menu.extrasHeading")}</Eyebrow>
              <AccountMenuRow>
                {iosAppUrl && (
                  <ListRow
                    icon={Smartphone}
                    href={iosAppUrl}
                    title={t("menu.iosApp")}
                    onClick={() => track("app_store_click", { placement: "menu" })}
                  />
                )}
                {androidAppUrl && (
                  <ListRow
                    icon={Smartphone}
                    href={androidAppUrl}
                    title={t("menu.androidApp")}
                    onClick={() => track("play_store_click", { placement: "menu" })}
                  />
                )}
                {/* The studio on the home screen, not only behind the avatar menu
                    (owner's note on build 19); the gate at /studio handles sign-in
                    and the Plus pitch, so the row shows wherever the route exists. */}
                {studioRouteEnabled() && (
                  <ListRow
                    icon={PencilRuler}
                    to="/studio"
                    title={t("menu.buildPuzzle")}
                    onClick={() => track("mode_selected", { mode: "studio" })}
                  />
                )}
              </AccountMenuRow>
            </section>
          )}
        </div>
      </div>

      <div className="menu-foot mx-auto mt-10 flex w-full max-w-md flex-col items-center gap-3 lg:max-w-5xl">
        <AdSlot placement="menu-bottom" />
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <LanguageSwitcher />
          <LegalLinks />
        </div>
      </div>
    </div>
  );
}
