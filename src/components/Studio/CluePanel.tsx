import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Download, KeyRound, Sparkles } from "lucide-react";
import { Button, Card, Eyebrow, Select } from "../ui";
import { CLUE_MAX } from "../../lib/seedgrid/audit";
import { slotsOf, slotText, type Slot } from "../../lib/seedgrid/grid";
import type { Difficulty } from "../../lib/seedgrid/cluePrompt";
import { clueOptionsFor, slotKey, type StudioAction, type StudioState } from "../../lib/seedgrid/studioState";
import { draftClueOptions, edgeCaller, puzzleContext, StudioClaudeError } from "../../lib/seedgrid/studioClaude";
import { setStudioToken, useStudioToken } from "../../hooks/useStudioToken";
import type { StudioAccess } from "../../lib/studioGate";
import { allowanceLeft, fetchStudioAllowance, nearLimit, type StudioAllowance } from "../../lib/studioUsage";

interface CluePanelProps {
  state: StudioState;
  dispatch: Dispatch<StudioAction>;
  onExport: (format: "ipuz" | "puz") => void;
  /** Whether the Export buttons sit in this panel (the phone layout keeps them under More). */
  showExport?: boolean;
  /** Who is drafting: an admin (no token needed, any model) or a Plus subscriber (metered). */
  access: StudioAccess;
  /** The signed-in user, for the subscriber's allowance read. */
  userId: string | null;
  /** The entry selected in the grid: its row is tinted and scrolled into view. */
  activeKey?: string | null;
  /** A clue row was focused: select its entry in the grid. */
  onSelectSlot?: (slot: Slot) => void;
  /** Lets the grid's toolbar start a whole-puzzle draft here, where its progress and any token prompt show. */
  ref?: Ref<CluePanelHandle>;
}

export interface CluePanelHandle {
  /** The panel's "Draft" button: a clue for every entry without one (or a redraft of the AI's own). */
  draftAll: () => void;
}

const INPUT =
  "min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2 text-base text-ink placeholder:text-subtle focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-60";


/**
 * Clue editor with AI drafting. "Draft" asks for `OPTIONS_COUNT` clues for
 * every entry still missing one, in one call (then "Redraft AI clues" redoes
 * the AI's own); the best is written in and the others wait as chips on the
 * row of the entry selected in the grid. There is no per-entry AI call: it
 * resent the whole grid for one entry's clues, about three times the cost per
 * clue. Anything typed or picked by hand is the constructor's and is never
 * overwritten. Calls go through the studio-claude function as a signed-in
 * admin, a Plus subscriber or with the studio token (kept in this browser
 * only). Speed clues are not drafted or edited here: no player-facing screen
 * shows them (see `StudioState.speedClues`).
 */
