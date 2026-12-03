import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, PlayCircle } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useRaceCandidates } from "../../hooks/useRace";
import { useRaceName } from "../../hooks/useRaceName";
import type { RaceSolve } from "../../lib/friendRace";
import { loadViewerRace } from "../../lib/viewerRace";
import { track } from "../../lib/analytics";
import type { Puzzle, PuzzleRef } from "../../types/puzzle";
import { Presence } from "../ui";

// Loaded on the first tap: the menu carries the link, not the race.
const FriendRaceDialog = lazy(() => import("./FriendRaceDialog").then((m) => ({ default: m.FriendRaceDialog })));

interface FriendRaceLinkProps {
  puzzle: Puzzle;
  puzzleKey: string;
  /** The viewer's finish time, for a recording only this device holds. */
  seconds?: number;
  /** Where the site links to this puzzle (today's daily carries none itself). */
  shareRef?: PuzzleRef | null;
  /** Where this is shown, for analytics. */
  placement: string;
  /** `chip`: a small button for a card's board strip; `link` (default): a line of text. */
  variant?: "link" | "chip";
  className?: string;
}

const LINK = "inline-flex min-h-11 items-center gap-1.5 max-w-full rounded-lg text-left text-sm font-semibold text-brand-700 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-500";
// Arrives once the friends' recordings answer, in a slot the strip already has: it fades in, nothing moves.
const CHIP = "lift inline-flex h-9 min-w-0 max-w-[60%] shrink items-center gap-1.5 rounded-full bg-surface px-3 text-sm font-semibold text-brand-700 shadow-card ring-1 ring-brand-200 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-brand-500 animate-[ov-fade-in_var(--dur-base)_var(--ease-enter)_both] before:absolute before:-inset-y-1 before:inset-x-0";

/**
 * "Watch your race with N friends" for a solved puzzle (friendRace.ts): a
 * quiet link that renders nothing until a friend has a recorded solve of the
 * puzzle, and opens the race over the page it is on.
 */
export function FriendRaceLink({ puzzle, puzzleKey, seconds, shareRef, placement, variant = "link", className = "" }: FriendRaceLinkProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const ownName = useRaceName();
  const candidates = useRaceCandidates(puzzleKey, true);
  const friends = useMemo(() => candidates.filter((c) => c.friend), [candidates]);
  const [race, setRace] = useState<{ solves: RaceSolve[]; letters: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  const open = useCallback(async () => {
    if (loading || !user) return;
    setLoading(true);
    try {
      const found = await loadViewerRace(user.id, puzzleKey, seconds, ownName);
      if (!found) return;
      setRace({ solves: found.solves, letters: found.letters });
      track("friend_race_opened", { placement, racers: found.solves.length, own: found.own });
    } catch (err) {
      console.warn("The race:", err);
    } finally {
      setLoading(false);
    }
  }, [loading, user, puzzleKey, seconds, placement, ownName]);

  if (friends.length === 0 || !user) return null;
  const label = { count: friends.length, name: friends[0].username };
  return (
    <>
      <button
        type="button"
        data-testid="friend-race-link"
        data-race-chip={variant === "chip" || undefined}
        title={variant === "chip" ? t("friendRace.chip", label) : undefined}
        onClick={() => void open()}
        disabled={loading}
        className={`${variant === "chip" ? CHIP : LINK} ${className}`}
      >
        {loading ? <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <PlayCircle className="size-4 shrink-0" aria-hidden="true" />}
        {variant === "chip" ? (
          <>
            <span data-chip-long className="min-w-0 truncate">{t("friendRace.chip", label)}</span>
            {/* A wide menu card's strip also holds Play: there the short form (index.css). */}
            <span data-chip-short className="hidden min-w-0 truncate">{t("friendRace.chipShort", label)}</span>
          </>
        ) : (
          <span className="min-w-0 truncate">{t("friendRace.short", label)}</span>
        )}
      </button>
      <Presence>{race && (
        <Suspense fallback={null}>
          <FriendRaceDialog puzzle={puzzle} solves={race.solves} letters={race.letters} shareRef={shareRef} onClose={() => setRace(null)} />
        </Suspense>
      )}</Presence>
    </>
  );
}
