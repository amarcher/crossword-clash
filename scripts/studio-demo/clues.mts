// The studio's own "Draft" and "Suggest titles" for the birthday grid, so the animation's
// clue chips and title are genuine: the same requests the studio sends (clueOptionsRequest,
// titlesRequest), vetted the same way (vetAlternatives, vetTitles), on the model a Plus
// subscriber's studio uses. Writes clues.json beside this script. Run from the repo root:
//   node --experimental-strip-types --import ./scripts/ts-resolve-hook.mjs scripts/studio-demo/clues.mts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { slotsOf, slotText } from "../../src/lib/seedgrid/grid";
import { clueOptionsRequest, titlesRequest, vetAlternatives, vetTitles } from "../../src/lib/seedgrid/cluePrompt";
import { callJson, usage } from "../../scripts/seedgrid/claude.mts";
import type { Grid } from "../../src/lib/seedgrid/grid";

/** studioClaude.ts's puzzleContext, copied: that module pulls in the browser's Supabase client. */
function puzzleContext(grid: Grid, title: string, theme: string): string {
  const themeEntries = slotsOf(grid)
    .filter((s) => s.cells.length >= 5 && s.cells.every((c) => grid.locked[c] && grid.cells[c] && grid.cells[c] !== "#"))
    .map((s) => slotText(grid, s));
  return [title.trim() && `Title: ${title.trim()}`, theme.trim() && `Theme: ${theme.trim()}`, themeEntries.length ? `Theme entries: ${themeEntries.join(", ")}` : ""]
    .filter(Boolean)
    .join("\n");
}

const MODEL = "claude-sonnet-5-5"; // studio-claude forces this for a Plus subscriber
// The engine's fill (see build.mjs for the run that made it), black squares as "#".
const ROWS = ["ADS#FLU", "CANDLES", "EMIRATE", "##PIN##", "APPENDS", "PRESENT", "TOT#LAY"];
const grid: Grid = { width: 7, height: 7, cells: ROWS.join("").split(""), locked: Array(49).fill(false) };
// The theme entries are the constructor's typed (locked) letters, as in the studio.
const THEME = new Set(["CANDLES", "PRESENT"]);
for (const s of slotsOf(grid)) if (THEME.has(slotText(grid, s))) for (const c of s.cells) grid.locked[c] = true;
const context = puzzleContext(grid, "", "A birthday");

const draft = clueOptionsRequest(grid, context, { difficulty: "easy" });
const drafted = await callJson<{ clues: { slot: string; options: string[] }[] }>({ ...draft, model: MODEL });
const byAnswer: Record<string, string[]> = {};
const firstClues: Record<string, string> = {};
for (const s of slotsOf(grid)) {
  const answer = slotText(grid, s);
  const raw = drafted.clues.find((c) => c.slot === s.id)?.options ?? [];
  const ok = vetAlternatives(answer, raw);
  byAnswer[`${s.id} ${answer}`] = ok;
  if (ok[0]) firstClues[s.id] = ok[0];
}
const titled = await callJson<{ titles: unknown[] }>({ ...titlesRequest(grid, context, firstClues), model: MODEL });
const entries = slotsOf(grid).map((s) => slotText(grid, s));
const titles = vetTitles(entries, titled.titles ?? []);

const out = { model: MODEL, context, options: byAnswer, titles, usage };
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "clues.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