export function CluePanel({ state, dispatch, onExport, showExport = true, access, userId, activeKey = null, onSelectSlot, ref }: CluePanelProps) {
  const { t } = useTranslation();
  const { grid } = state;
  const slots = slotsOf(grid);
  const complete = grid.cells.every((c) => c !== "");
  const token = useStudioToken();
  const admin = access.admin || !!token;
  // A Plus subscriber (and not an admin) drafts on a monthly cap, mentioned only once it is close.
  const metered = access.plus && !admin && !!userId;
  const [allowance, setAllowance] = useState<StudioAllowance | null>(null);
  const refreshAllowance = useCallback(() => {
    if (metered && userId) void fetchStudioAllowance(userId).then(setAllowance);
  }, [metered, userId]);
  useEffect(refreshAllowance, [refreshAllowance]);
  const [tokenDraft, setTokenDraft] = useState("");
  const [needToken, setNeedToken] = useState(false);
  /** The whole-puzzle draft in progress, by its status line. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const context = useMemo(() => puzzleContext(grid, state.title, state.theme), [grid, state.title, state.theme]);

  const edited = new Set(state.editedClues ?? []);
  const missing = slots.filter((s) => !state.clues[slotKey(s)]?.trim());
  // Redrafting replaces the AI's own clues only; hand-written ones stay.
  const redraftable = slots.filter((s) => !edited.has(slotKey(s)));

  const allowed = () => {
    if (admin || access.plus) return true;
    setNeedToken(true);
    return false;
  };

  const explain = (err: unknown) => {
    if (err instanceof StudioClaudeError && err.kind === "token") setNeedToken(true);
    return err instanceof Error ? err.message : String(err);
  };

  const draft = () => {
    if (!allowed()) return;
    const targets = missing.length ? missing : redraftable;
    setBusy(`Drafting ${targets.length} clues…`);
    setError(null);
    void (async () => {
      try {
        const drafted = await draftClueOptions(edgeCaller(token), grid, context, { slots: targets.map((s) => s.id), difficulty: state.difficulty });
        const byKey = Object.fromEntries(
          slots.filter((s) => drafted[s.id]).map((s) => [slotKey(s), { answer: slotText(grid, s), options: drafted[s.id] }]),
        );
        dispatch({ type: "APPLY_CLUE_OPTIONS", options: byKey });
        const skipped = targets.length - Object.keys(byKey).length;
        if (skipped > 0) setError(`${skipped} clue${skipped === 1 ? "" : "s"} didn't pass the checks; write ${skipped === 1 ? "it" : "them"} by hand.`);
      } catch (err) {
        setError(explain(err));
      } finally {
        setBusy(null);
        refreshAllowance();
      }
    })();
  };

  useImperativeHandle(ref, () => ({
    draftAll: () => {
      if (complete && busy === null) draft();
    },
  }));

  const saveToken = () => {
    setStudioToken(tokenDraft);
    setTokenDraft("");
    setNeedToken(false);
    setError(null);
  };

  /** Show only the entries still without a clue (the selected one stays, so it doesn't vanish mid-typing). */
  const [missingOnly, setMissingOnly] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // Follow the grid: the selected entry's row comes into view whenever this panel is on screen.
  useEffect(() => {
    if (!activeKey || !list.current?.offsetParent) return;
    const row = list.current.querySelector<HTMLElement>(`[data-clue-key="${activeKey}"]`);
    if (row && !row.contains(document.activeElement)) row.scrollIntoView({ block: "nearest" });
  }, [activeKey]);
  // Enter walks to the next clue, across then down, the way the rows read.
  const nextOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    const inputs = [...(list.current?.querySelectorAll<HTMLInputElement>("input[data-clue-input]") ?? [])];
    inputs[inputs.indexOf(e.currentTarget) + 1]?.focus();
  };

  return (
    <Card className="@container p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Eyebrow as="h2">Clues</Eyebrow>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="studio-difficulty">Difficulty</label>
          <Select
            id="studio-difficulty"
            size="sm"
            value={state.difficulty}
            options={[
              { value: "easy", label: "Easy clues" },
              { value: "medium", label: "Medium clues" },
              { value: "hard", label: "Hard clues" },
            ]}
            onChange={(difficulty: Difficulty) => dispatch({ type: "SET_DIFFICULTY", difficulty })}
          />
          <Button
            variant="soft"
            size="sm"
            onClick={draft}
            disabled={!complete || busy !== null || (!missing.length && !redraftable.length)}
            title={missing.length ? "Ask the AI for a clue for every entry without one" : "Replace every AI-written clue; yours stay"}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {missing.length ? `Draft ${missing.length === slots.length ? "all" : missing.length}` : "Redraft AI clues"}
          </Button>
        </div>
      </div>

      <details className="group mt-2 rounded-lg border border-line px-3 py-1.5">
        <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">
            Theme (optional){state.theme && <span className="font-normal text-muted"> · {state.theme}</span>}
          </span>
          <span className="text-xs font-normal text-brand-700 group-open:hidden">{state.theme ? "Edit" : "Add"}</span>
        </summary>
        <label className="sr-only" htmlFor="studio-theme">Theme (optional)</label>
        <input
          id="studio-theme"
          className={`${INPUT} mt-1.5 h-10 w-full pointer-fine:h-8 md:text-sm`}
          placeholder="Tell the AI the theme, if there is one — e.g. “Each long entry hides a planet”"
          aria-describedby="studio-theme-help"
          value={state.theme}
          onChange={(e) => dispatch({ type: "SET_THEME", theme: e.target.value })}
        />
        <p id="studio-theme-help" className="mt-1 mb-0.5 text-xs text-muted">
          Only read when drafting, so theme entries can nod to it. Leave it blank for a themeless puzzle; the AI never invents one.
        </p>
      </details>

      {!complete && <p className="mt-2 text-sm text-muted">Fill the grid to draft clues.</p>}
      {metered && allowance && nearLimit(allowance) && (
        <p className="mt-2 text-sm text-muted tabular-nums" title="One draft is one AI request: clues for the whole puzzle, or a set of title ideas.">
          {t("studio.draftsLeft", { left: allowanceLeft(allowance), limit: allowance.limit })}
        </p>
      )}
      {busy && <p role="status" className="mt-2 text-sm text-ink-soft">{busy}</p>}
      {error && <p role="alert" className="mt-2 rounded-xl bg-gold-50 px-3 py-2 text-sm text-ink-soft">{error}</p>}
      {needToken && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface-sunken p-3"
          onSubmit={(e) => {
            e.preventDefault();
            saveToken();
          }}
        >
          <KeyRound className="size-4 text-muted" aria-hidden="true" />
          <label className="text-sm text-ink-soft" htmlFor="studio-token">Sign in as a studio admin, or enter the studio token</label>
          <input
            id="studio-token"
            type="password"
            autoComplete="off"
            className={`${INPUT} h-10 md:text-sm`}
            value={tokenDraft}
            onChange={(e) => setTokenDraft(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={!tokenDraft.trim()}>Save</Button>
        </form>
      )}

      {(complete || showExport) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {complete ? (
            <label className="inline-flex min-h-9 items-center gap-2 text-sm text-ink-soft">
              <input type="checkbox" className="size-4 accent-brand-600" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} />
              Missing only{missing.length ? ` (${missing.length})` : ""}
            </label>
          ) : (
            <span />
          )}
          {showExport && (
            <span className="flex items-center gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => onExport("ipuz")} disabled={!complete} aria-label="Export .ipuz" title="Export .ipuz">
                <Download className="size-4" aria-hidden="true" /> .ipuz
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onExport("puz")} disabled={!complete} aria-label="Export .puz" title="Export .puz: Across Lite format, for other crossword apps and editors">
                <Download className="size-4" aria-hidden="true" /> .puz
              </Button>
            </span>
          )}
        </div>
      )}

      {/* One column in a narrow panel (the desk's side column, a phone); Across and Down side by side when there is room. */}
      <div ref={list} className="mt-1 grid grid-cols-1 gap-x-6 gap-y-2 @3xl:grid-cols-2">
        {(["across", "down"] as const).map((dir) => (
          <ol key={dir} className="flex flex-col gap-1">
            <li className="sticky top-0 z-10 bg-surface py-1 text-sm font-semibold text-ink">{dir === "across" ? "Across" : "Down"}</li>
            {slots.filter((s) => s.dir === dir).map((s) => {
              const k = slotKey(s);
              const clue = state.clues[k] ?? "";
              if (missingOnly && clue.trim() && k !== activeKey) return null;
              const answer = slotText(grid, s);
              // The AI's other clues, offered on the selected entry only so the list stays one line per entry.
              const options = k === activeKey ? clueOptionsFor(state, s) : [];
              const label = `${s.number} ${dir}`;
              const active = k === activeKey;
              return (
                <li key={k} data-clue-key={k} className={`-mx-1.5 flex scroll-mt-8 flex-col gap-1 rounded-lg px-1.5 py-0.5 ${active ? "bg-brand-50" : ""}`}>
                  {/* The entry sits beside its input (a long answer wraps under the number); only a very narrow panel stacks them. */}
                  <div className="flex flex-col gap-0.5 @[19rem]:flex-row @[19rem]:items-center @[19rem]:gap-2">
                    <span className="flex min-w-0 shrink-0 items-baseline gap-1.5 font-mono text-[11px] leading-tight text-muted @[19rem]:w-16 @[19rem]:flex-col @[19rem]:gap-0 @md:w-20">
                      <span className="font-sans text-xs font-semibold text-ink-soft">{s.number}</span>
                      <span className="max-w-full break-all">
                        {answer.includes(".") ? `(${s.cells.length})` : answer}
                      </span>
                      {edited.has(k) && <span className="font-sans text-[11px] font-semibold text-brand-700">yours</span>}
                    </span>
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <input
                        data-clue-input
                        className={`${INPUT} h-10 pointer-fine:h-8 md:text-sm`}
                        aria-label={`Clue for ${label}`}
                        value={clue}
                        onFocus={() => {
                          if (!active) onSelectSlot?.(s);
                        }}
                        onKeyDown={nextOnEnter}
                        onChange={(e) => dispatch({ type: "SET_CLUE", key: k, clue: e.target.value })}
                      />
                      {/* The length under a mouse; on a phone only once it runs over, to leave the input its width. */}
                      <span className={`w-5 text-right text-[11px] tabular-nums ${clue.length > CLUE_MAX ? "text-red-600" : "hidden text-subtle pointer-fine:inline"}`}>
                        {clue.length || ""}
                      </span>
                    </div>
                  </div>
                  {options.length > 0 && <ClueOptions label={label} options={options} clue={clue} onPick={(alt) => dispatch({ type: "SET_CLUE", key: k, clue: alt })} className="@[19rem]:pl-18 @md:pl-22" />}
                </li>
              );
            })}
          </ol>
        ))}
      </div>
    </Card>
  );
}

/** The AI's clues for one entry as chips; the one in the row is marked, a tap writes another in. */
export function ClueOptions({ label, options, clue, onPick, className = "" }: { label: string; options: string[]; clue: string; onPick: (clue: string) => void; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className}`} aria-label={`AI clues for ${label}`}>
      {options.map((alt) => {
        const chosen = alt === clue;
        return (
          <li key={alt}>
            <button
              type="button"
              aria-pressed={chosen}
              className={`min-h-9 rounded-full px-3 text-left text-sm hover:bg-brand-100 active:bg-brand-200 ${chosen ? "bg-brand-100 font-semibold text-brand-800" : "bg-brand-50 text-brand-700"}`}
              onClick={() => onPick(alt)}
            >
              {alt}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
