import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, CircleHelp, EyeOff, FastForward, Pause, Play, RotateCcw, Share2, UserPlus, X } from "lucide-react";
import { Button } from "../ui";
import { CrosswordGrid } from "../CrosswordGrid";
import { StudioPopover } from "../Studio/StudioPopover";
import { blendOnWhite } from "../CrosswordGrid/Cell";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { formatDuration } from "../../lib/soloStats";
import { formatShareDay } from "../../lib/shareBlock";
import { replaySpeed, whiteCellCount } from "../../lib/race";
import { clipProgress, firstToSquare, progressAt, raceLane, raceShareCode, raceStepsCode, raceShareOrder, raceShareMoment, RACE_SHOWN_AT_FIRST, runningOrder, squaresFirst, type RaceSolve } from "../../lib/friendRace";
import { cellsAt, dotsAt } from "../../lib/replayCells";
import { ghostMarkStyle, joinGhostColors } from "../../lib/ghostMarks";
import { buildPuzzleLink } from "../../lib/dailyChallenge";
import { createReplayShare } from "../../lib/replayShare";
import { SHARE_URL } from "../../lib/resultCard";
import { shareText } from "../../lib/shareSheet";
import { runtimeDeps } from "../CompletionModal/ShareResultButton";
import { track } from "../../lib/analytics";
import type { Puzzle, PuzzleRef } from "../../types/puzzle";

interface FriendRaceDialogProps {
  puzzle: Puzzle;
  /** The viewer's own solve first when there is one, then friends, fastest first. */
  solves: RaceSolve[];
  /** The viewer has solved the puzzle: squares show their letters. Otherwise colour only, so nothing is given away. */
  letters: boolean;
  /** Where the site links to this puzzle, when the puzzle does not carry it (today's daily): what Share sends. */
  shareRef?: PuzzleRef | null;
  /**
   * The solves are a shared link's clip (SharedRace): each holds only the
   * squares it was first to, so a lane counts squares won and has no finish.
   */
  clip?: boolean;
  /**
   * The clip's solvers carry their real finish times (the link's `fin`): the
   * clock runs to the slowest and a lane is whole, with its time, from its
   * solver's finish. Before that it fills at the link's pace (clipProgress).
   */
  clipTimed?: boolean;
  /**
   * What a visitor who has not solved the puzzle does next (ChallengeScreen:
   * "Solve it yourself"). The dialog's one primary action; sharing steps back
   * to an icon beside it.
   */
  cta?: { label: string; onClick: () => void };
  /** Pass the link on, for a viewer with a `cta`: the quiet icon. Answers how it went, for the toast. */
  onForward?: () => Promise<"shared" | "copied" | "failed" | "dismissed">;
  /**
   * Solvers (by `id`) the viewer could ask to be friends, and the asking
   * (SharedRace: a shared race's solvers the viewer does not know yet). Each
   * gets "Add friend" on their lane; it resolves false when the request failed.
   */
  friendable?: ReadonlySet<string>;
  onAddFriend?: (solve: RaceSolve) => Promise<boolean>;
  onClose: () => void;
}

/** A lane's name as the control that shows or hides its solver: small and raised, with a full-height touch target. */
const NAME_CHIP =
  "relative inline-flex h-6 min-w-0 items-center gap-1 rounded-full border px-2 text-xs font-semibold before:absolute before:-inset-x-1 before:-inset-y-2.5 focus-visible:outline-2 focus-visible:outline-brand-500";

/** Squares in a lane's track. */
const TRACK = 24;
const NO_HIGHLIGHT = new Set<string>();
const SLOT_LABEL = { mini: "menu.dailyMiniEyebrow", midi: "menu.dailyMidiEyebrow", large: "menu.dailyLargeEyebrow" } as const;

