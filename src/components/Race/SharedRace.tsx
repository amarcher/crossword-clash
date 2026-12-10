import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { useFriends } from "../../contexts/FriendsContext";
import { useBestTimes, useSolveHistory } from "../../hooks/useSolveHistory";
import { useRaceName } from "../../hooks/useRaceName";
import type { RaceSolve } from "../../lib/friendRace";
import { loadNamedRace, loadViewerRace } from "../../lib/viewerRace";
import { decodeRaceReplay, decodeRaceSteps } from "../../lib/replayCode";
import { fetchReplayShare } from "../../lib/replayShare";
import { track } from "../../lib/analytics";
import type { Puzzle, PuzzleRef } from "../../types/puzzle";
import { Presence } from "../ui";

// Loaded when a link asks for it: the page under the race does not carry it.
const FriendRaceDialog = lazy(() => import("./FriendRaceDialog").then((m) => ({ default: m.FriendRaceDialog })));

interface SharedRaceProps {
  puzzle: Puzzle;
  puzzleKey: string;
  /** The link's replay share ID (dailyChallenge.parseRaceLink). */
  shareId: string;
  /** The link's names for the clip's solvers, in its order; "Solver 1…" without them. */
  names?: readonly string[];
  /** The link's finish time for each of the clip's solvers, in its order (parseRaceLink). */
  times?: readonly number[];
  /** Where each of them stood when the sharer finished (parseRaceLink's `pace`). */
  pace?: { at: number; progress: readonly number[] };
  /** The share ID of the race's steps code (parseRaceLink's `steps`): when each solver's squares settled. */
  steps?: string;
  /** Where the site links to this puzzle, for sharing the race on. */
  shareRef?: PuzzleRef | null;
  /** Start the puzzle: the clip's "Let me solve it", for a viewer who has not solved it. */
  onSolve?: () => void;
  /**
   * A Daily Plus seen without Plus (BonusLinkScreen): `puzzle` is the card's
   * shape, every solve is squares only, and "Let me solve it" (the paywall)
   * is offered on the viewer's friends' race too.
   */
  locked?: boolean;
  onClose: () => void;
}

interface Shown {
  solves: RaceSolve[];
  letters: boolean;
  /** The link's clip, not the viewer's own race. */
  clip: boolean;
  /** The clip's lanes hold their solvers' real finish times. */
  timed?: boolean;
}

const hex = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;

/**
 * A shared race link, opened (Andrew, 2026-11-17: the link went to the
 * puzzle, not the race). Someone whose friends have solved the puzzle gets
 * the race itself (FriendRaceDialog), as the menu's link would open it: for
 * the sender and their friends that is the race that was shared. A race with
 * solvers who are not the viewer's friends (shared from a board) is loaded by
 * the link's names (loadNamedRace), for any account. Anyone else
 * gets the clip the link carries in the same dialog: colours and the link's
 * names, no letters, lanes counting squares won.
 * Renders nothing when the ID is not a race's (a solve's replay, or gone).
 */
