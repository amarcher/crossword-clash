import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { buttonClass } from "../ui";
import type { RaceCandidate } from "../../lib/race";
import { formatDuration } from "../../lib/soloStats";

/** At most this many solves play beside the viewer's. */
export const WATCH_MAX = 3;

/** Who starts ticked: friends, up to the cap; with no friend on the board, the fastest solve. */
export function initialWatchPicks(candidates: readonly RaceCandidate[]): string[] {
  const friends = candidates.filter((c) => c.friend).slice(0, WATCH_MAX);
  if (friends.length > 0) return friends.map((c) => c.userId);
  return candidates.slice(0, 1).map((c) => c.userId);
}

interface WatchPickerProps {
  /** "versus": solved, the picks play beside your own solve. "solves": not solved yet, the picks play as colour only. */
  mode?: "versus" | "solves";
  candidates: readonly RaceCandidate[];
  /** Resolves once the replay is on screen (or failed); the button waits on it. */
  onWatch: (userIds: string[]) => Promise<void> | void;
  onClose: () => void;
}

/**
 * "Watch you vs. the board" (Andrew, 2026-12-03): after solving, the board's
 * one way to see how others did it — pick up to three recorded solves (friends
 * first, then the fastest public ones) to play beside your own on one clock.
 * It replaced a Watch button on every row.
 */
export function WatchPicker({ mode = "versus", candidates, onWatch, onClose }: WatchPickerProps) {
  const solves = mode === "solves";
  const { t } = useTranslation();
  const titleId = useId();
  const [picked, setPicked] = useState<string[]>(() => initialWatchPicks(candidates));
  const [busy, setBusy] = useState(false);
  const watchRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    watchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, [onClose]);

  const toggle = (id: string) =>
    setPicked((now) => (now.includes(id) ? now.filter((p) => p !== id) : now.length >= WATCH_MAX ? now : [...now, id]));
  const friends = candidates.filter((c) => c.friend);
  const others = candidates.filter((c) => !c.friend);
  const watch = async () => {
    if (picked.length === 0 || busy) return;
    setBusy(true);
    try {
      await onWatch(picked);
    } finally {
      setBusy(false);
    }
  };

  const group = (label: string, list: readonly RaceCandidate[]) =>
    list.length > 0 && (
      <fieldset className="grid">
        <legend className="px-1 pb-1.5 text-xs font-bold uppercase tracking-[0.08em] text-subtle">{label}</legend>
        <div className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
          {list.map((c) => {
            const on = picked.includes(c.userId);
            const full = !on && picked.length >= WATCH_MAX;
            return (
              <label
                key={c.userId}
                className={`flex min-h-14 items-center gap-3 px-4 ${full ? "opacity-50" : "cursor-pointer"} ${on ? "bg-brand-50" : "bg-surface"}`}
              >
                <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(c.userId)} className="size-5 shrink-0 accent-brand-600" />
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{c.username}</span>
                {c.seconds !== null && <span className="font-semibold tabular-nums text-ink-soft">{formatDuration(c.seconds)}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
    );

  return (
    <div
      className="fixed inset-0 z-dialog flex items-end justify-center overscroll-contain sm:items-center"
      style={{ padding: "max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left))" }}
    >
      <div data-testid="watch-picker-backdrop" className="ov-scrim absolute inset-0" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ov-dialog relative grid max-h-full w-full max-w-sm gap-4 overflow-y-auto overscroll-contain rounded-3xl border border-line bg-surface p-5 text-ink shadow-overlay"
      >
        <div>
          <h2 id={titleId} className="font-display text-xl font-bold tracking-tight">
            {t(solves ? "leaderboard.watchSolves" : "leaderboard.watchPickerTitle")}
          </h2>
          <p className="mt-1 text-sm text-muted">{t(solves ? "leaderboard.watchSolvesBody" : "leaderboard.watchPickerBody", { count: WATCH_MAX })}</p>
        </div>
        {group(t("leaderboard.watchPickerFriends"), friends)}
        {group(t("leaderboard.watchPickerBoard"), others)}
        <div className="grid gap-2">
          <button ref={watchRef} type="button" onClick={() => void watch()} disabled={picked.length === 0 || busy} aria-busy={busy || undefined} className={buttonClass("primary", "lg", "w-full")}>
            {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {t("leaderboard.watchPickerGo", { count: picked.length })}
          </button>
          <button type="button" onClick={onClose} className={buttonClass("ghost", "lg", "w-full")}>
            {t("confirmDialog.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