/**
 * The race (friendRace.ts): everyone's recorded solve of one puzzle on one
 * clock, and the one dialog every Watch opens (Andrew, 2026-11-17: two
 * different race views were one too many): a race, one solve on its own, a
 * recording without letters, and the clip a shared link carries. Lanes show how much of the
 * grid each had settled; a lane keeps its row for the whole race and only its
 * place number changes, since rows trading places was jarring. The grid
 * takes the colour of whoever settled each square first, with the count of
 * squares each was first to. With three or more, a lane's name is the chip
 * that hides its solver (Andrew, 2026-11-18: no separate row of names), the
 * hidden ones wait under the lanes, and both readings are worked out again
 * for whoever is left.
 *
 * Solvers with their letters can also be watched as every solve at once: the
 * first's letters (the viewer's own, when it is in the race) filling in as
 * typed, every other solver's squares as the corner mark a live race draws in
 * their colour (what the head-to-head replay used to be). Two solvers or more
 * (Andrew, 2026-12-03: the board's picker brings up to three, and the switch
 * had gone with a third).
 *
 * The dialog says which puzzle and little else (Andrew, 2026-11-17): how to
 * read the lanes and the grid is behind the "?" beside Close, so it costs no
 * height, and the lanes sit right above the grid.
 *
 * Share (a puzzle with a link of its own, up to eight solvers showing) sends
 * that link carrying a clip of the grid filling in by who got there first,
 * and the solvers' names, so it reads the same to each of them. No letters.
 */
