import { useEffect, useState } from "react";

/** How long a page waits for its reads before it draws with what it has. */
export const SETTLE_MS = 1500;

/**
 * True once `ready`, or once `ms` have passed since the page mounted: a page
 * that draws in one piece (Andrew, 2026-12-02: nothing moves after it lands)
 * waits for what it shows, but never for a read that is slow or failed.
 */
export function useSettled(ready: boolean, ms = SETTLE_MS): boolean {
  const [waited, setWaited] = useState(false);
  // The web fonts too: text set in the fallback rewraps when they swap in (a
  // title went to two lines 15ms after its page drew).
  const [fonts, setFonts] = useState(() => typeof document === "undefined" || !document.fonts || document.fonts.status === "loaded");
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), ms);
    return () => window.clearTimeout(timer);
  }, [ms]);
  useEffect(() => {
    if (fonts) return;
    let live = true;
    void document.fonts.ready.then(() => live && setFonts(true));
    return () => {
      live = false;
    };
  }, [fonts]);
  // Once drawn, a page stays drawn: a read that flips back to loading (the
  // account becoming a signed-in one) never puts the placeholder back.
  const now = (ready && fonts) || waited;
  const [drawn, setDrawn] = useState(now);
  if (now && !drawn) setDrawn(true);
  return now || drawn;
}

/**
 * Whether the account is known well enough to draw what depends on it (or
 * there is none to know): signed in or not, Plus or not, and a signed-in
 * account's username (which decides the friends screens' prompts).
 */
export function accountKnown(account: { available: boolean; ready: boolean; plusReady: boolean; user?: unknown; profileReady?: boolean } | null | undefined): boolean {
  return !account || !account.available || (account.ready && account.plusReady && (!account.user || account.profileReady !== false));
}
