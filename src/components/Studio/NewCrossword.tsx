import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Loader2, Minus, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "../ui";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { useStudioToken } from "../../hooks/useStudioToken";
import { normalizeEntry } from "../../lib/seedgrid/dictionary";
import type { Grid } from "../../lib/seedgrid/grid";
import { edgeCaller } from "../../lib/seedgrid/studioClaude";
import type { LibraryEntry } from "../../lib/seedgrid/studioLibrary";
import {
  briefLabel,
  briefReady,
  clashWith,
  fetchThemeIdeas,
  groupByLength,
  selectionVerdict,
  THEME_MIN_SIZE,
  type ThemeBrief,
  type ThemeIdea,
} from "../../lib/seedgrid/themeIdeas";
import type { StudioAccess } from "../../lib/studioGate";

export const MIN_SIZE = 5;
export const MAX_SIZE = 15;
const SHORTCUTS = [
  { size: 5, name: "Mini" },
  { size: 9, name: "Midi" },
  { size: 15, name: "Full" },
];
const EXAMPLES: [string, string][] = [
  ["Football", "Music"],
  ["Cooking", "Programming"],
  ["Gardening", "Finance"],
];

export interface LayoutOutcome {
  grid: Grid | null;
  /** The score floor the layout fills at. */
  minScore: number;
  /** Why there is no grid, in the studio's words. */
  message?: string;
}

export interface NewCrosswordStart {
  size: number;
  /** The laid-out grid, or null for an empty one. */
  grid: Grid | null;
  minScore?: number;
  /** The theme note for clue and title drafts: "Football × Music". */
  theme: string;
}

interface NewCrosswordProps {
  /** The size the stepper opens on. */
  initialSize: number;
  /** Recent puzzles, offered as "carry on with". */
  recent: LibraryEntry[];
  /** The word list is loaded, so Lay out can run. */
  engineReady: boolean;
  access: StudioAccess;
  /** Runs the layout engine; a rejection means it was stopped. */
  layOut: (size: number, seeds: string[]) => Promise<LayoutOutcome>;
  onStart: (start: NewCrosswordStart) => void;
  onOpen: (entry: LibraryEntry) => void;
  onClose: () => void;
  /** From `lg` up: a dialog with the grid beside the choices. Below: one full screen, the grid as a second step. */
  desktop: boolean;
}

type Mode = "mashup" | "theme" | "words";

/**
 * The first thing a new crossword asks (Andrew, 2026-12-06: size, words and
 * Lay out were "buried in the More section"): a size, the words it is about,
 * and one button that follows what has been given — an empty grid, or a grid
 * laid out around the words. From `THEME_MIN_SIZE` up the words are theme
 * answers, and AI can find them from a mashup of two things or one theme.
 */
