import { useEffect, useState } from "react";

/**
 * Whether a sticky bar has content scrolled under it: a 1px sentinel placed
 * just before the bar leaves the viewport once the bar sticks. Returns a
 * callback ref for the sentinel (it may mount after the page does) and the
 * answer; the bar wears `edge-shadow` and `data-scrolled` (index.css) so it
 * is flat at rest and lifted while the page runs under it.
 */
export function useScrolledUnder() {
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setUnder(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    io.observe(sentinel);
    return () => io.disconnect();
  }, [sentinel]);
  return [setSentinel, under] as const;
}
