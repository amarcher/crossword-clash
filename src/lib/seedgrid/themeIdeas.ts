/**
 * Theme answers for a new crossword (the studio's "New crossword" screen).
 *
 * A big grid is carried by its long answers, and the good ones are clever
 * compounds: name two things (football × music) and every answer is both at
 * once (GOAL POST MALONE). One AI call returns a long list to pick from; the
 * checks here are the ones the daily pipeline runs on its own seeds
 * (`themedLarge.ts`): lengths that pair up, and no two answers sharing a run
 * of more than three letters.
 */
import { normalizeEntry } from "./dictionary";
import type { ClaudeJsonRequest } from "./cluePrompt";
import { longestSharedRun, validateSeeds } from "./themedLarge";
import type { ClaudeCaller } from "./studioClaude";

/** From this size up the new-crossword screen asks for theme answers, not loose words. */
export const THEME_MIN_SIZE = 11;
/** The longest run two theme answers may share (the engine's and the feed's rule). */
export const MAX_SHARED = 3;
/** How many answers one request asks for. */
export const IDEAS_COUNT = 24;
/** Theme answers shorter than this don't read as theme answers in a big grid. */
export const IDEA_MIN_LENGTH = 7;

export type ThemeBrief = { kind: "mashup"; a: string; b: string } | { kind: "theme"; theme: string };

export interface ThemeIdea {
  /** Letters only, as it sits in the grid: GOALPOSTMALONE. */
  answer: string;
  /** As written: "Goal Post Malone". */
  display: string;
  /** One line on why it fits. */
  why: string;
}

export function briefReady(brief: ThemeBrief): boolean {
  return brief.kind === "mashup" ? brief.a.trim().length > 1 && brief.b.trim().length > 1 : brief.theme.trim().length > 1;
}

/** The puzzle's theme note: what the clue and title drafts are told later. */
export function briefLabel(brief: ThemeBrief): string {
  return brief.kind === "mashup" ? `${brief.a.trim()} × ${brief.b.trim()}` : brief.theme.trim();
}

const SYSTEM =
  "You are an expert crossword constructor in the tradition of the best American newspaper puzzles. You find theme answers that make a solver groan and grin. Reply with JSON only.";

export function themeIdeasRequest(brief: ThemeBrief, size: number, opts: { count?: number; exclude?: readonly string[] } = {}): ClaudeJsonRequest {
  const count = opts.count ?? IDEAS_COUNT;
  const ask =
    brief.kind === "mashup"
      ? `Theme: a mashup of "${brief.a.trim()}" and "${brief.b.trim()}".
Every answer must belong to BOTH at once: a real phrase, name or title from one, spliced or punned with one from the other so the seam is a shared word or sound (football × music: TOUCHDOWN UNDER = touchdown + "Down Under"; GOAL POST MALONE = goal post + Post Malone). A solver should get the joke on sight.`
      : `Theme: "${brief.theme.trim()}".
Every answer must be a real, in-the-language phrase, name or title that fits the theme exactly, lively enough to carry a puzzle.`;
  const exclude = opts.exclude?.length ? `\nAlready offered; do not repeat these or minor variants of them:\n${opts.exclude.join(", ")}\n` : "";
  return {
    system: SYSTEM,
    prompt: `${ask}

Propose ${count} candidate theme answers for a ${size}×${size} crossword.
- Each is ${IDEA_MIN_LENGTH}–${size} letters once spaces and punctuation are removed. Count the letters carefully.
- Theme answers are laid out in mirrored pairs of equal length, so give several answers at each length you use, and favour the long ones (${Math.max(IDEA_MIN_LENGTH, size - 5)}–${size} letters).
- Vary the words: the constructor will pick three or four, and no two picked answers may share a run of more than ${MAX_SHARED} letters, so do not lean on one repeated word.
- Nothing crude, cruel or sad. Best first.
- answer: written normally with spaces. why: at most 12 words on what it combines or why it fits.
${exclude}`,
    schema: {
      type: "object",
      properties: {
        ideas: {
          type: "array",
          items: { type: "object", properties: { answer: { type: "string" }, why: { type: "string" } }, required: ["answer", "why"] },
        },
      },
      required: ["ideas"],
    },
    maxTokens: 3000,
  };
}

