import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, Loader2 } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { formatDuration } from "../lib/soloStats";
import { MAX_GHOSTS, type RaceCandidate } from "../lib/race";
import { Button } from "./ui";

/** Seconds counted down before a fresh puzzle starts on its own. */
export const START_COUNTDOWN_SECONDS = 3;
/** How long the gate waits to learn whether anyone's solve can be raced before counting down without them. */
export const RACE_OFFER_WAIT_MS = 1200;

/** The solves of this puzzle that can run beside the player's own (race.ts). */
export interface StartGateRace {
  /** False while the list is still being read. */
  ready: boolean;
  candidates: RaceCandidate[];
  /** Ids ticked on arrival (a Race tap on a leaderboard row): the card opens on the list. */
  preselect: string[];
  /** Load the picked solves so they start with the clock; false when none could be loaded. */
  onPick: (userIds: string[]) => Promise<boolean>;
}

/** A live room with friends who have not solved the puzzle yet. */
export interface StartGateLive {
  /** Friends who have not solved it, for the row's line; none still offers a room to share by code. */
  names: string[];
  /** Create the room and leave for its lobby; resolves once this card can be let go. */
  onChoose: () => void | Promise<void>;
}

interface SoloStartGateProps {
  title: string;
  detail?: string;
  race?: StartGateRace;
  live?: StartGateLive;
  /** How to play was already answered (Play solo now, from Race friends): count at once. */
  answered?: boolean;
  onStart: () => void;
  onBack: () => void;
  /** Up with the page it opens over: the route's cross-fade brings it in, so it has no entrance of its own (a second fade after the page's read as two steps). */
  withPage?: boolean;
}

/** "a", "a and b", "a, b and 2 more": who a row is about, short enough for one line. */
function nameList(t: (key: string, o?: Record<string, unknown>) => string, names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return t("soloStart.two", { a: names[0], b: names[1] });
  return t("soloStart.more", { a: names[0], b: names[1], count: names.length - 2 });
}

/**
 * The start of a fresh puzzle: one Play button everywhere, and this card asks
 * how to play (Andrew, 2026-11-19). The grid is on screen, blurred, behind
 * it. With anyone's finished solve to race it is "Race anyone?" (Andrew,
 * 2026-12-03, from the board prototype): friends, then the leaderboard, up to
 * MAX_GHOSTS ticked (friends from the start), the button reading "Solve it"
 * until someone is ticked, then "Race N solves" with "Just solve it" under
 * it, and the live room as a row. Full height on a phone, buttons at the
 * bottom. With nobody to race but a room to make, it offers Play solo and the
 * live room (its lobby is where friends are invited; without friends it is a
 * room to share by code). Then it counts 3-2-1 and starts the clock: the
 * countdown is always the last thing before the grid, and no clock time is
 * spent choosing. Where no room can be made (no backend) and nobody's solve
 * can be raced, the card is the countdown alone. "Start now" skips the count;
 * "Go back" leaves with nothing started.
 */
