/**
 * Thin wrapper over Google Analytics 4 (gtag.js, configured in index.html).
 *
 * Two reasons this exists:
 *  1. The app is a single-page app (createBrowserRouter). gtag only fires a
 *     `page_view` on the very first HTML load, so without manual tracking GA4
 *     sees one pageview per session and nothing after. `trackPageView()` (wired
 *     in RootLayout/HostLayout) restores per-route pageviews.
 *  2. GA4 has no behavioral events for this app. `track()` emits the funnel
 *     events (import → play → complete → multiplayer → narrator) so we can
 *     actually answer "what are people playing and do they use the narrator?".
 *
 * No-ops safely when gtag is absent (dev without the GA script, tests, or an
 * ad-blocker). Never throws.
 */
import { isTestDevice } from "./testDevice";

type GtagFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    gtag?: GtagFn;
    dataLayer?: unknown[];
  }
}

/** Funnel events. Keep names snake_case and stable — renaming orphans history. */
export type AnalyticsEvent =
  /** Param `import_source` (file | url | bookmarklet) — never `source`: GA4 treats `source`/`medium`/`campaign` event params as traffic-source overrides, which relabelled Bing sessions as "classic". */
  | "puzzle_imported"
  | "mode_selected"
  | "game_started"
  /** Params include `autocheck` (the solo setting for this solve) and `assisted` (a revealed square). */
  | "puzzle_completed"
  | "solo_solve_again"
  /** The solo Autocheck switch was flipped. Param `on`. */
  | "autocheck_toggled"
  /** Solo without autocheck: a check or a reveal was asked for. Param `scope` (puzzle | word | reveal). */
  | "puzzle_checked"
  /** A race against recorded solves began (race.ts). Params: `ghosts` (1-3), `friends` (how many of them are friends). */
  | "race_started"
  | "streak_repair_started"
  | "bonus_viewed"
  | "bonus_started"
  | "bonus_completed"
  /** A letter autocheck refused, named for its likely cause (src/lib/typingLog.ts). Params `mode`, `gap_ms`, `input`. */
  | "letter_refused_next"
  | "letter_refused_repeat"
  | "letter_refused_neighbour"
  | "letter_refused_other"
  | "letter_touch_corrected"
  /** A solver opened the Stats page from somewhere other than the account page. Param `from` (completion). */
  | "stats_opened"
  | "room_replay_opened"
  /** A puzzle finished in a room was opened again on that room's result (RoomResultScreen). Param `size`. */
  | "room_result_opened"
  /** A recorded solve was replayed after the finish. Params `racing`: the viewer's own solve played with it; `placement`: "leaderboard" from a board row. */
  | "replay_watched"
  /** The race (friendRace.ts) opened. Params `racers`, `own`: the viewer's solve is in it; from a daily board `slot`, `past`; from the finish dialog `placement`: "completion". */
  | "friend_race_opened"
  /** The race shared from its dialog. Params `method`, `racers`, `clip`: the link carries the clip. */
  | "friend_race_shared"
  /** A shared race's link opened (SharedRace). Params `view`: "race" (the viewer's own friends' race) or "clip" (the link's colours-only clip), `racers`. */
  | "shared_race_opened"
  /** "Race" on a daily board row (race.ts). Params `slot`, `past`. */
  | "leaderboard_race"
  /** "Send X your solve" after racing a shared link's sender. Params `method`, `outcome`, `verdict` (beat | lost | tied). */
  | "race_share_back"
  | "narrator_enabled"
  | "language_changed"
  | "result_shared"
  | "challenge_created"
  | "challenge_accepted"
  | "challenge_replay_shown"
  | "challenge_forwarded"
  | "live_bridge"
  | "leaderboard_viewed"
  | "friend_link_shared"
  | "friend_link_opened"
  | "leaderboard_filter"
  | "board_join"
  /** The guest's rank or streak card was drawn (guestOffer.ts). Params `placement` (finish | board), `kind` (rank | streak). A tap is `account_sign_in_started` with placement `<placement>-<kind>`. */
  | "guest_offer_shown"
  /** A website visitor on iOS followed the App Store link. Param `placement`. */
  | "app_store_click"
  /** A phone visitor closed our own get-the-app banner (AppStoreBanner). Params `placement`, `store` (ios | android). */
  | "app_banner_dismissed"
  /** A website visitor on Android followed the Google Play link. Param `placement`. */
  | "play_store_click"
  /**
   * Fired from the STATIC /install-bookmarklet page (bookmarklet/install-page.html
   * has its own gtag snippet — it is outside the React bundle by design).
   * Listed here so the event vocabulary stays in one place. Param `method`:
   * "drag" | "contextmenu" | "click".
   */
  | "bookmarklet_install_intent"
  /** A solver tapped a provider in the account sheet. Params `provider`, `placement`. */
  | "account_sign_in_started"
  /** A signed-in solver saved a username (first pick or a change). Param `first`. */
  | "username_saved"
  /** A signed-in solver deleted their account. */
  | "account_deleted"
  /** The Plus pitch was shown. Params `placement`, `feature` (archive | studio | narrator | …). */
  | "paywall_viewed"
  /** A visitor tapped a plan. Params `channel` (stripe | revenuecat), `plan` (monthly | annual), `placement`. */
  | "checkout_started"
  /** A purchase went through (the Checkout return, or the store sheet). Params `channel`, `plan`. */
  | "purchase_completed"
  /** "Restore purchases" in the app found an entitlement. */
  | "purchase_restored"
  /** A studio author published (or updated) a community puzzle. Params `size`, `difficulty`, `lang`, `update`. */
  | "puzzle_published"
  /** An author took a community puzzle down. */
  | "puzzle_unpublished"
  /** A player reported a community puzzle. Param `reason`. */
  | "puzzle_reported"
  /** A player hid an author's puzzles on this device. */
  | "author_hidden"
  /** "Make your own crossword" tapped on the community page. Params `placement` (community-card | community-row), `plus` (true: straight to the studio; false: the Plus sheet). */
  | "make_your_own"
  /** The apps' "update available" banner was shown. Param `version` (the store's version name, or Play's version code). */
  | "app_update_shown"
  /** The player tapped Update on that banner. Param `version`. */
  | "app_update_tapped"
  /** The player tapped Later on that banner. Param `version`. */
  | "app_update_dismissed"
  /** Friends (docs/friends-spec.md §7): a request went out. Params `method` (username | raced | post-race, the completion modal's "Raced with you"), `outcome` (pending | accepted | sent). */
  | "friend_request_sent"
  /** Accept / Decline on a request. Param `accepted`. */
  | "friend_request_responded"
  | "friend_removed"
  | "player_blocked"
  /** An in-app invite was written. Params `channel` (inapp), `kind` (room | beat). */
  | "room_invite_sent"
  /** The invitee tapped Join. Params `via` (banner | inbox), `kind`. */
  | "room_invite_opened"
  /** A tap on the Race friends screen. Params `action` (invite-join | challenge | start | join-code | add-friend | sign-in), `signed_in`. */
  | "race_action"
  /** Our own question before the OS prompt was shown / answered Not now. Param `placement` (first_open | after_daily). */
  | "push_ask_shown"
  | "push_ask_declined"
  /** Push (docs/friends-spec.md §7): the OS prompt was shown. Param `placement` (account | completion). */
  | "push_permission_prompted"
  /** The answer to that prompt. Params `placement`, `granted`. */
  | "push_permission_result"
  /** A notification tap launched or foregrounded the app. */
  | "push_opened"
  /** The daily reminder switch. Params `on`, `hour`, `placement`. */
  | "reminder_toggled"
  /** Room rendezvous (docs/friends-spec.md §3.7): the host's "joined your room" banner was shown. Param `via` (banner). */
  | "room_joined_notified"
  /** A waiting joiner's Nudge host went through. Param `next_in_seconds` (the ladder's next wait). */
  | "room_nudge_sent"
  /** The invitee tapped Can't now. Param `via` (banner | inbox). */
  | "room_invite_declined";

type EventParams = Record<string, string | number | boolean | undefined>;

function gtag(): GtagFn | undefined {
  if (typeof window === "undefined" || isTestDevice()) return undefined;
  return window.gtag;
}

/**
 * Emit a custom GA4 event. Undefined params are dropped so callers can pass
 * optional fields without guarding each one.
 */
export function track(event: AnalyticsEvent, params: EventParams = {}): void {
  const g = gtag();
  if (!g) return;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) clean[k] = v;
  }
  try {
    g("event", event, clean);
  } catch {
    // Analytics must never break the app.
  }
}

/** Manually report an SPA route change as a GA4 page_view. */
export function trackPageView(path: string): void {
  const g = gtag();
  if (!g) return;
  try {
    g("event", "page_view", {
      page_path: path,
      page_location: typeof window !== "undefined" ? window.location.href : path,
    });
  } catch {
    // ignore
  }
}
