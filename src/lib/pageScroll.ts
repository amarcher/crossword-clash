/** Scroll offsets taken out by `holdScrollAtTop`, by history entry key. */
const held = new Map<string, number>();

/**
 * Puts a scrolled page at the top without anything moving on screen: the page's
 * root is shifted up by the scroll offset and the document scrolled to 0 in the
 * same task, so the next frame looks exactly like the last. A view transition
 * started after it captures the page as it looked, and the new page then
 * renders at the top with no scroll change during the transition
 * (transitionNavigate.ts). Returns the release, which drops the shift; call it
 * inside the transition's update, before the new page renders. A page at the
 * top gets a no-op.
 *
 * React Router records a page's scroll when a navigation starts, which is now 0,
 * so the offset is also kept under the history entry's key for `takeHeldScroll`:
 * SiteFrame puts it back when Back returns to that entry.
 */
export function holdScrollAtTop(root: HTMLElement | null = typeof document === "undefined" ? null : document.getElementById("root")): () => void {
  const y = typeof window === "undefined" ? 0 : window.scrollY;
  if (!root || y <= 0) return () => {};
  // React Router's key for this entry: the app's first page has no history state and is "default".
  held.set((window.history.state as { key?: string } | null)?.key || "default", y);
  root.style.translate = `0 ${-y}px`;
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  return () => {
    root.style.translate = "";
  };
}

/** The offset `holdScrollAtTop` took from this history entry, once. */
export function takeHeldScroll(key: string): number | undefined {
  const y = held.get(key);
  held.delete(key);
  return y;
}