export function SoloStartGate({ title, detail, race, live, answered, onStart, onBack, withPage = false }: SoloStartGateProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onBack);

  // Whether there is anyone to offer is known once the list answers, or after a short wait.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), RACE_OFFER_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  const known = answered || !race || race.ready || waited;
  const candidates = race?.ready ? race.candidates : [];
  const friends = candidates.filter((c) => c.friend);

  // "race": Race anyone? (someone's solve to race). "ask": Play solo or a live room (nobody to
  // race). "count": 3-2-1. Only the list decides between them, so it is waited for (briefly:
  // RACE_OFFER_WAIT_MS), and that wait never shows the count (Andrew, 2026-11-19: the countdown
  // flashed before the options); with no list to read the first frame knows.
  const [step, setStep] = useState<"race" | "ask" | "count" | null>(() =>
    answered || (!race && !live) ? "count" : !race && live ? "ask" : null,
  );
  const [picked, setPicked] = useState<string[]>([]);
  // Decided once, when the wait ends: a list that answers after the count is running does not pull the card back.
  useEffect(() => {
    if (!known || step) return;
    // A Race tap elsewhere named who; otherwise friends start ticked (Andrew, 2026-12-03).
    const named = race?.ready ? race.preselect.filter((id) => race.candidates.some((c) => c.userId === id)) : [];
    setPicked((named.length > 0 ? named : friends.map((c) => c.userId)).slice(0, MAX_GHOSTS));
    setStep(answered ? "count" : candidates.length > 0 ? "race" : live ? "ask" : "count");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- decided at the moment the wait ends
  }, [known]);
  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : now.length < MAX_GHOSTS ? [...now, id] : now));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [racing, setRacing] = useState<string[]>([]);
  const confirm = async () => {
    if (!race || busy || picked.length === 0) return;
    setBusy(true);
    setFailed(false);
    const ok = await race.onPick(picked);
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    setRacing(picked.map((id) => candidates.find((c) => c.userId === id)?.username ?? "").filter(Boolean));
    setStep("count");
  };

  const [opening, setOpening] = useState(false);
  const openLive = async () => {
    if (!live || opening) return;
    setOpening(true);
    try {
      await live.onChoose();
    } finally {
      setOpening(false);
    }
  };

  const counting = step === "count";
  const [left, setLeft] = useState(START_COUNTDOWN_SECONDS);
  const start = useRef(onStart);
  start.current = onStart;
  useEffect(() => {
    if (!counting) return;
    if (left <= 0) {
      start.current();
      return;
    }
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left, counting]);

  const full = step === "race";
  const others = candidates.filter((c) => !c.friend);
  const liveLine = live ? (live.names.length > 0 ? t("soloStart.notSolvedBy", { names: nameList(t, live.names), count: live.names.length }) : t("soloStart.liveFriendsBody")) : "";
  // As tall as a row with names under it from the first frame: the names arrive with the lists, and rows that grew then moved the card (Andrew, 2026-12-02).
  const option = "flex min-h-17 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500";

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="solo-start-title"
      data-testid="solo-start-gate"
      className={`${withPage ? "" : "ov-fade "}fixed inset-0 z-50 flex min-h-dvh items-center justify-center overflow-y-auto bg-canvas/50 ${full ? "max-sm:p-0 sm:p-6" : "p-6"}`}
      style={full ? undefined : { paddingTop: "max(24px, env(safe-area-inset-top))", paddingBottom: "max(24px, env(safe-area-inset-bottom))" }}
    >
      <div
        className={`${withPage ? "" : "ov-dialog "}w-full rounded-3xl border border-line bg-surface p-6 shadow-overlay ${
          full
            ? "flex max-h-full max-w-sm flex-col text-left max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:bg-canvas max-sm:shadow-none"
            : `text-center ${step === "ask" ? "max-w-sm" : "max-w-xs"}`
        }`}
        style={full ? { paddingTop: "max(1.75rem, env(safe-area-inset-top))", paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" } : undefined}
      >
        {!full && <h1 id="solo-start-title" className="font-display text-2xl font-bold break-words text-ink">{title}</h1>}

        {step === "race" ? (
          <div data-testid="start-race" className="flex min-h-0 flex-1 flex-col">
            <p className="truncate text-xs font-bold tracking-[0.08em] text-brand-700 uppercase">{title}</p>
            <h1 id="solo-start-title" className="mt-1.5 font-display text-3xl leading-tight font-extrabold text-ink">{t("soloStart.raceAnyone")}</h1>
            <p className="mt-2 text-[15px] leading-snug text-muted">{t("soloStart.raceAnyoneBody", { max: MAX_GHOSTS })}</p>
            <div className="mt-4 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto">
              <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
                {[
                  { label: t("soloStart.friendsGroup"), list: friends },
                  { label: t("soloStart.boardGroup"), list: others },
                ].map(
                  (group, g) =>
                    group.list.length > 0 && (
                      <fieldset key={g} className={g > 0 && friends.length > 0 ? "border-t border-line" : ""}>
                        <legend className="px-4 pt-3 pb-1.5 text-xs font-bold tracking-[0.08em] text-subtle uppercase">{group.label}</legend>
                        {group.list.map((c) => {
                          const on = picked.includes(c.userId);
                          return (
                            <label
                              key={c.userId}
                              className={`flex min-h-14 cursor-pointer items-center gap-3 border-t border-line px-4 first-of-type:border-0 has-disabled:cursor-default has-disabled:opacity-50 ${on ? "bg-brand-50" : ""}`}
                            >
                              <input type="checkbox" className="size-5 shrink-0 accent-brand-600" checked={on} disabled={busy || (!on && picked.length >= MAX_GHOSTS)} onChange={() => toggle(c.userId)} />
                              <span className="min-w-0 flex-1 truncate font-semibold text-ink">{c.username}</span>
                              {c.seconds !== null && <span className="font-semibold text-ink-soft tabular-nums">{formatDuration(c.seconds)}</span>}
                            </label>
                          );
                        })}
                      </fieldset>
                    ),
                )}
              </div>
              {live && (
                <button type="button" data-testid="start-race-live" disabled={opening} aria-busy={opening || undefined} onClick={() => void openLive()} className={`${option} border-line bg-surface text-ink hover:bg-surface-sunken`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t("soloStart.liveFriends")}</span>
                    <span className="block truncate text-sm text-muted">{liveLine}</span>
                  </span>
                  {opening ? <Loader2 className="size-5 shrink-0 animate-spin text-muted motion-reduce:animate-none" aria-hidden="true" /> : <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />}
                </button>
              )}
            </div>
            {failed && <p role="alert" className="mt-3 text-sm font-medium text-red-700">{t("ghostRace.failed")}</p>}
            <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-2">
              <Button size="lg" onClick={() => (picked.length > 0 ? void confirm() : setStep("count"))} disabled={busy} aria-busy={busy || undefined}>
                {busy && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                {picked.length > 0 ? t("soloStart.race", { count: picked.length }) : t("soloStart.solveIt")}
              </Button>
              {picked.length > 0 && (
                <Button variant="secondary" size="lg" onClick={() => setStep("count")} disabled={busy}>
                  {t("soloStart.justSolve")}
                </Button>
              )}
              <Button variant="ghost" size="lg" onClick={onBack} disabled={busy}>{t("soloStart.back")}</Button>
            </div>
          </div>
        ) : step === "ask" ? (
          <div data-testid="start-ask">
            <p className="mt-1 text-sm text-muted">{t("soloStart.ask")}</p>
            {/* Equal rows: Play solo is as tall as a race option with names under it. */}
            <div className="mt-4 grid auto-rows-fr grid-cols-[minmax(0,1fr)] gap-2.5">
              <button type="button" onClick={() => setStep("count")} className={`${option} border-brand-600 bg-brand-600 text-white hover:bg-brand-700`}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{t("soloStart.solo")}</span>
                </span>
              </button>
              {live && (
                <button type="button" data-testid="start-ask-live" disabled={opening} aria-busy={opening || undefined} onClick={() => void openLive()} className={`${option} border-line-strong bg-surface text-ink hover:bg-surface-sunken`}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t("soloStart.liveFriends")}</span>
                    <span className="block truncate text-sm text-muted">{liveLine}</span>
                  </span>
                  {opening ? <Loader2 className="size-5 shrink-0 animate-spin text-muted motion-reduce:animate-none" aria-hidden="true" /> : <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />}
                </button>
              )}
            </div>
            <Button variant="ghost" size="lg" className="mt-3 w-full" onClick={onBack}>{t("soloStart.back")}</Button>
          </div>
        ) : (
          <>
            {racing.length > 0 ? (
              <p className="mt-1 truncate text-sm text-muted">{t("soloStart.racing", { names: nameList(t, racing), count: racing.length })}</p>
            ) : (
              detail && <p className="mt-1 text-sm text-muted">{detail}</p>
            )}
            {step ? (
              <p className="mt-4 font-display text-6xl leading-none font-bold tabular-nums text-brand-600" aria-hidden="true">{Math.max(1, left)}</p>
            ) : (
              <p className="mt-4 grid h-[3.75rem] place-items-center" data-testid="start-waiting"><Loader2 className="size-7 animate-spin text-muted motion-reduce:animate-none" aria-hidden="true" /></p>
            )}
            {/* The numeral says it; the sentence is for a screen reader. */}
            <p className="sr-only" role="status">{step ? t("soloStart.starting", { count: Math.max(1, left) }) : t("soloStart.gettingReady")}</p>
            <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3">
              {step && <Button size="lg" onClick={onStart}>{t("soloStart.startNow")}</Button>}
              <Button variant="secondary" size="lg" onClick={onBack}>{t("soloStart.back")}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