export function FriendRaceDialog({ puzzle, solves, letters, shareRef: givenRef, clip, clipTimed, cta, onForward, friendable, onAddFriend, onClose }: FriendRaceDialogProps) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const handleEscape = useCallback(() => onClose(), [onClose]);
  useFocusTrap(panelRef, handleEscape);

  // A big circle opens on its first eight (the viewer and the fastest friends); the rest are a tap away.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(solves.slice(RACE_SHOWN_AT_FIRST).map((s) => s.id)));
  const shown = useMemo(() => solves.filter((s) => !hidden.has(s.id)), [solves, hidden]);
  const lanes = useMemo(() => shown.map(raceLane), [shown]);
  const first = useMemo(() => firstToSquare(lanes), [lanes]);
  const total = useMemo(() => whiteCellCount(puzzle), [puzzle]);

  // One clock for every solver, whoever is shown: hiding someone never changes the pace.
  const longest = Math.max(1, ...solves.map((s) => s.seconds));
  const speed = replaySpeed(longest);
  // One solve watched on its own is no race: no places, no squares won, nobody to be first against.
  const alone = solves.length === 1;
  const endMs = longest * 1000;
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(true);
  const started = useRef<{ wall: number; from: number } | null>(null);

  useEffect(() => {
    if (!playing) {
      started.current = null;
      return;
    }
    let frame = 0;
    const tick = (now: number) => {
      if (!started.current) started.current = { wall: now, from: ms >= endMs ? 0 : ms };
      const next = Math.min(endMs, started.current.from + (now - started.current.wall) * speed);
      setMs(next);
      if (next >= endMs) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ms` is the starting point when play begins, not a trigger
  }, [playing, endMs, speed]);

  const scrub = (to: number) => {
    setPlaying(false);
    setMs(to);
  };
  const toggle = (id: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      // The last solver showing stays: an empty race is nothing to look at.
      else if (solves.length - next.size > 1) next.add(id);
      return next;
    });

  // The clip is of whoever is showing now; filed once per selection.
  const shareRef = givenRef ?? puzzle.ref;
  const shareCode = useMemo(() => (shareRef ? raceShareCode(puzzle, lanes) : null), [shareRef, puzzle, lanes]);
  const filed = useRef<{ code: string; id: string } | null>(null);
  // When each solver's squares settled, filed beside the clip so its lanes move as the race did.
  const stepsCode = useMemo(() => (shareRef ? raceStepsCode(lanes) : null), [shareRef, lanes]);
  const filedSteps = useRef<{ code: string; id: string } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const share = async () => {
    if (!shareRef || sharing) return;
    if (!shareCode) {
      // A clip holds eight solvers: say so instead of a button that does nothing.
      setToast(t("friendRace.shareTooMany", { max: RACE_SHOWN_AT_FIRST }));
      setTimeout(() => setToast(null), 3000);
      return;
    }
    setSharing(true);
    try {
      const id = filed.current?.code === shareCode ? filed.current.id : await createReplayShare(shareCode);
      if (id) filed.current = { code: shareCode, id };
      const steps = !id || !stepsCode ? null : filedSteps.current?.code === stepsCode ? filedSteps.current.id : await createReplayShare(stepsCode);
      if (steps && stepsCode) filedSteps.current = { code: stepsCode, id: steps };
      // Named only when everyone is: a viewer without a username is "You", which means nothing to the others.
      const you = t("ghostRace.you");
      const who = raceShareOrder(lanes).map((i) => lanes[i].solve.name);
      const url = buildPuzzleLink(SHARE_URL, shareRef, { replay: id ?? undefined, race: lanes.length, who: who.includes(you) ? undefined : who, moment: raceShareMoment(lanes, total), steps: steps ?? undefined });
      // The link alone: its preview (the clip, the headline) says what it is, and a message that is only a link is the one iMessage plays.
      const result = await shareText({ text: url, body: "", url, title: t("friendRace.title") }, await runtimeDeps());
      if (result.outcome === "dismissed") return;
      track("friend_race_shared", { method: result.method, racers: lanes.length, clip: !!id });
      setToast(t(result.outcome === "failed" ? "completion.shareFailed" : result.outcome === "copied" ? "friendRace.shareCopied" : "friendRace.shareSent"));
      setTimeout(() => setToast(null), 2200);
    } catch {
      // Sharing must never break the race.
    } finally {
      setSharing(false);
    }
  };

  // "Add friend" on a lane: asked, then "Requested" (or back to the button when it failed).
  const [asked, setAsked] = useState<Record<string, "busy" | "sent">>({});
  const addFriend = async (solve: RaceSolve) => {
    if (!onAddFriend || asked[solve.id]) return;
    setAsked((prev) => ({ ...prev, [solve.id]: "busy" }));
    const ok = await onAddFriend(solve).catch(() => false);
    setAsked((prev) => {
      const next = { ...prev };
      if (ok) next[solve.id] = "sent";
      else delete next[solve.id];
      return next;
    });
    if (!ok) {
      setToast(t("friends.errorGeneric"));
      setTimeout(() => setToast(null), 2200);
    }
  };
  // With three or more, a lane's name shows or hides its solver.
  const pick = solves.length > 2;
  const benched = solves.filter((s) => hidden.has(s.id));

  const order = runningOrder(lanes, ms, total);
  // Every solve on one board, for a race whose recordings carry their letters: the first's letters, the others' corner marks.
  const [both, setBoth] = useState(false);
  const canShowBoth = letters && lanes.length >= 2;
  const showBoth = both && canShowBoth;
  const [a, ...rest] = lanes.map((l) => l.solve);
  // One solve with its letters plays as it was typed: wrong letters, erases and all.
  const typed = alone && letters;
  const forward = async () => {
    if (!onForward) return;
    const outcome = await onForward().catch(() => "failed" as const);
    if (outcome === "dismissed") return;
    setToast(t(outcome === "failed" ? "completion.shareFailed" : outcome === "copied" ? "friendRace.shareCopied" : "friendRace.shareSent"));
    setTimeout(() => setToast(null), 2200);
  };
  // Which puzzle: "Daily Mini · Nov 17 · Bread Basket" for a daily, the title alone otherwise.
  const about = [...(shareRef && "bonusDay" in shareRef ? [t("bonus.eyebrow"), formatShareDay(shareRef.bonusDay, i18n.language)] : shareRef && "day" in shareRef ? [t(SLOT_LABEL[shareRef.slot]), formatShareDay(shareRef.day, i18n.language)] : []), puzzle.title].filter(Boolean).join(" · ");
  const counts = squaresFirst(first, lanes.length, ms);

  return (
    <div className="fixed inset-0 z-dialog flex items-end justify-center overscroll-contain sm:items-center" style={{ padding: "max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left))" }}>
      <div className="ov-scrim absolute inset-0" onClick={onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="ov-dialog relative flex max-h-full w-full max-w-md flex-col sm:max-w-3xl overflow-hidden rounded-3xl border border-line bg-surface text-ink shadow-overlay">
        <div className="min-h-0 flex-1 overflow-y-auto p-5 pb-4">
          <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-muted" data-testid="race-puzzle">{about}</p>
              <h2 id={titleId} className="font-display text-lg font-bold leading-snug tracking-tight">{solves.length === 2 ? t("ghostRace.raceTitle", { a: solves[0].name, b: solves[1].name }) : solves.length === 1 ? t("ghostRace.replayTitle", { name: solves[0].name }) : t("friendRace.title")}</h2>
              <p className="text-sm text-muted">{alone ? t(letters ? "friendRace.subtitleOne" : "friendRace.subtitleHidden") : t(solves.length === 2 ? "friendRace.subtitleTwo" : "friendRace.subtitle")}</p>
            </div>
            <StudioPopover label={t("friendRace.legendLabel")} icon={<CircleHelp className="size-5" aria-hidden="true" />} className="-mt-2 ml-auto shrink-0" large narrow>
              {/* A key, not a paragraph: each mark as it is drawn, and a few words. */}
              <ul className="grid gap-2 text-sm font-medium text-ink">
                <li className="flex items-center gap-2.5">
                  <span className="flex h-3 w-6 shrink-0 gap-px" aria-hidden="true">
                    {[0, 1, 2, 3].map((n) => (
                      <span key={n} className="h-full flex-1 rounded-[2px] bg-surface-sunken" style={n < 3 ? { backgroundColor: blendOnWhite(a.color, 0.6) } : undefined} />
                    ))}
                  </span>
                  {t(clip ? "friendRace.legendLanesClip" : "friendRace.legendLanes")}
                </li>
                {/* The grid's marks, for the reading that is showing. */}
                {(showBoth ? [a] : lanes.map((l) => l.solve)).map((solve) => (
                  <li key={solve.id} className="flex items-center gap-2.5">
                    <span className="mx-0.5 grid size-5 shrink-0 place-items-center rounded-[3px] text-[11px] font-bold leading-none text-ink ring-1 ring-inset ring-ink/25" style={{ backgroundColor: blendOnWhite(solve.color, showBoth ? 0.18 : letters ? 0.4 : 0.6) }} aria-hidden="true">
                      {letters && "A"}
                    </span>
                    {t(showBoth || typed ? "friendRace.legendLetters" : alone ? "friendRace.bothBody" : "friendRace.legendFirst", { name: solve.name, b: solve.name })}
                  </li>
                ))}
                {showBoth &&
                  rest.map((other, slot) => (
                    <li key={other.id} className="flex items-center gap-2.5">
                      {/* The mark where this solver's sits on the board. */}
                      <span className="relative mx-0.5 size-5 shrink-0 overflow-hidden rounded-[3px] bg-surface ring-1 ring-inset ring-ink/25" style={{ containerType: "inline-size" }} aria-hidden="true">
                        <span className="absolute opacity-85" style={{ ...ghostMarkStyle(slot), backgroundColor: other.color }} />
                      </span>
                      {t("friendRace.bothBody", { b: other.name })}
                    </li>
                  ))}
                {!letters && (
                  <li className="flex items-center gap-2.5">
                    <EyeOff className="mx-1 size-4 shrink-0 text-muted" aria-hidden="true" />
                    {t("friendRace.legendHidden")}
                  </li>
                )}
                <li className="flex items-center gap-2.5">
                  <FastForward className="mx-1 size-4 shrink-0 text-muted" aria-hidden="true" />
                  {t(alone ? "friendRace.legendSpeedOne" : "friendRace.legendSpeed", { speed })}
                </li>
              </ul>
            </StudioPopover>
            <button type="button" onClick={onClose} aria-label={t("ghostRace.close")} className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-surface-sunken active:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-brand-500">
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          {canShowBoth && (
            <div role="group" aria-label={t("friendRace.viewLabel")} className="mt-3 flex gap-1.5">
              {([false, true] as const).map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  aria-pressed={both === v}
                  onClick={() => setBoth(v)}
                  className={`min-h-11 rounded-full border px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand-500 ${both === v ? "border-line-strong bg-surface text-ink" : "border-line bg-surface-sunken text-muted"}`}
                >
                  {t(v ? (rest.length > 1 ? "friendRace.viewAll" : "friendRace.viewBoth") : "friendRace.firstTitle")}
                </button>
              ))}
            </div>
          )}

          {/* Side by side where there is room; on a phone the lanes sit right above the grid. */}
          <div className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <section className="min-w-0" aria-label={t("friendRace.lanesTitle")}>
              <ol className="grid gap-2">
                {lanes.map(({ solve }, i) => {
                  // A clip's lanes run on squares won: it holds nobody's whole solve.
                  const done = (!clip || !!clipTimed) && ms >= solve.seconds * 1000;
                  const finished = (k: number) => !!clipTimed && ms >= lanes[k].solve.seconds * 1000;
                  // A timed clip ranks whoever has finished by their time, then the rest by how far along they are; an untimed one by squares won.
                  const rank = (k: number) => (clipTimed ? clipProgress(lanes[k].solve, ms) : counts[k]);
                  const ahead = (k: number) =>
                    finished(k) !== finished(i) ? finished(k) : finished(i) ? lanes[k].solve.seconds < solve.seconds || (lanes[k].solve.seconds === solve.seconds && k < i) : rank(k) > rank(i) || (rank(k) === rank(i) && k < i);
                  const place = clip ? lanes.filter((_, k) => k !== i && ahead(k)).length : order.indexOf(i);
                  const p = clip ? (clipTimed ? clipProgress(solve, ms) : total > 0 ? counts[i] / total : 0) : progressAt(lanes[i], ms, total);
                  const lit = Math.round(p * TRACK);
                  return (
                    <li key={solve.id} data-testid="race-lane">
                      {/* A fixed height: the finish check is taller than the row's text and grew the dialog as each solver finished. */}
                      <div className="flex h-6 items-center gap-2 text-xs leading-4">
                        {!alone && <span className="w-3 shrink-0 tabular-nums text-muted">{place + 1}</span>}
                        {pick ? (
                          <button type="button" aria-pressed="true" onClick={() => toggle(solve.id)} title={t("friendRace.hide", { name: solve.name })} className={`${NAME_CHIP} border-line bg-surface text-ink shadow-raised active:shadow-none`}>
                            <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: solve.color }} aria-hidden="true" />
                            <span className="truncate">{solve.name}</span>
                          </button>
                        ) : (
                          <span className="min-w-0 truncate font-semibold">{solve.name}</span>
                        )}
                        {friendable?.has(solve.id) &&
                          (asked[solve.id] === "sent" ? (
                            <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-brand-50 px-2 font-semibold text-brand-700">
                              <Check className="size-3" aria-hidden="true" />
                              {t("friends.requested")}
                            </span>
                          ) : (
                            <button type="button" onClick={() => void addFriend(solve)} disabled={asked[solve.id] === "busy"} aria-label={t("friendRace.addFriend", { name: solve.name })} data-testid="race-add-friend" className={`${NAME_CHIP} shrink-0 border-brand-200 bg-surface text-brand-700 shadow-raised active:shadow-none disabled:opacity-60`}>
                              <UserPlus className="size-3" aria-hidden="true" />
                              {t("friends.addFriend")}
                            </button>
                          ))}
                        <span className="flex-1" />
                        {/* Squares this solver was first to, so far: the grid's count, on the solver's own row. */}
                        {!alone && (
                          <span data-testid="race-standing" title={t("friendRace.standingsLabel")} className="inline-flex items-center gap-1 tabular-nums text-muted">
                            <span className="size-2.5 shrink-0 rounded-[2px] ring-1 ring-inset ring-ink/20" style={{ backgroundColor: blendOnWhite(solve.color, 0.4) }} aria-hidden="true" />
                            <span className="sr-only">{t("friendRace.standingsLabel")}: </span>
                            {counts[i]}
                          </span>
                        )}
                        {(!clip || clipTimed) && (
                          <span className={`inline-flex min-w-9 items-center justify-end gap-0.5 tabular-nums ${done ? "font-bold text-ink" : "text-muted"}`}>
                            {done && <Check className="size-3.5" aria-hidden="true" />}
                            {done ? formatDuration(solve.seconds) : `${Math.floor(p * 100)}%`}
                          </span>
                        )}
                      </div>
                      <div className="relative mt-1 flex h-4 gap-px" role="img" aria-label={t("ghostRace.progressLabel", { name: solve.name })}>
                        {Array.from({ length: TRACK }, (_, n) => (
                          <span key={n} className="h-full flex-1 rounded-[2px] bg-surface-sunken" style={n < lit ? { backgroundColor: blendOnWhite(solve.color, 0.6) } : undefined} />
                        ))}
                        <span
                          className="absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-[5px] text-[11px] font-bold leading-none text-white shadow-card"
                          style={{ backgroundColor: solve.color, left: `calc(${p} * (100% - 1.25rem))` }}
                          aria-hidden="true"
                        >
                          {[...solve.name][0]?.toUpperCase()}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {/* Solvers left out of the race: a tap on a name brings them back. */}
              {benched.length > 0 && (
                <div role="group" aria-label={t("friendRace.showing")} className="mt-3 flex flex-wrap gap-x-1.5 gap-y-2.5">
                  {benched.map((s) => (
                    <button key={s.id} type="button" aria-pressed="false" onClick={() => toggle(s.id)} className={`${NAME_CHIP} max-w-full border-line bg-surface-sunken text-muted line-through`}>
                      <span className="size-2 shrink-0 rounded-[2px]" style={{ boxShadow: "inset 0 0 0 1.5px currentColor" }} aria-hidden="true" />
                      <span className="truncate">{s.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="min-w-0" aria-label={t(showBoth ? "friendRace.viewBoth" : "friendRace.firstTitle")}>
              {/* One size for both readings (Andrew, 2026-12-03: "All solves" drew a smaller board than
                  "Who got there first", and the dialog resized on every switch): the dialog's width,
                  capped by the screen's height, never under 14rem; the longer side of the puzzle takes it. */}
              <div style={{ containerType: "inline-size", "--race-grid": "min(100cqw, max(14rem, calc(100svh - 20rem)))" } as React.CSSProperties}>
              {showBoth || typed ? (
                <div className="mx-auto w-fit" style={{ "--native-grid-size": "var(--race-grid)" } as React.CSSProperties}>
                  <CrosswordGrid puzzle={puzzle} playerCells={cellsAt(a, ms, puzzle.width)} selectedCell={null} highlightedCells={NO_HIGHLIGHT} onCellClick={() => undefined} interactive={false} playerColorMap={{ replay: a.color }} ghostTints={showBoth ? othersAt(rest, ms, puzzle.width) : undefined} />
                </div>
              ) : (
              <div
                role="img"
                aria-label={t("friendRace.gridLabel")}
                data-testid="race-grid"
                className="mx-auto grid gap-px overflow-hidden rounded-lg border-2 border-ink bg-ink"
                style={{
                  gridTemplateColumns: `repeat(${puzzle.width}, minmax(0, 1fr))`,
                  width: puzzle.width >= puzzle.height ? "var(--race-grid)" : `calc(var(--race-grid) * ${puzzle.width} / ${puzzle.height})`,
                }}
              >
                {puzzle.cells.flat().map((cell) => {
                  const index = cell.row * puzzle.width + cell.col;
                  if (cell.solution === null) return <span key={index} className="aspect-square bg-ink" />;
                  const held = first.get(index);
                  const owner = held && held.ms <= ms ? lanes[held.lane].solve : null;
                  return (
                    <span
                      key={index}
                      data-owner={owner?.id}
                      className="grid aspect-square place-items-center bg-surface font-bold leading-none text-ink"
                      style={{ containerType: "inline-size", backgroundColor: owner ? blendOnWhite(owner.color, letters ? 0.4 : 0.6) : undefined }}
                    >
                      {letters && owner && <span style={{ fontSize: "62cqi" }}>{cell.solution}</span>}
                    </span>
                  );
                })}
              </div>
              )}
              </div>
            </section>
          </div>
        </div>

        <div className={`flex items-center gap-3 border-t border-line px-5 py-3 ${cta ? "max-sm:flex-wrap" : ""}`}>
          {/* Icon only: the clock bar and Share need the width on a phone. */}
          <Button
            variant="secondary"
            size="sm"
            className="size-11 shrink-0 px-0!"
            aria-label={playing ? t("ghostRace.replayPause") : ms >= endMs ? t("ghostRace.replayAgain") : t("ghostRace.replayPlay")}
            onClick={() => (ms >= endMs ? (setMs(0), setPlaying(true)) : setPlaying((p) => !p))}
          >
            {playing ? <Pause className="size-4" aria-hidden="true" /> : ms >= endMs ? <RotateCcw className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
          </Button>
          <input
            type="range"
            min={0}
            max={endMs}
            step={250}
            value={ms}
            onChange={(e) => scrub(Number(e.target.value))}
            aria-label={t("friendRace.scrub")}
            className="h-11 min-w-0 flex-1 accent-brand-500"
          />
          <span className="text-xs tabular-nums text-muted">{formatDuration(Math.floor(ms / 1000))}</span>
          {/* On a phone the action takes its own row, so the scrubber keeps its width. */}
          {cta && (
            <div className="flex items-center gap-2 max-sm:basis-full">
              {onForward && (
                <Button variant="ghost" size="sm" className="size-11 shrink-0 px-0!" onClick={() => void forward()} aria-label={t("friendRace.share")} title={t("friendRace.share")} data-testid="race-forward">
                  <Share2 className="size-4" aria-hidden="true" />
                </Button>
              )}
              <Button variant="primary" size="sm" className="max-sm:h-11 max-sm:flex-1" onClick={cta.onClick} data-testid="race-cta">
                {cta.label}
              </Button>
            </div>
          )}
          {!cta && shareRef && !clip && !alone && (
            <Button variant="primary" size="sm" onClick={() => void share()} disabled={sharing} data-testid="race-share">
              <Share2 className="size-4" aria-hidden="true" />
              {t("friendRace.share")}
            </Button>
          )}
        </div>
        {toast && (
          <p role="status" className="border-t border-line px-5 py-2 text-center text-xs font-semibold text-ink-soft">
            {toast}
          </p>
        )}
      </div>
    </div>
  );
}

/** Every other solver's filled squares as marks, each solver in a place of their own on every square (ghostMarks). */
function othersAt(others: readonly RaceSolve[], ms: number, width: number): Map<string, string> {
  const marks = new Map<string, (string | null)[]>();
  others.forEach((other, slot) => {
    for (const [key, color] of dotsAt(other, ms, width)) {
      const at = marks.get(key) ?? others.map(() => null);
      at[slot] = color;
      marks.set(key, at);
    }
  });
  return new Map([...marks].map(([key, colors]) => [key, joinGhostColors(colors)]));
}
