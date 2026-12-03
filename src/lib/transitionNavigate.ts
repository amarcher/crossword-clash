import type { NavigateFunction, NavigateOptions } from "react-router";
import { prefetchRoute } from "../routeModules";
import { nextRouteCommit } from "./routeCommit";
import { holdScrollAtTop } from "./pageScroll";
import { Capacitor } from "@capacitor/core";
import { canViewTransition, withViewTransition, type TransitionDirection } from "./viewTransition";

/**
 * How long to wait for a route's chunk before giving up on the cross-fade.
 * The page is frozen on the old snapshot while a view transition's update
 * callback runs, so a transition must not be started around a chunk download:
 * on a slow network that would freeze input for seconds with no feedback. A
 * chunk warmed by prefetch-on-intent, or small enough to arrive within this
 * budget, gets the fade; anything slower gets the plain navigation and the
 * pending bar after its own 150 ms.
 */
export const TRANSITION_WAIT_MS = 150;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The navigation on its way. Some moves are asked for twice within a frame
 * (the lobby's Start handler and its game-started effect both go to the play
 * screen); a second transition would cut the first one's fade short and then
 * fade the new page into itself, so a repeat for the same target joins the
 * first instead.
 */
let inFlight: { to: string; done: Promise<void> } | null = null;

/**
 * Navigate inside a root cross-fade (`::view-transition-*(root)` in index.css),
 * holding any element named `site-bar` / `brand` still or morphing it.
 *
 * React Router v7 wraps its state updates in `React.startTransition`, so the
 * router's own `{ flushSync: true }` (which needs the RouterProvider from
 * `react-router/dom`) is the only way to have the new route committed before
 * the transition captures its "new" snapshot — and the navigation must be
 * awaited, because the router resolves it asynchronously even with no loaders.
 * Even then a route's FIRST render commits a few milliseconds after `navigate`
 * resolves, so the update also waits for SiteFrame's commit signal.
 */
export function navigateWithTransition(
  navigate: NavigateFunction,
  to: string,
  options: NavigateOptions = {},
  direction?: TransitionDirection,
): Promise<void> {
  if (inFlight?.to === to) return inFlight.done;
  const done: Promise<void> = run(navigate, to, options, direction).finally(() => {
    if (inFlight?.done === done) inFlight = null;
  });
  inFlight = { to, done };
  return done;
}

async function run(navigate: NavigateFunction, to: string, options: NavigateOptions, direction?: TransitionDirection): Promise<void> {
  const chunk = prefetchRoute(to);
  if (!canViewTransition()) {
    await navigate(to, options);
    return;
  }
  if (chunk) {
    const loaded = await Promise.race([
      chunk.then(
        () => true,
        () => false,
      ),
      wait(TRANSITION_WAIT_MS).then(() => false),
    ]);
    if (!loaded) {
      await navigate(to, options);
      return;
    }
  }
  const release = holdForApps();
  await withViewTransition(async () => {
    release();
    const committed = nextRouteCommit();
    await navigate(to, { ...options, flushSync: true });
    await committed;
  }, direction ?? directionTo(to));
}

/**
 * The apps' web view draws the incoming page, live during a transition, one frame
 * at the old scroll offset when the page scrolls to the top inside the update: the
 * puzzle's start card showed a row too high and jumped into place (2026-11-20,
 * recorded in the simulator; resetting the scroll inside the update, with or
 * without waiting frames, kept that frame). So the apps skipped every transition
 * from a scrolled page, and Community, below the fold on a phone's menu, cut in
 * (Andrew, 2026-12-02). Now the scroll is taken out before the transition starts,
 * invisibly (`holdScrollAtTop`), so nothing scrolls during it. The website never
 * had the frame and keeps its scroll.
 */
function holdForApps(): () => void {
  return Capacitor.isNativePlatform() ? holdScrollAtTop() : () => {};
}

/**
 * Back one step in history inside the same cross-fade: the puzzle's "Go back"
 * cut straight to the menu (Andrew, 2026-12-02). The page behind was on screen
 * a moment ago, so its chunk is loaded and nothing is waited for.
 */
export async function navigateBackWithTransition(navigate: NavigateFunction): Promise<void> {
  if (!canViewTransition()) {
    await navigate(-1);
    return;
  }
  const release = holdForApps();
  await withViewTransition(async () => {
    release();
    const committed = nextRouteCommit();
    await navigate(-1);
    await committed;
  }, "back");
}

/**
 * Which way a move to `to` goes, for the apps' slide (Andrew, 2026-12-02:
 * slide in the apps like iOS navigation, cross-fade on the website): to the
 * menu or the home route, or up to a path that contains this one (Friends →
 * Race friends), is back; anything else drills in.
 */
export function directionTo(to: string, from: string = typeof location === "undefined" ? "" : location.pathname): TransitionDirection {
  const path = to.split(/[?#]/)[0] || "/";
  if (path === "/menu" || path === "/") return "back";
  if (path !== from && from.startsWith(path.endsWith("/") ? path : `${path}/`)) return "back";
  return "forward";
}
