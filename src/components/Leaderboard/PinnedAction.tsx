import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** How a two-button row fits: both labels whole, the secondary's short label, or one above the other. */
type Fit = "full" | "short" | "stack";

/**
 * A board's one action (Play, or "Watch you vs. the board" once solved). On a
 * phone it is pinned to the bottom of the screen over a fade of the page, with
 * room kept under the board so nothing hides behind it (Andrew, 2026-12-03:
 * the prototype's Play sat at the bottom); side by side, and from `lg` up, it
 * stays in the page. Fixed outside #root's padding, so it reads the inset itself.
 *
 * `secondary` (Watch solves before the puzzle is solved) joins the pinned bar
 * on the same row, to the left of the action (Andrew, 2026-12-04: one pinned
 * row, no taller than Play alone). No label may wrap or run past its button:
 * the row measures itself and steps down from both labels whole, to the
 * secondary's short label, to the two buttons stacked.
 */
export function PinnedAction({
  pin,
  children,
  secondary,
}: {
  pin: boolean;
  children: ReactNode;
  /** Renders the secondary button: `short` asks for its short label, `block` for full width. */
  secondary?: (short: boolean, block: boolean) => ReactNode;
}) {
  const kids = (Array.isArray(children) ? children : [children]).filter(Boolean);
  const row = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>("full");
  const [measure, setMeasure] = useState(0);
  const paired = !!secondary && kids.length === 1;

  // Start over from "full" whenever the row's width changes, and once the fonts have arrived.
  useLayoutEffect(() => {
    const el = row.current;
    if (!paired || !el) return;
    let last = -1;
    const again = () => {
      setFit("full");
      setMeasure((n) => n + 1);
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(([entry]) => {
            const width = Math.round(entry.contentRect.width);
            if (width !== last) {
              last = width;
              again();
            }
          });
    observer?.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => live && again());
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [paired]);

  // Step down when a label does not fit (its button's content is wider than the button), or when
  // the action would end up narrower than the button beside it: Play stays the larger of the two.
  useLayoutEffect(() => {
    const el = row.current;
    if (!paired || !el || fit === "stack") return;
    const buttons = [...el.querySelectorAll("button")];
    const over = buttons.some((b) => b.scrollWidth > b.clientWidth + 1);
    const [side, main] = buttons;
    const squeezed = !!side && !!main && main.clientWidth < side.clientWidth;
    if (over || squeezed) setFit(fit === "full" ? "short" : "stack");
  }, [paired, fit, measure]);

  if (kids.length === 0 && !secondary) return null;
  const body = !secondary ? (
    <div className="grid gap-2.5">{kids}</div>
  ) : kids.length === 0 ? (
    <div className="grid gap-2.5">{secondary(false, true)}</div>
  ) : (
    <div ref={row} data-fit={fit} className={fit === "stack" ? "grid gap-2.5" : "flex gap-2.5"}>
      {fit === "stack" ? (
        <>
          {secondary(false, true)}
          {kids}
        </>
      ) : (
        <>
          <div className="flex shrink-0">{secondary(fit === "short", false)}</div>
          {/* min-w-0 down to the button, so a label too long for it overflows the button itself, where the check above sees it. */}
          <div className="flex min-w-0 flex-1 [&>*]:min-w-0">{kids}</div>
        </>
      )}
    </div>
  );
  if (!pin) return body;
  return (
    <>
      {/* Room under the board for the bar: taller when its buttons stack. */}
      <div aria-hidden="true" className={`${paired && fit === "stack" ? "h-[7.5rem]" : "h-16"} lg:hidden`} />
      <div
        data-testid="pinned-action"
        className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-canvas from-70% to-transparent px-4 pt-8 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:bg-none lg:p-0"
      >
        <div className="mx-auto max-w-md lg:max-w-none">{body}</div>
      </div>
    </>
  );
}