export function NewCrossword({ initialSize, recent, engineReady, access, layOut, onStart, onOpen, onClose, desktop }: NewCrosswordProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, onClose);
  const token = useStudioToken();
  const aiAllowed = access.admin || !!token || access.plus;

  const [size, setSize] = useState(Math.min(MAX_SIZE, Math.max(MIN_SIZE, initialSize)));
  const big = size >= THEME_MIN_SIZE;
  const [mode, setMode] = useState<Mode>("mashup");
  const [wordsText, setWordsText] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [theme, setTheme] = useState("");
  const [ideas, setIdeas] = useState<ThemeIdea[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const usesIdeas = big && mode !== "words";
  const brief: ThemeBrief = mode === "mashup" ? { kind: "mashup", a, b } : { kind: "theme", theme };
  const typed = useMemo(() => [...new Set(wordsText.split(/[,\n]/).map(normalizeEntry).filter((w) => w.length >= 3))], [wordsText]);
  const seeds = usesIdeas ? picked : typed;
  const seedsKey = seeds.join(",");
  const longest = Math.max(0, ...seeds.map((s) => s.length));
  const gridSize = Math.max(size, longest);
  const tooLong = gridSize > MAX_SIZE;
  const verdict = useMemo(() => selectionVerdict(seeds, size), [seedsKey, size]); // eslint-disable-line react-hooks/exhaustive-deps

  // The laid-out grid, for the words it was made from.
  const [layout, setLayout] = useState<{ key: string; outcome: LayoutOutcome } | null>(null);
  const [laying, setLaying] = useState(false);
  const [step, setStep] = useState<"setup" | "grid">("setup");
  const wantKey = `${gridSize}:${seedsKey}`;
  const current = layout?.key === wantKey ? layout.outcome : null;
  const runs = useRef(0);
  const run = useCallback(async () => {
    if (!seeds.length || tooLong || !engineReady) return;
    const id = ++runs.current;
    const key = wantKey;
    setLaying(true);
    try {
      const outcome = await layOut(gridSize, seeds);
      if (runs.current === id) setLayout({ key, outcome });
    } catch {
      if (runs.current === id) setLayout({ key, outcome: { grid: null, minScore: 0, message: "Layout stopped." } });
    } finally {
      if (runs.current === id) setLaying(false);
    }
  }, [wantKey, engineReady, tooLong, layOut, gridSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // On a wide screen the grid beside the list follows the words, a beat after they settle.
  useEffect(() => {
    if (!desktop || !seeds.length || tooLong || !engineReady || (big && !verdict.ok) || current) return;
    const timer = setTimeout(() => void run(), 700);
    return () => clearTimeout(timer);
  }, [desktop, wantKey, engineReady, verdict.ok, big, current, run, tooLong]); // eslint-disable-line react-hooks/exhaustive-deps

  const find = (more: boolean) => {
    if (!aiAllowed) {
      setNote("Sign in with Plus to ask the AI, or switch to My words.");
      return;
    }
    setFinding(true);
    setNote(null);
    const had = more ? ideas : [];
    void (async () => {
      try {
        const found = await fetchThemeIdeas(edgeCaller(token), brief, size, had.map((i) => i.answer));
        setIdeas([...had, ...found]);
        if (!more) setPicked([]);
        if (!found.length) setNote("Nothing usable came back. Try again, or change the wording.");
      } catch (err) {
        setNote(err instanceof Error ? err.message : String(err));
      } finally {
        setFinding(false);
      }
    })();
  };
  const toggle = (answer: string) => setPicked((list) => (list.includes(answer) ? list.filter((x) => x !== answer) : [...list, answer]));
  const changeSize = (next: number) => {
    const n = Math.min(MAX_SIZE, Math.max(MIN_SIZE, next));
    setSize(n);
    // Answers found for a bigger grid may not fit a smaller one.
    setPicked((list) => list.filter((w) => w.length <= n));
  };

  const start = (grid: Grid | null, minScore?: number) =>
    onStart({ size: grid ? grid.width : size, grid, minScore, theme: usesIdeas && briefReady(brief) && grid ? briefLabel(brief) : "" });

  const groups = useMemo(() => groupByLength(ideas.filter((i) => i.answer.length <= size)), [ideas, size]);
  const needIdeas = usesIdeas && groups.length === 0;

  const sizeControl = (
    <fieldset className="min-w-0">
      <legend className="text-xs font-bold tracking-widest text-muted">SIZE</legend>
      <div className="mt-2 flex items-center gap-2">
        <div role="group" aria-label="Grid size" className="flex h-12 shrink-0 items-center rounded-xl border border-line-strong bg-surface">
          <button type="button" aria-label="One smaller" disabled={size <= MIN_SIZE} onClick={() => changeSize(size - 1)} className="grid size-11 place-items-center rounded-xl text-ink disabled:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500">
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <output aria-live="polite" className="min-w-14 text-center text-base font-bold tabular-nums text-ink">
            {size}×{size}
          </output>
          <button type="button" aria-label="One larger" disabled={size >= MAX_SIZE} onClick={() => changeSize(size + 1)} className="grid size-11 place-items-center rounded-xl text-ink disabled:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500">
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>
        {SHORTCUTS.map((s) => (
          <button
            key={s.size}
            type="button"
            aria-pressed={size === s.size}
            onClick={() => changeSize(s.size)}
            className={`flex h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-xl border text-ink focus-visible:outline-2 focus-visible:outline-brand-500 ${size === s.size ? "border-brand-500 bg-brand-50 text-brand-700" : "border-line bg-surface"}`}
          >
            <span className="text-sm font-bold leading-tight">{s.name}</span>
            <span className="text-xs leading-tight tabular-nums opacity-80">
              {s.size}×{s.size}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );

  const wordsBox = (
    <div>
      <label htmlFor="new-words" className="flex items-baseline justify-between text-xs font-bold tracking-widest text-muted">
        <span>{big ? "YOUR THEME ANSWERS" : "WORDS TO BUILD AROUND"}</span>
        <span className="font-semibold tracking-normal text-subtle">Optional</span>
      </label>
      <textarea
        id="new-words"
        rows={2}
        value={wordsText}
        onChange={(e) => setWordsText(e.target.value)}
        placeholder={big ? "touchdown under, goal post malone" : "candles, present"}
        className="mt-2 w-full resize-none rounded-xl border border-line-strong bg-surface px-3 py-2.5 text-base text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500"
      />
      {typed.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Words read">
          {typed.map((w) => (
            <li key={w} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-sm font-bold tracking-wide text-ink">
              {w} <span className="font-semibold text-muted tabular-nums">{w.length}</span>
            </li>
          ))}
        </ul>
      )}
      {typed.length === 0 && <p className="mt-2 text-sm text-muted">Names, a place, an inside joke. We put them in the grid and add the black squares around them.</p>}
    </div>
  );

  const picker = (
    <div className="flex min-h-0 flex-col gap-3">
      {mode === "mashup" ? (
        <>
          <p className="text-sm leading-snug text-muted">Name two things. AI looks for long answers that are both at once, the kind that make a solver groan and grin.</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
              This
              <input value={a} onChange={(e) => setA(e.target.value)} placeholder="Football" className="h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold text-ink placeholder:font-normal placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500" />
            </label>
            <span aria-hidden="true" className="grid h-12 place-items-center text-xl font-extrabold text-brand-500">×</span>
            <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
              That
              <input value={b} onChange={(e) => setB(e.target.value)} placeholder="Music" className="h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold text-ink placeholder:font-normal placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500" />
            </label>
          </div>
          {!a && !b && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">Try</span>
              {EXAMPLES.map(([x, y]) => (
                <button key={x} type="button" onClick={() => { setA(x); setB(y); }} className="h-8 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
                  {x} × {y}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <p className="text-sm leading-snug text-muted">Name what the puzzle is about. AI lists long answers that fit it.</p>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            Theme
            <input value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="Things that fly" className="h-12 w-full rounded-xl border border-line-strong bg-surface px-3 text-base font-semibold text-ink placeholder:font-normal placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500" />
          </label>
        </>
      )}
      {groups.length > 0 && (
        <div className="flex flex-col gap-3" aria-label="Theme answers to pick from">
          {groups.map((g) => (
            <fieldset key={g.length}>
              <legend className="text-xs font-bold tracking-widest text-muted">{g.length} LETTERS</legend>
              <ul className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-1">
                {g.ideas.map((idea) => {
                  const on = picked.includes(idea.answer);
                  const clash = on ? null : clashWith(idea.answer, picked);
                  return (
                    <li key={idea.answer}>
                      <label className={`flex min-h-11 items-start gap-3 rounded-xl border px-3 py-2 ${on ? "border-brand-500 bg-brand-50" : "border-line bg-surface"} ${clash ? "opacity-55" : "cursor-pointer"}`}>
                        <input type="checkbox" className="peer sr-only" checked={on} disabled={!!clash} onChange={() => toggle(idea.answer)} />
                        <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border peer-focus-visible:outline-2 peer-focus-visible:outline-brand-500 ${on ? "border-brand-500 bg-brand-500 text-white" : "border-line-strong bg-surface"}`}>
                          {on && <Check className="size-3.5" strokeWidth={3} />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold uppercase tracking-wide text-ink">{idea.display}</span>
                          <span className="block text-xs leading-snug text-muted">{clash ? `Shares ${clash.run} with ${clash.other}` : idea.why}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ))}
          <Button variant="secondary" size="sm" onClick={() => find(true)} disabled={finding || !briefReady(brief)}>
            {finding ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />} More ideas
          </Button>
        </div>
      )}
    </div>
  );

  const themeTabs = (
    <div>
      <span className="text-xs font-bold tracking-widest text-muted">THEME ANSWERS</span>
      <div role="group" aria-label="How to choose theme answers" className="mt-2 grid grid-cols-3 gap-1 rounded-2xl bg-surface-sunken p-1">
        {(
          [
            ["mashup", "Mashup"],
            ["theme", "One theme"],
            ["words", "My words"],
          ] as [Mode, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} className={`h-11 rounded-xl text-sm focus-visible:outline-2 focus-visible:outline-brand-500 ${mode === id ? "bg-surface font-bold text-ink shadow-card" : "font-semibold text-muted"}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  const status = (
    <>
      {seeds.length > 0 && verdict.note && !tooLong && (
        <p className={`text-sm leading-snug ${verdict.ok ? "text-success-700" : "text-ink-soft"}`} role="status">
          {verdict.note}
        </p>
      )}
      {tooLong && <p className="text-sm text-ink-soft" role="status">An answer of {longest} letters doesn't fit: the largest grid is {MAX_SIZE}×{MAX_SIZE}.</p>}
      {longest > size && !tooLong && <p className="text-sm text-ink-soft" role="status">The longest answer has {longest} letters, so the grid will be {gridSize}×{gridSize}.</p>}
      {note && <p className="rounded-xl bg-gold-50 px-3 py-2 text-sm text-ink-soft" role="alert">{note}</p>}
    </>
  );

  const gridView = (
    <div className="flex min-h-0 flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-widest text-muted">YOUR GRID</span>
        <Button variant="secondary" size="sm" onClick={() => void run()} disabled={laying || !seeds.length || tooLong || !engineReady}>
          <RefreshCw className={`size-4 ${laying ? "animate-spin" : ""}`} aria-hidden="true" /> {current?.grid ? "Another layout" : "Lay out"}
        </Button>
      </div>
      <GridPreview grid={current?.grid ?? null} size={gridSize > MAX_SIZE ? size : gridSize} dim={laying} />
      {laying && <p className="text-sm text-muted" role="status">Laying out…</p>}
      {!laying && current && !current.grid && <p className="text-sm text-ink-soft" role="status">{current.message ?? "No layout holds these words."}</p>}
      {!laying && !current && <p className="text-sm text-muted">{!engineReady ? "Getting the word list…" : seeds.length ? "" : usesIdeas ? "Tick answers and the grid is laid out around them." : "Type words and the grid is laid out around them."}</p>}
    </div>
  );

  // One button that follows what has been given.
  const primary = needIdeas
    ? { label: finding ? "Finding theme answers…" : "Find theme answers", icon: true, disabled: finding || !briefReady(brief), go: () => find(false) }
    : !seeds.length
      ? { label: `Start with an empty ${size}×${size}`, icon: false, disabled: false, go: () => start(null) }
      : desktop || step === "grid"
        ? { label: "Start building", icon: false, disabled: laying || !current?.grid, go: () => current?.grid && start(current.grid, current.minScore) }
        : {
            label: laying ? "Laying out…" : `Lay out a ${gridSize}×${gridSize} grid`,
            icon: false,
            disabled: laying || tooLong || !engineReady,
            go: () => {
              setStep("grid");
              if (!current) void run();
            },
          };

  const skip = (seeds.length > 0 || needIdeas) && (
    <button type="button" onClick={() => start(null)} className="min-h-11 text-sm font-semibold text-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500">
      Skip, start with an empty grid
    </button>
  );
  const primaryButton = (
    <Button size="lg" block={!desktop} onClick={primary.go} disabled={primary.disabled}>
      {primary.icon && (finding ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />)} {primary.label}
    </Button>
  );

  const setup = (
    <div className="flex min-w-0 flex-col gap-5">
      {sizeControl}
      {big && themeTabs}
      {usesIdeas ? picker : wordsBox}
      {status}
      {!seeds.length && !needIdeas && recent.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface p-1.5 pt-3">
          <span className="px-2.5 text-xs font-bold tracking-widest text-muted">OR CARRY ON WITH</span>
          <ul className="mt-1">
            {recent.slice(0, 2).map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => onOpen(entry)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-2.5 text-left focus-visible:outline-2 focus-visible:outline-brand-500">
                  <span className="truncate text-base font-semibold text-ink">{entry.state.title.trim() || "Untitled"}</span>
                  <span className="shrink-0 text-sm text-muted tabular-nums">
                    {entry.state.grid.width}×{entry.state.grid.height}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  const heading = (
    <div className="flex items-center justify-between gap-3">
      <h1 id={titleId} className="font-display text-2xl font-extrabold tracking-tight text-ink">
        New crossword
      </h1>
      <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-xl text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );

  if (desktop) {
    return (
      <div className="fixed inset-0 z-dialog grid place-items-center p-6">
        <div data-testid="new-crossword-backdrop" className="ov-scrim absolute inset-0" onClick={onClose} />
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="ov-dialog relative flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line bg-canvas text-ink shadow-overlay">
          <div className="px-7 pt-5 pb-3">{heading}</div>
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_22rem] gap-7 px-7">
            <div className="scroll-quiet min-h-0 overflow-y-auto overscroll-contain pb-2 pr-1">{setup}</div>
            <div className="min-h-0">{gridView}</div>
          </div>
          <div className="flex items-center justify-between gap-4 px-7 pt-4 pb-6">
            <span>{skip}</span>
            {primaryButton}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="ov-sheet fixed inset-0 z-dialog flex flex-col bg-canvas text-ink" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="px-4 pt-2">{heading}</div>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-4">
        {step === "grid" ? (
          <div className="flex flex-col gap-3">
            {gridView}
            <ul className="flex flex-wrap gap-1.5" aria-label="Words in the grid">
              {seeds.map((w) => (
                <li key={w} className="inline-flex h-7 items-center rounded-full border border-line bg-surface px-2.5 text-sm font-bold tracking-wide text-ink">{w}</li>
              ))}
            </ul>
            <Button variant="secondary" onClick={() => setStep("setup")}>Change words</Button>
          </div>
        ) : (
          setup
        )}
      </div>
      <div className="flex flex-col gap-1 border-t border-line bg-canvas px-4 pt-3 pb-3">
        {primaryButton}
        {skip}
      </div>
    </div>
  );
}

/** The grid as a plain crossword: black squares, and the letters of the words it was laid out around. */
function GridPreview({ grid, size, dim }: { grid: Grid | null; size: number; dim: boolean }) {
  const n = grid?.width ?? size;
  const cells = grid?.cells ?? Array.from({ length: n * n }, () => "");
  return (
    <div
      role="img"
      aria-label={grid ? `A ${n} by ${n} grid laid out around your words` : `An empty ${n} by ${n} grid`}
      className={`mx-auto grid aspect-square w-full max-w-88 gap-px border-2 border-ink bg-ink transition-opacity ${dim ? "opacity-50" : ""}`}
      style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, containerType: "inline-size" }}
    >
      {cells.map((c, i) => (
        <span key={i} className={`grid place-items-center font-bold leading-none ${c === "#" ? "bg-ink" : "bg-white text-ink"}`} style={{ fontSize: `${60 / n}cqi` }}>
          {c !== "#" && grid?.locked[i] ? c : ""}
        </span>
      ))}
    </div>
  );
}
