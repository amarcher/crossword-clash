/**
 * A thin, safe wrapper around the View Transitions API.
 *
 * `document.startViewTransition` snapshots the page, runs `update`, snapshots
 * again and cross-fades between the two (elements with a `view-transition-name`
 * get their own group and morph instead). The wrapper feature-detects, skips
 * under prefers-reduced-motion, and swallows all three of the transition's
 * rejectable promises: a skipped or interrupted transition rejects at least one
 * of them, and an unhandled rejection is a console error even when the page
 * looks right.
 */
export function canViewTransition(): boolean {
  if (typeof document === "undefined" || typeof document.startViewTransition !== "function") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

const swallow = () => {};

/** Which way a page change goes: the apps slide (index.css, `vt-forward` / `vt-back` on <html>); the website cross-fades either way. */
export type TransitionDirection = "forward" | "back";

/** Runs `update` inside a view transition when possible, else plainly. Resolves once the DOM update is done. */
export async function withViewTransition(update: () => void | Promise<void>, direction?: TransitionDirection): Promise<void> {
  if (!canViewTransition()) {
    await update();
    return;
  }
  const root = document.documentElement;
  if (direction) root.classList.add(`vt-${direction}`);
  // The apps slide: a logo or bar the old page did not have would otherwise sit
  // still in its own layer while its page slides in around it.
  const before = root.classList.contains("native-app") ? namesOnPage() : null;
  let unpaired: HTMLElement[] = [];
  const transition = document.startViewTransition(async () => {
    await update();
    if (before) unpaired = unpairNewNames(before);
  });
  transition.ready.catch(swallow);
  transition.finished.catch(swallow).finally(() => {
    if (direction) root.classList.remove(`vt-${direction}`);
    for (const el of unpaired) el.style.viewTransitionName = "";
  });
  // If the update itself threw, the caller still gets a settled promise; the
  // transition is skipped and the DOM is whatever `update` left behind.
  await transition.updateCallbackDone.catch(swallow);
}

/** The elements that carry a transition name of their own (index.css): the site bar and the logo. */
const NAMED = ".vt-brand, .vt-site-bar";

function namesOnPage(): Set<string> {
  const names = new Set<string>();
  for (const el of document.querySelectorAll<HTMLElement>(NAMED)) {
    const name = getComputedStyle(el).viewTransitionName;
    if (name && name !== "none") names.add(name);
  }
  return names;
}

/**
 * A name the new page has and the old one did not (back from a puzzle, which has
 * no logo, to the menu's wordmark) has nothing to morph from: its element joins
 * the page's own snapshot for this transition, so it slides in with the page
 * instead of appearing in place mid-slide (Andrew, 2026-12-02). The opposite case,
 * a name only the old page had, is already captured by then; index.css sends it
 * away with its page (`::view-transition-old(*):only-child`).
 */
function unpairNewNames(before: Set<string>): HTMLElement[] {
  const dropped: HTMLElement[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(NAMED)) {
    const name = getComputedStyle(el).viewTransitionName;
    if (name && name !== "none" && !before.has(name)) {
      el.style.viewTransitionName = "none";
      dropped.push(el);
    }
  }
  return dropped;
}