export function SharedRace({ puzzle, puzzleKey, shareId, names, times, pace, steps: stepsId, shareRef, onSolve, locked, onClose }: SharedRaceProps) {
  const { t } = useTranslation();
  const ownName = useRaceName();
  const { user, loading } = useAuth();
  const best = useBestTimes()[puzzleKey];
  // "Not solved" is only known once a signed-in viewer's history has loaded.
  const history = useSolveHistory();
  const unsolved = typeof best !== "number" && !(history.signedIn && history.loading);
  const [shown, setShown] = useState<Shown | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (loading) return;
    let alive = true;
    void (async () => {
      const code = await fetchReplayShare(shareId);
      const clip = code ? decodeRaceReplay(code) : null;
      if (!alive) return;
      if (!clip || clip.width !== puzzle.width || clip.height !== puzzle.height) {
        onClose();
        return;
      }
      const mine = userId ? await loadViewerRace(userId, puzzleKey, best, ownName, locked).catch(() => null) : null;
      if (!alive) return;
      // The viewer's own race stands in only when it has everyone the link names: a
      // sender whose friends the viewer does not all know is shown their race, as sent.
      const named = names?.length === clip.colors.length;
      const have = new Set(mine?.solves.map((s) => s.name.toLowerCase()));
      const covers = !named || (names as readonly string[]).every((n) => have.has(n.toLowerCase()));
      // A race shared from a board holds people the viewer may not be friends with: their recordings, by the link's names.
      const theirs = !(mine && covers) && named && userId ? await loadNamedRace(userId, puzzleKey, names as readonly string[], best, ownName, locked).catch(() => null) : null;
      if (!alive) return;
      const race = mine && covers ? mine : theirs;
      if (race) {
        setShown({ solves: race.solves, letters: race.letters, clip: false });
      } else {
        // The clip as lanes: each solver's squares are the ones they were first to, on the clip's one clock.
        // With the link's finish times each lane ends at its solver's own, and the clock runs to the slowest:
        // the clip alone stops when the last square was first reached, which is nobody's finish.
        const timed = times?.length === clip.colors.length;
        const seconds = Math.max(1, clip.seconds, Math.ceil(Math.max(...clip.claims.map((c) => c.ms)) / 1000));
        // Each solver's own steps, when the link names them: the lanes then move as the race did.
        const stepsCode = timed && stepsId ? await fetchReplayShare(stepsId).catch(() => null) : null;
        if (!alive) return;
        const decoded = stepsCode ? decodeRaceSteps(stepsCode) : null;
        const steps = decoded?.length === clip.colors.length ? decoded : null;
        const solves = clip.colors.map((c, i): RaceSolve => ({
          id: `solver-${i}`,
          name: named ? (names as readonly string[])[i] : t("friendRace.sharedSolver", { n: i + 1 }),
          color: hex(c),
          seconds: timed ? (times as readonly number[])[i] : seconds,
          ...(timed && pace?.progress.length === clip.colors.length ? { pace: { at: pace.at, share: pace.progress[i] / 100 } } : {}),
          ...(steps && steps[i].length > 0 ? { steps: steps[i] } : {}),
          events: clip.claims.filter((claim) => claim.player === i).map((claim) => [claim.ms, claim.cell, 1]),
        }));
        setShown({ solves, letters: false, clip: true, timed });
      }
      track("shared_race_opened", { view: race ? "race" : "clip", racers: race ? race.solves.length : clip.colors.length });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opened once per link and viewer; `best`, the names, `t` and `onClose` are read when it opens
  }, [loading, userId, shareId, puzzleKey, puzzle.width, puzzle.height]);

  // The link's solvers the viewer could befriend: named by username in the link, and not
  // the viewer, a friend, or someone already asked. Only for an account that can ask.
  const friends = useFriends();
  const known = new Set([ownName, ...friends.friendships.friends.map((f) => f.username), ...friends.friendships.outgoing.map((f) => f.username)].map((n) => n.toLowerCase()));
  const friendable =
    shown?.clip && friends.active && friends.ready
      ? new Set(shown.solves.filter((s) => /^[A-Za-z0-9_]{3,20}$/.test(s.name) && !known.has(s.name.toLowerCase())).map((s) => s.id))
      : undefined;
  const addFriend = async (solve: RaceSolve) => {
    try {
      const outcome = await friends.request(solve.name);
      track("friend_request_sent", { method: "shared_race", outcome });
      return true;
    } catch {
      return false;
    }
  };

  return (
    <Presence>{shown && (
    <Suspense fallback={null}>
      <FriendRaceDialog puzzle={puzzle} solves={shown.solves} letters={shown.letters} clip={shown.clip} clipTimed={shown.timed} shareRef={shareRef} friendable={friendable?.size ? friendable : undefined} onAddFriend={addFriend} cta={(shown.clip || locked) && onSolve && unsolved ? { label: t("challenge.solveYourself"), onClick: onSolve } : undefined} onClose={onClose} />
    </Suspense>
    )}</Presence>
  );
}
