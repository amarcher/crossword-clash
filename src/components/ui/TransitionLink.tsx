import { useCallback, type MouseEvent } from "react";
import { Link, type LinkProps } from "react-router";
import { prefetchRoute } from "../../routeModules";
import { useTransitionNavigate } from "../../hooks/useTransitionNavigate";
import type { TransitionDirection } from "../../lib/viewTransition";

interface TransitionLinkProps extends Omit<LinkProps, "to"> {
  to: string;
  /** The apps' slide, when the path alone can't tell; else `directionTo` decides. */
  direction?: TransitionDirection;
  /**
   * False: navigate in place, with no page transition (still warming the chunk
   * on intent). For tabs, whose page stays put while only their content changes
   * (Andrew, 2026-12-03: the board tabs moved the whole page).
   */
  transition?: boolean;
}

/** A click the browser would handle in this tab: left button, no modifier, no target. */
function isPlainClick(event: MouseEvent<HTMLAnchorElement>, target: string | undefined): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    (!target || target === "_self")
  );
}

/**
 * A router Link that warms its route's chunk on intent (pointer enter, focus,
 * touch start) and, on a plain click, navigates inside the site cross-fade.
 * Modified clicks (new tab, etc.) and `target` links fall through to the Link.
 */
export function TransitionLink({ to, direction, transition = true, onClick, onPointerEnter, onFocus, onTouchStart, replace, state, target, ...rest }: TransitionLinkProps) {
  const go = useTransitionNavigate();
  const warm = useCallback(() => {
    prefetchRoute(to);
  }, [to]);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || !isPlainClick(event, target) || !transition) return;
    event.preventDefault();
    go(to, { replace, state }, direction);
  };

  return (
    <Link
      to={to}
      replace={replace}
      state={state}
      target={target}
      onClick={handleClick}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        warm();
      }}
      onFocus={(event) => {
        onFocus?.(event);
        warm();
      }}
      onTouchStart={(event) => {
        onTouchStart?.(event);
        warm();
      }}
      {...rest}
    />
  );
}
