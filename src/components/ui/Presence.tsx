import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Keeps an overlay on screen while it animates out (Andrew, 2026-12-02: every
 * popup vanished the moment it closed). Wrap the conditional render:
 *
 *   <Presence>{open && <Dialog … />}</Presence>
 *
 * While its child is there it renders it as is. When the child goes away it
 * keeps rendering the last one, marked `data-presence="closed"` and `inert`,
 * until the exit animations index.css runs on that marker (the ones whose
 * name ends in `-out`) have finished, then lets it go. Without such an
 * animation, or without the Web Animations API (jsdom), it lets go at once,
 * so tests and unstyled callers see the old immediate close.
 *
 * The wrapper is `display: contents`, so it adds no box; fixed and absolute
 * overlays lay out exactly as before. Content in a portal is outside it and
 * gets no exit.
 */
export function Presence({ children }: { children: ReactNode }) {
  const present = children !== null && children !== undefined && children !== false && children !== "";
  const [state, setState] = useState<{ node: ReactNode; exiting: boolean }>({ node: present ? children : null, exiting: false });
  // Derived during render (React's "adjusting state when a prop changes"):
  // follow the child while it is there, keep the last one when it leaves.
  if (present && (state.node !== children || state.exiting)) setState({ node: children, exiting: false });
  else if (!present && state.node !== null && !state.exiting) setState({ node: state.node, exiting: true });

  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!state.exiting) return;
    const exits = (ref.current?.getAnimations?.({ subtree: true }) ?? []).filter(
      (a) => "animationName" in a && String((a as CSSAnimation).animationName).endsWith("-out"),
    );
    if (exits.length === 0) {
      setState({ node: null, exiting: false });
      return;
    }
    let live = true;
    void Promise.allSettled(exits.map((a) => a.finished)).then(() => {
      if (live) setState({ node: null, exiting: false });
    });
    return () => {
      live = false;
    };
  }, [state]);

  if (state.node === null) return null;
  return (
    <div ref={ref} data-presence={state.exiting ? "closed" : "open"} inert={state.exiting || undefined} style={{ display: "contents" }}>
      {state.node}
    </div>
  );
}
