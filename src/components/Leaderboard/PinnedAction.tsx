/**
 * A board's one action (Play, or "Watch you vs. the board" once solved). On a
 * phone it is pinned to the bottom of the screen over a fade of the page, with
 * room kept under the board so nothing hides behind it (Andrew, 2026-12-03:
 * the prototype's Play sat at the bottom); side by side, and from `lg` up, it
 * stays in the page. Fixed outside #root's padding, so it reads the inset itself.
 */
export function PinnedAction({ pin, children }: { pin: boolean; children: React.ReactNode }) {
  const kids = (Array.isArray(children) ? children : [children]).filter(Boolean);
  if (kids.length === 0) return null;
  if (!pin) return <>{kids}</>;
  return (
    <>
      <div aria-hidden="true" className="h-16 lg:hidden" />
      <div
        data-testid="pinned-action"
        className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-canvas from-70% to-transparent px-4 pt-8 pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:bg-none lg:p-0"
      >
        <div className="mx-auto grid max-w-md gap-2.5 lg:max-w-none">{kids}</div>
      </div>
    </>
  );
}
