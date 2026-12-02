import type { NavigateFunction, NavigateOptions } from "react-router";
import { prefetchRoute } from "../routeModules";
import { nextRouteCommit } from "./routeCommit";
import { pageIsScrolled } from "./pageScroll";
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
): Promise<void> {
  if (inFlight?.to === to) return inFlight.done;
  const done: Promise<void> = run(navigate, to, options).finally(() => {
    if (inFlight?.done === done) inFlight = null;
  });
  inFlight = { to, done };
  return done;
}

async function run(navigate: NavigateFunction, to: string, options: NavigateOptions): Promise<void> {
  const chunk = prefetchRoute(to);
  // A fade never starts from a scrolled page. An app's web view draws the incoming
  // page, live during the fade, one frame at the old scroll offset: the puzzle's
  // start card showed a row too high and jumped into place (Andrew, 2026-11-20;
  // recorded in the simulator, and gone with a plain navigation). Putting the page
  // at the top first, inside the fade's update, did not remove that frame.
  // The apps only: on the website a scrolled menu's Play cut to the puzzle with
  // no fade at all (Andrew, 2026-12-02, at phone width).
  if (!canViewTransition() || (Capacitor.isNativePlatform() && pageIsScrolled())) {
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
  await withViewTransition(async () => {
    const committed = nextRouteCommit();
    await navigate(to, { ...options, flushSync: true });
    await committed;
  }, directionTo(to));
}

/**
 * Back one step in history inside the same cross-fade: the puzzle's "Go back"
 * cut straight to the menu (Andrew, 2026-12-02). The page behind was on screen
 * a moment ago, so its chunk is loaded and nothing is waited for.
 */
export async function navigateBackWithTransition(navigate: NavigateFunction): Promise<void> {
  if (!canViewTransition() || (Capacitor.isNativePlatform() && pageIsScrolled())) {
    await navigate(-1);
    return;
  }
  await withViewTransition(async () => {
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
