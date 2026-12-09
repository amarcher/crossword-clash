import { fetchOwnSolveTrace, fetchRaceCandidates, fetchSolveTrace, loadTrace, squaresOnly } from "./race";
import { fetchFriendRace, RACE_FRIEND_COLORS, RACE_SELF_COLOR, raceSolves, type RaceSolve } from "./friendRace";
import { fetchProfileByUsername } from "./friends";

/**
 * The race as the viewer has it: their friends' recordings of the puzzle and
 * their own (the account's kept one, or this device's when the solve was
 * never filed, timed by `seconds`). Null when no friend has a recording.
 * `locked` is a Daily Plus seen without Plus: squares only, whatever came back.
 */
export async function loadViewerRace(userId: string, puzzleKey: string, seconds: number | undefined, youName: string, locked = false): Promise<{ solves: RaceSolve[]; letters: boolean; own: boolean } | null> {
  const kept = loadTrace(puzzleKey);
  const [found, mine] = await Promise.all([fetchFriendRace(puzzleKey), fetchOwnSolveTrace(userId, puzzleKey).catch(() => null)]);
  if (found.friends.length === 0) return null;
  const own = mine && mine.events.length > 0 ? mine : typeof seconds === "number" && kept && !kept.partial && kept.events.length > 0 ? { seconds, events: kept.events } : null;
  const solves = raceSolves(found, own ? { id: userId, name: youName, ...own } : null);
  if (locked) return { solves: solves.map((s) => ({ ...s, events: squaresOnly(s.events) })), letters: false, own: !!own };
  return { solves, letters: found.withLetters, own: !!own };
}

/**
 * A shared race's own solvers, by the usernames on its link (Andrew,
 * 2026-12-09: a race shared from a board holds people who are not the
 * viewer's friends, so loadViewerRace never covered it and the link opened
 * on the colours-only clip, even for its sender). Each named solver's kept
 * recording, the viewer's own included, in the link's order with the viewer
 * first; letters only as the server gives them (once the viewer has solved
 * it). Null unless every name has a recording the viewer may see: a missing
 * one would make it a different race from the one that was shared.
 */
export async function loadNamedRace(userId: string, puzzleKey: string, names: readonly string[], seconds: number | undefined, youName: string, locked = false): Promise<{ solves: RaceSolve[]; letters: boolean; own: boolean } | null> {
  if (names.length === 0) return null;
  const you = youName.toLowerCase();
  const candidates = await fetchRaceCandidates(puzzleKey).catch(() => []);
  const ids = await Promise.all(
    names.map(async (name) => {
      if (name.toLowerCase() === you) return userId;
      const known = candidates.find((c) => c.username.toLowerCase() === name.toLowerCase());
      return known?.userId ?? (await fetchProfileByUsername(name).catch(() => null))?.userId ?? null;
    }),
  );
  if (ids.some((id) => !id)) return null;
  const kept = loadTrace(puzzleKey);
  const traces = await Promise.all(
    (ids as string[]).map(async (id) => {
      if (id !== userId) return fetchSolveTrace(id, puzzleKey).catch(() => null);
      const mine = await fetchOwnSolveTrace(userId, puzzleKey).catch(() => null);
      if (mine && mine.events.length > 0) return { ...mine, withLetters: true };
      return typeof seconds === "number" && kept && !kept.partial && kept.events.length > 0 ? { seconds, events: kept.events, withLetters: true } : null;
    }),
  );
  if (traces.some((t) => !t || t.events.length === 0)) return null;
  let friend = 0;
  const solves = names.map((name, i): RaceSolve => {
    const trace = traces[i] as { seconds: number; events: RaceSolve["events"] };
    const own = ids[i] === userId;
    return { id: ids[i] as string, name: own ? youName : name, color: own ? RACE_SELF_COLOR : RACE_FRIEND_COLORS[friend++ % RACE_FRIEND_COLORS.length], seconds: trace.seconds, events: locked ? squaresOnly(trace.events) : trace.events };
  });
  const own = ids.includes(userId);
  // The viewer's own solve leads, as in every race of theirs.
  solves.sort((a, b) => Number(b.id === userId) - Number(a.id === userId));
  return { solves, letters: !locked && traces.every((t) => t?.withLetters), own };
}
