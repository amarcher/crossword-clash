import { useLayoutEffect } from "react";
import { Outlet, ScrollRestoration, useLocation, useNavigationType } from "react-router";
import { NavigationProgress } from "../components/NavigationProgress";
import { signalRouteCommit } from "../lib/routeCommit";
import { takeHeldScroll } from "../lib/pageScroll";

/**
 * Pathless layout around every route. It holds the pieces of site chrome that
 * must outlive any one layout: scroll restoration (top on push, restored on
 * back/forward — a no-op on the full-height, overflow-hidden game screens),
 * the pending bar shown when a route's chunk is slow to arrive, and the
 * "location committed" signal the route cross-fade waits for.
 */
export function SiteFrame() {
  const { key } = useLocation();
  const navigationType = useNavigationType();
  // After the DOM mutation, before paint: the new route is really on screen.
  useLayoutEffect(() => {
    // Back to a page the apps left from a held scroll: the router recorded it at
    // the top, so its real offset comes from the hold (pageScroll.ts). This runs
    // after ScrollRestoration's own restore, which is a child of this frame.
    if (navigationType === "POP") {
      const y = takeHeldScroll(key);
      if (y !== undefined) window.scrollTo({ top: y, left: 0, behavior: "instant" });
    }
    signalRouteCommit();
  }, [key, navigationType]);

  return (
    <>
      <ScrollRestoration />
      <NavigationProgress />
      <Outlet />
    </>
  );
}