/** The usable answers: letters within the grid, long enough, each once, none already offered. */
export function vetIdeas(raw: unknown, size: number, exclude: readonly string[] = []): ThemeIdea[] {
  const seen = new Set(exclude.map(normalizeEntry));
  const out: ThemeIdea[] = [];
  for (const r of Array.isArray(raw) ? (raw as { answer?: unknown; why?: unknown }[]) : []) {
    const display = typeof r?.answer === "string" ? r.answer.trim().replace(/\s+/g, " ") : "";
    const answer = normalizeEntry(display);
    if (answer.length < IDEA_MIN_LENGTH || answer.length > size || seen.has(answer)) continue;
    seen.add(answer);
    out.push({ answer, display, why: typeof r.why === "string" ? r.why.trim() : "" });
  }
  return out;
}

export async function fetchThemeIdeas(call: ClaudeCaller, brief: ThemeBrief, size: number, exclude: readonly string[] = []): Promise<ThemeIdea[]> {
  const { ideas } = await call<{ ideas: unknown }>(themeIdeasRequest(brief, size, { exclude }));
  return vetIdeas(ideas, size, exclude);
}

/** Longest first, then as offered; one group per length for the picker. */
export function groupByLength<T extends { answer: string }>(ideas: readonly T[]): { length: number; ideas: T[] }[] {
  const groups = new Map<number, T[]>();
  for (const idea of ideas) groups.set(idea.answer.length, [...(groups.get(idea.answer.length) ?? []), idea]);
  return [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([length, list]) => ({ length, ideas: list }));
}

/** The picked answer `answer` shares too long a run with, and the run: why its row is not offered. */
export function clashWith(answer: string, picked: readonly string[]): { other: string; run: string } | null {
  for (const other of picked) {
    if (other === answer) continue;
    const run = longestSharedRun(answer, other);
    if (run.length > MAX_SHARED) return { other, run };
  }
  return null;
}

export interface SelectionVerdict {
  /** The words lay out as they stand. */
  ok: boolean;
  /** One plain line for under the list. */
  note: string;
}

/**
 * Whether a set of words can be laid out symmetrically in `size`, in words a
 * first-time constructor can act on. Words too long for the grid are the
 * caller's to report (the grid grows to hold them).
 */
export function selectionVerdict(words: readonly string[], size: number): SelectionVerdict {
  const seeds = [...new Set(words.map(normalizeEntry).filter((w) => w.length >= 3))];
  if (!seeds.length) return { ok: false, note: "" };
  const fit = Math.max(size, ...seeds.map((s) => s.length));
  const checked = validateSeeds(seeds, { size: fit, allowShared: true });
  const clash = seeds.map((s) => ({ s, hit: clashWith(s, seeds) })).find((c) => c.hit);
  if (clash?.hit) return { ok: false, note: `${clash.s} and ${clash.hit.other} share ${clash.hit.run}. Theme answers shouldn't repeat a word; drop one.` };
  if (!checked.ok) {
    const lone = seeds.filter((s) => seeds.filter((o) => o.length === s.length).length % 2 === 1);
    return {
      ok: false,
      note: `Answers mirror each other in pairs of the same length. ${lone.map((s) => `${s} (${s.length})`).join(" and ")} ${lone.length === 1 ? "needs" : "each need"} a partner, or can sit alone in the middle row if ${lone.length === 1 ? "its" : "one's"} length is ${fit % 2 ? "odd" : "even"}.`,
    };
  }
  const { pairs, center } = checked.pairing;
  const parts = [
    ...pairs.map(([a]) => `two ${a.length}s mirror each other`),
    ...(center ? [`${center} (${center.length}) sits in the middle row`] : []),
  ];
  const line = parts.join(", ");
  return { ok: true, note: `${line.charAt(0).toUpperCase()}${line.slice(1)}.` };
}
