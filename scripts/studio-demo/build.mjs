// The community page's "Make your own crossword" animation (src/assets/studio-demo.json, played
// by src/components/Community/StudioDemo.tsx): the studio's machinery as one looping Lottie,
// drawn as the studio's own desk: the Theme entries card, the title field and toolbar over the
// grid, the Words | Clues panel. Built with the text-to-lottie skill's helpers
// (~/.claude/skills/text-to-lottie on the Studio Mac).
//
// Rebuild:
//   1. fonts (once):  python3 -m venv /tmp/fv && /tmp/fv/bin/pip install fonttools brotli
//                     && /tmp/fv/bin/python scripts/studio-demo/fonts.py
//   2. clues (only to redraft them; costs two API calls):
//                     node --experimental-strip-types --import ./scripts/ts-resolve-hook.mjs scripts/studio-demo/clues.mts
//   3. node scripts/studio-demo/build.mjs
// A timing change in `T` below moves the steps: update STEP_STARTS / REST_FRAME in
// src/components/Community/studioDemoSteps.ts to match.
//
//   1  theme entries   "candles, present" is typed into the Theme entries box
//   2  lay out         the engine's black squares and numbers; the entries land, bold and locked
//   3  heatmap         open squares tint by how many words still fit (the studio's own tints)
//   4  fill            the engine's letters cascade in, brand blue, a few trying a letter first
//   5  clues           Draft 20 clues: the best option is written in, three chips offered, one picked
//   ·  end             Suggest titles fills "Make a Wish"; Publish pulses; a fade and the loop
//
// Everything shown is real (2026-12-05):
//   grid      the engine: SEEDGRID_WORD_LIST=production pnpm seedgrid --seeds "candles,present"
//             --size 7 --no-llm --min-score 60 --seed 15 --reject "…names and abbreviations…"
//   heatmap   that run's review.md levels
//   clues     the studio's own Draft (clueOptionsRequest + vetAlternatives) on claude-sonnet-5-5,
//             title from its Suggest titles (titlesRequest + vetTitles): clues.json beside this script
//   look      the studio's classes: locked letters bold ink, engine letters medium brand-600,
//             cursor gold-400, the selected entry gold-100, heat brand-100 / brand-50,
//             Figtree and Bricolage Grotesque instanced from the app's own variable fonts (fonts.py)
// Step captions stay in the page's HTML (translatable, readable), never in the animation.
//
// Size: every repeated grid letter is one shared precomp (a drawing reused by reference),
// not a copy of its outline per square.
//
// Outputs:
//   src/assets/studio-demo.json                      transparent, for the page
//   scripts/studio-demo/studio-demo-player.json      with a slotted background, for the skill's player (gitignored)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LIB = "/Users/archer/.claude/skills/text-to-lottie/lib";
const { textToShapes } = await import(`${LIB}/text-to-shapes.mjs`);
const { doc, bgLayer, slots, kf, sk, EASE, hexToRgba, fill, stroke, group, rect } = await import(`${LIB}/lottie-kit.mjs`);

const HERE = dirname(fileURLToPath(import.meta.url));
const FONT = (name) => join(HERE, "fonts", `${name}.ttf`);
const F = {
  regular: FONT("Figtree-Regular"),
  medium: FONT("Figtree-Medium"),
  semibold: FONT("Figtree-SemiBold"),
  bold: FONT("Figtree-Bold"),
  display: FONT("Bricolage-Bold"),
};
const CLUES = JSON.parse(readFileSync(join(HERE, "clues.json"), "utf8"));

const FR = 60;
const W = 1200;
const H = 700;

const C = {
  ink: hexToRgba("#141a26"),
  inkSoft: hexToRgba("#3a4252"),
  muted: hexToRgba("#5f6878"),
  subtle: hexToRgba("#8c94a3"),
  line: hexToRgba("#e3e7ee"),
  lineStrong: hexToRgba("#cfd5df"),
  canvas: hexToRgba("#f4f6fa"),
  surface: hexToRgba("#ffffff"),
  sunken: hexToRgba("#eef1f6"),
  brand50: hexToRgba("#eef3ff"),
  brand100: hexToRgba("#dde7ff"),
  brand500: hexToRgba("#3a6bf0"),
  brand600: hexToRgba("#2456e6"),
  brand700: hexToRgba("#1c45c2"),
  brand800: hexToRgba("#173a9e"),
  gold100: hexToRgba("#fdefc4"),
  gold400: hexToRgba("#f5bd2c"),
  white: hexToRgba("#ffffff"),
};

// ---- the puzzle (the engine's run) ----------------------------------------------------------------
const ROWS = ["ADS#FLU", "CANDLES", "EMIRATE", "##PIN##", "APPENDS", "PRESENT", "TOT#LAY"];
const LOCKED_ROWS = new Set([1, 5]); // CANDLES, PRESENT: the constructor's theme entries
const HEAT = ["+..#..+", "SSSSSSS", "+.....+", "##...##", "+.....+", "SSSSSSS", "+..#..+"]; // + 6–19 words, . 20+
const N = 7;
const NUMBERS = {};
{
  let n = 0;
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N; c++) {
      if (ROWS[r][c] === "#") continue;
      const across = (c === 0 || ROWS[r][c - 1] === "#") && c + 1 < N && ROWS[r][c + 1] !== "#";
      const down = (r === 0 || ROWS[r - 1][c] === "#") && r + 1 < N && ROWS[r + 1][c] !== "#";
      if (across || down) NUMBERS[`${r}-${c}`] = ++n;
    }
}
const WORD_COUNT = 20;
const BLOCK_COUNT = ROWS.join("").split("").filter((ch) => ch === "#").length;
const OPTIONS = CLUES.options["7A CANDLES"]; // the studio's three, best first
const TITLE = CLUES.titles[0]; // "Make a Wish"

// The grid: ink shows between white squares, as the studio draws it.
const CELL = 52;
const LINE = 2;
const GRID = N * CELL + (N + 1) * LINE; // 380
const GX = 600;
const GY = 406;
const cellCentre = (r, c) => [GX - GRID / 2 + LINE + CELL / 2 + c * (CELL + LINE), GY - GRID / 2 + LINE + CELL / 2 + r * (CELL + LINE)];

// ---- timeline (frames at 60 fps) ----------------------------------------------------------------------
const T = {
  type: 30, //          "candles, present", 4 frames a character
  layout: 112,
  blocks: 122,
  seeds: 138,
  heat: 196,
  heatOff: 284,
  fill: 296,
  cascade: 306,
  draft: 404,
  tab: 418,
  written: 432,
  chips: 440,
  pick: 506,
  titles: 566,
  title: 580,
  publish: 606,
  fadeOut: 704,
  end: 730,
};

// ---- helpers --------------------------------------------------------------------------------------------
let nextInd = 1;
const ind = () => nextInd++;
const assets = [];

/** Text as shape groups laid out from (x, baseline y), plus its width. */
function words(str, size, color, x, y, font = F.regular, tracking = 0) {
  const r = textToShapes(str, { font, fontSize: size, fill: color, tracking });
  const groups = r.layers.map((g) => {
    const grp = g.shapes[0];
    const [gx, gy] = g.ks.p.k;
    const [ax, ay] = g.ks.a.k;
    grp.it[grp.it.length - 1].p = sk([x + gx - ax, y + gy - ay]);
    return grp;
  });
  return { groups, width: r.width };
}
const widthOf = (str, size, font = F.regular, tracking = 0) => textToShapes(str, { font, fontSize: size, tracking }).width;

/** Break `str` into lines no wider than `max`. */
function wrap(str, size, font, max) {
  const lines = [];
  let line = "";
  for (const w of str.split(" ")) {
    const next = line ? `${line} ${w}` : w;
    if (line && widthOf(next, size, font) > max) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** One character's outline as a shared precomp (asset), centred in a box: drawn once, placed many times. */
const glyphCache = new Map();
function glyphAsset(char, size, color, font) {
  const key = `${char}|${size}|${color.join(",")}|${font}`;
  if (glyphCache.has(key)) return glyphCache.get(key);
  const r = textToShapes(char, { font, fontSize: size, fill: color });
  const g = r.layers[0]?.shapes?.[0];
  const bb = r.glyphs[0]?.bbox;
  const box = Math.ceil(size * 1.4);
  g.it[g.it.length - 1].p = sk([box / 2 - bb.cx, box / 2 - bb.cy]);
  const id = `glyph-${glyphCache.size}`;
  assets.push({ id, layers: [{ ty: 4, ind: 1, nm: char, ip: 0, op: T.end, st: 0, ks: { o: sk(100), r: sk(0), p: sk([0, 0, 0]), a: sk([0, 0, 0]), s: sk([100, 100, 100]) }, shapes: [g] }] });
  const out = { id, box };
  glyphCache.set(key, out);
  return out;
}
/** A placed copy of a shared glyph, its centre at `p`. */
function glyphLayer(name, char, size, color, font, { p, o, s }) {
  const { id, box } = glyphAsset(char, size, color, font);
  return {
    ty: 0,
    ind: ind(),
    nm: name,
    refId: id,
    w: box,
    h: box,
    ip: 0,
    op: T.end,
    st: 0,
    ks: { o: o ?? sk(100), r: sk(0), p: Array.isArray(p) ? sk([...p, 0]) : p, a: sk([box / 2, box / 2, 0]), s: s ?? sk([100, 100, 100]) },
  };
}

const always = () => sk(100);
const appear = (at, { out, dur = 8 } = {}) => {
  const keys = [{ t: at, v: [0], ease: EASE.out }, { t: at + dur, v: [100] }];
  if (out != null) keys.push({ t: out, v: [100], ease: EASE.in }, { t: out + dur, v: [0] });
  return kf(keys);
};
/** Visible from `from` (with a fade) until `to` (a fade out), none before. */
const between = (from, to, dur = 8) =>
  kf([
    { t: from, v: [0], ease: EASE.out },
    { t: from + dur, v: [100] },
    { t: to, v: [100], ease: EASE.in },
    { t: to + dur, v: [0] },
  ]);
const press = (at) =>
  kf([
    { t: at, v: [100, 100, 100], ease: EASE.in },
    { t: at + 5, v: [92, 92, 100], ease: EASE.backOut },
    { t: at + 16, v: [100, 100, 100] },
  ]);
const pop = (at, from = 40) => kf([{ t: at, v: [from, from, 100], ease: EASE.backOut }, { t: at + 14, v: [100, 100, 100] }]);

function layer({ name, shapes, p = [0, 0], o = always(), s = sk([100, 100, 100]), r = sk(0) }) {
  return { ty: 4, ind: ind(), nm: name, ip: 0, op: T.end, st: 0, ks: { o, r, p: Array.isArray(p) ? sk([...p, 0]) : p, a: sk([0, 0, 0]), s }, shapes: shapes.filter(Boolean) };
}
const box = (x, y, w, h, r, fillC, strokeC, strokeW = 2) => group([rect(x + w / 2, y + h / 2, w, h, r), fill(fillC), ...(strokeC ? [stroke(strokeC, strokeW)] : [])]);

/** A four-point sparkle, the studio's AI mark (lucide's Sparkles, simplified). */
const sparkle = (cx, cy, s, color) => ({
  ty: "gr",
  it: [
    { ty: "sh", ks: sk({ c: true, v: [[cx, cy - s], [cx + s * 0.28, cy - s * 0.28], [cx + s, cy], [cx + s * 0.28, cy + s * 0.28], [cx, cy + s], [cx - s * 0.28, cy + s * 0.28], [cx - s, cy], [cx - s * 0.28, cy - s * 0.28]], i: Array(8).fill([0, 0]), o: Array(8).fill([0, 0]) }) },
    fill(color),
    { ty: "tr", p: sk([0, 0]), a: sk([0, 0]), s: sk([100, 100]), r: sk(0), o: sk(100) },
  ],
});
const chevron = (x, y, color, down = true) => ({
  ty: "gr",
  it: [
    { ty: "sh", ks: sk({ c: false, v: down ? [[x - 5, y - 3], [x, y + 2], [x + 5, y - 3]] : [[x - 3, y - 5], [x + 2, y], [x - 3, y + 5]], i: Array(3).fill([0, 0]), o: Array(3).fill([0, 0]) }) },
    stroke(color, 2.2),
    { ty: "tr", p: sk([0, 0]), a: sk([0, 0]), s: sk([100, 100]), r: sk(0), o: sk(100) },
  ],
});

// Layers collect top to bottom (After Effects order: first is topmost).
const fg = []; //    labels, buttons, chips, glyphs over everything
const grid = []; //  grid letters and numbers
const tints = []; // selection, heat
const base = []; //  cards, fields, the grid's squares

// ---- the window ----------------------------------------------------------------------------------------
base.push(layer({ name: "canvas", shapes: [box(0, 0, W, H, 28, C.canvas)] }));

// ---- left: the Theme entries card and the folded cards under it ----------------------------------------
const L = 24;
const LW = 284;
base.unshift(layer({ name: "entries-card", shapes: [box(L, 24, LW, 300, 22, C.surface, C.line)] }));
fg.push(layer({ name: "entries-head", shapes: [...words("THEME ENTRIES", 15, C.subtle, L + 28, 66, F.semibold, 1.6).groups, ...words("The words to build around.", 17, C.inkSoft, L + 28, 102).groups] }));
base.unshift(layer({ name: "entries-box", shapes: [box(L + 24, 124, LW - 48, 76, 14, C.surface, C.lineStrong)] }));
fg.push(layer({ name: "entries-placeholder", o: kf([{ t: T.type - 1, v: [100], ease: EASE.linear }, { t: T.type, v: [0] }]), shapes: words("starfish, devil ray", 19, C.subtle, L + 40, 158).groups }));
{
  const typed = "candles, present";
  let x = L + 40;
  [...typed].forEach((ch, i) => {
    if (ch !== " ") fg.push(layer({ name: `typed-${i}`, o: kf([{ t: T.type + i * 4 - 1, v: [0], ease: EASE.linear }, { t: T.type + i * 4, v: [100] }]), shapes: words(ch, 19, C.ink, x, 158).groups }));
    x += widthOf(ch === " " ? "a b" : ch, 19) - (ch === " " ? widthOf("ab", 19) : 0);
  });
}
base.unshift(layer({ name: "size-select", shapes: [box(L + 24, 220, 92, 52, 14, C.surface, C.lineStrong)] }));
fg.push(layer({ name: "size-label", shapes: [...words("7×7", 19, C.ink, L + 40, 253).groups, chevron(L + 96, 246, C.inkSoft)] }));
fg.push(
  layer({
    name: "layout-button",
    p: [L + 182, 246],
    s: press(T.layout),
    shapes: [...words("Lay out", 19, C.ink, -widthOf("Lay out", 19, F.semibold) / 2, 7, F.semibold).groups, box(-66, -26, 132, 52, 14, C.surface, C.lineStrong)],
  }),
);
[["RULES", 340], ["VERSIONS", 418]].forEach(([label, y]) => {
  base.unshift(layer({ name: `${label}-card`, shapes: [box(L, y, LW, 62, 22, C.surface, C.line)] }));
  fg.push(layer({ name: `${label}-label`, shapes: [chevron(L + 30, y + 31, C.subtle, false), ...words(label, 15, C.subtle, L + 48, y + 37, F.semibold, 1.6).groups] }));
});

// ---- centre: title, toolbar, grid, stats --------------------------------------------------------------
const X0 = 330;
base.unshift(layer({ name: "title-field", shapes: [box(X0, 24, 350, 56, 14, C.surface, C.lineStrong)] }));
fg.push(layer({ name: "title-placeholder", o: kf([{ t: T.title - 1, v: [100], ease: EASE.linear }, { t: T.title, v: [0] }]), shapes: words("Untitled puzzle", 26, C.subtle, X0 + 16, 61, F.display).groups }));
fg.push(layer({ name: "title", o: appear(T.title, { dur: 10 }), shapes: words(TITLE, 26, C.ink, X0 + 16, 61, F.display).groups }));
fg.push(layer({ name: "suggest-titles", p: [X0 + 450, 52], s: press(T.titles), shapes: [sparkle(-74, 0, 9, C.brand700), ...words("Suggest titles", 17, C.brand700, -58, 6, F.semibold).groups] }));

// the toolbar: Fill, Clear fill, Block, Heatmap; Publish under it, and Draft once the grid is full
const TB = 125;
fg.push(
  layer({
    name: "fill-button",
    p: [X0 + 52, TB],
    s: press(T.fill),
    shapes: [sparkle(-22, 0, 8, C.white), ...words("Fill", 18, C.white, -8, 6, F.semibold).groups, box(-52, -25, 104, 50, 14, C.brand600)],
  }),
);
fg.push(layer({ name: "clear-fill", p: [X0 + 184, TB], shapes: [...words("Clear fill", 18, C.ink, -widthOf("Clear fill", 18, F.semibold) / 2, 6, F.semibold).groups, box(-68, -25, 136, 50, 14, C.surface, C.lineStrong)] }));
fg.push(layer({ name: "block", p: [X0 + 302, TB], shapes: words("Block", 18, C.inkSoft, -widthOf("Block", 18, F.semibold) / 2, 6, F.semibold).groups }));
// Heatmap: a sunken pill, brand-tinted while it is on
fg.push(layer({ name: "heatmap-label", p: [X0 + 420, TB], s: press(T.heat), shapes: words("Heatmap", 18, C.ink, -widthOf("Heatmap", 18, F.semibold) / 2, 6, F.semibold).groups }));
base.unshift(layer({ name: "heatmap-pill", p: [X0 + 420, TB], shapes: [box(-66, -25, 132, 50, 14, C.sunken)] }));
tints.push(layer({ name: "heatmap-on", p: [X0 + 420, TB], o: between(T.heat + 4, T.heatOff), shapes: [box(-66, -25, 132, 50, 14, C.brand100)] }));
fg.push(layer({ name: "publish", shapes: [...words("Publish", 18, C.muted, X0 + 34, 180, F.semibold).groups] }));
tints.push(
  layer({
    name: "publish-on",
    o: appear(T.publish),
    s: sk([100, 100, 100]),
    shapes: [box(X0, 156, 112, 38, 12, C.brand50)],
  }),
);
fg.push(
  layer({
    name: "publish-live",
    p: [X0 + 56, 175],
    o: appear(T.publish),
    s: kf([
      { t: T.publish + 6, v: [100, 100, 100], ease: EASE.inOut },
      { t: T.publish + 24, v: [108, 108, 100], ease: EASE.inOut },
      { t: T.publish + 42, v: [100, 100, 100], ease: EASE.inOut },
      { t: T.publish + 60, v: [108, 108, 100], ease: EASE.inOut },
      { t: T.publish + 78, v: [100, 100, 100] },
    ]),
    shapes: [...words("Publish", 18, C.brand700, -22, 5, F.semibold).groups, box(-56, -19, 112, 38, 12, C.brand100)],
  }),
);
fg.push(
  layer({
    name: "draft-button",
    p: [X0 + 444, 175],
    o: between(T.draft - 14, T.titles),
    s: press(T.draft),
    shapes: [sparkle(-62, 0, 7, C.brand700), ...words(`Draft ${WORD_COUNT} clues`, 17, C.brand700, -48, 6, F.semibold).groups, box(-80, -19, 160, 38, 12, C.brand50)],
  }),
);

// the grid: an ink square, white squares on it
base.unshift(layer({ name: "grid-ink", shapes: [box(GX - GRID / 2, GY - GRID / 2, GRID, GRID, 6, C.ink)] }));
for (let r = 0; r < N; r++) {
  for (let c = 0; c < N; c++) {
    const black = ROWS[r][c] === "#";
    const at = T.blocks + (r + c) * 2;
    // a square is white until Lay out turns it black
    base.unshift(
      layer({
        name: `square-${r}${c}`,
        p: cellCentre(r, c),
        o: black ? kf([{ t: at, v: [100], ease: EASE.in }, { t: at + 6, v: [0] }]) : always(),
        s: black ? kf([{ t: at, v: [100, 100, 100], ease: EASE.in }, { t: at + 6, v: [100, 0, 100] }]) : sk([100, 100, 100]),
        shapes: [box(-CELL / 2, -CELL / 2, CELL, CELL, 0, C.surface)],
      }),
    );
  }
}
// clue numbers arrive with the layout, since the black squares decide them
for (const [key, no] of Object.entries(NUMBERS)) {
  const [r, c] = key.split("-").map(Number);
  const [x, y] = cellCentre(r, c);
  grid.push(layer({ name: `number-${no}`, o: appear(T.blocks + 16 + (r + c)), shapes: words(String(no), 13, C.inkSoft, x - CELL / 2 + 4, y - CELL / 2 + 14, F.semibold).groups }));
}
// before Lay out, the empty grid is numbered as the studio numbers it: the top row 1–7,
// then the first column's other squares 8–13
const EMPTY_NUMBERS = [...Array.from({ length: N }, (_, c) => [0, c, c + 1]), ...Array.from({ length: N - 1 }, (_, i) => [i + 1, 0, N + i + 1])];
for (const [r, c, no] of EMPTY_NUMBERS) {
  const [x, y] = cellCentre(r, c);
  grid.push(layer({ name: `pre-number-${no}`, o: kf([{ t: T.blocks - 2, v: [100], ease: EASE.in }, { t: T.blocks + 4, v: [0] }]), shapes: words(String(no), 13, C.inkSoft, x - CELL / 2 + 4, y - CELL / 2 + 14, F.semibold).groups }));
}

// the selection: 7 Across (CANDLES) from the layout on, cursor on its first square
tints.push(layer({ name: "selected-entry", p: [cellCentre(1, 3)[0], cellCentre(1, 3)[1]], o: appear(T.seeds), shapes: [box(-(N * CELL + (N - 1) * LINE) / 2, -CELL / 2, N * CELL + (N - 1) * LINE, CELL, 0, C.gold100)] }));
tints.unshift(layer({ name: "cursor", p: cellCentre(1, 0), o: appear(T.seeds), shapes: [box(-CELL / 2, -CELL / 2, CELL, CELL, 0, C.gold400)] }));

// the heatmap: the review's real levels, on the open squares outside the selection
for (let r = 0; r < N; r++) {
  for (let c = 0; c < N; c++) {
    const level = HEAT[r][c];
    if ((level !== "+" && level !== ".") || r === 1) continue;
    tints.push(layer({ name: `heat-${r}${c}`, p: cellCentre(r, c), o: between(T.heat + 8 + (r + c) * 2, T.heatOff + (r + c)), shapes: [box(-CELL / 2, -CELL / 2, CELL, CELL, 0, level === "+" ? C.brand100 : C.brand50)] }));
  }
}

// letters: the theme entries are typed (bold ink, locked); the engine's fill is medium brand-600
const TRIES = { "0-1": "O", "2-2": "A", "2-5": "L", "4-3": "O", "6-5": "E", "0-5": "A" };
let order = 0;
for (let r = 0; r < N; r++) {
  for (let c = 0; c < N; c++) {
    const ch = ROWS[r][c];
    if (ch === "#") continue;
    const p = cellCentre(r, c);
    const centre = [p[0], p[1] + 3];
    if (LOCKED_ROWS.has(r)) {
      const at = T.seeds + c * 3 + (r === 5 ? 10 : 0);
      grid.push(
        glyphLayer(`seed-${r}${c}`, ch, 30, C.ink, F.bold, {
          p: kf([{ t: at, v: [centre[0], centre[1] - 20, 0], ease: EASE.expoOut }, { t: at + 16, v: [...centre, 0] }]),
          o: appear(at, { dur: 4 }),
          s: pop(at, 70),
        }),
      );
      continue;
    }
    const at = T.cascade + order++ * 2 + ((r * 7 + c) % 3);
    const tryLetter = TRIES[`${r}-${c}`];
    const settle = tryLetter ? at + 12 : at;
    if (tryLetter) grid.push(glyphLayer(`try-${r}${c}`, tryLetter, 30, C.subtle, F.medium, { p: centre, o: between(at, settle - 4, 3) }));
    grid.push(glyphLayer(`fill-${r}${c}`, ch, 30, C.brand600, F.medium, { p: centre, o: appear(settle, { dur: 4 }), s: pop(settle) }));
  }
}

// stats under the grid
fg.push(layer({ name: "stats-empty", o: kf([{ t: T.blocks - 1, v: [100], ease: EASE.linear }, { t: T.blocks, v: [0] }]), shapes: words("14 words · 0 blocks", 17, C.muted, GX - GRID / 2, GY + GRID / 2 + 38).groups }));
fg.push(layer({ name: "stats", o: appear(T.blocks), shapes: words(`${WORD_COUNT} words · ${BLOCK_COUNT} blocks`, 17, C.muted, GX - GRID / 2, GY + GRID / 2 + 38).groups }));

// ---- right: Words | Clues ---------------------------------------------------------------------------------
const R = 892;
const RW = 284;
base.unshift(layer({ name: "tabs", shapes: [box(R, 24, RW, 56, 16, C.sunken)] }));
tints.push(
  layer({
    name: "tab-pill",
    p: kf([{ t: T.tab, v: [R + 4 + 68, 52, 0], ease: EASE.standard }, { t: T.tab + 14, v: [R + RW - 4 - 68, 52, 0] }]),
    shapes: [box(-68, -24, 136, 48, 12, C.surface)],
  }),
);
fg.push(layer({ name: "tab-words", shapes: words("Words", 18, C.ink, R + 72 - widthOf("Words", 18, F.semibold) / 2, 58, F.semibold).groups }));
fg.push(layer({ name: "tab-clues", shapes: words("Clues", 18, C.ink, R + RW - 72 - widthOf("Clues", 18, F.semibold) / 2, 58, F.semibold).groups }));
base.unshift(layer({ name: "side-card", shapes: [box(R, 96, RW, 580, 22, C.surface, C.line)] }));

// the entry heading: 1 Across before the layout, 7 Across after (the cursor's entry)
const PX = R + 24;
fg.push(layer({ name: "head-1a", o: kf([{ t: T.seeds - 1, v: [100], ease: EASE.linear }, { t: T.seeds, v: [0] }]), shapes: [...words("1 Across", 24, C.ink, PX, 140, F.display).groups, ...words("· · · · · · ·", 18, C.subtle, PX + 130, 138, F.bold).groups] }));
fg.push(layer({ name: "head-7a", o: appear(T.seeds), shapes: [...words("7 Across", 24, C.ink, PX, 140, F.display).groups, ...words("CANDLES", 16, C.inkSoft, PX + 140, 138, F.semibold, 2).groups] }));
// Words tab body: the theme entry is locked, so its list stands aside
base.unshift(layer({ name: "words-box", o: kf([{ t: T.tab, v: [100], ease: EASE.in }, { t: T.tab + 8, v: [0] }]), shapes: [box(PX, 168, RW - 48, 480, 14, C.surface, C.line)] }));
fg.push(layer({ name: "words-looking", o: kf([{ t: T.seeds - 1, v: [100], ease: EASE.linear }, { t: T.seeds, v: [0] }]), shapes: words("Looking for options…", 17, C.muted, PX + 18, 202).groups }));
fg.push(layer({ name: "words-locked", o: between(T.seeds + 6, T.tab), shapes: [...words("Your theme entry.", 17, C.muted, PX + 18, 202).groups, ...words("Fill builds around it.", 17, C.muted, PX + 18, 226).groups] }));

// Clues tab body: the clue field with the written clue, and the AI's options as chips
const CLUE_W = RW - 48;
fg.push(layer({ name: "clue-label", o: appear(T.tab + 8), shapes: words("Clue", 15, C.subtle, PX, 190, F.semibold, 1).groups }));
base.unshift(layer({ name: "clue-field", o: appear(T.tab + 8), shapes: [box(PX, 202, CLUE_W, 84, 14, C.surface, C.lineStrong)] }));
const clueText = (text, name, o) => layer({ name, o, shapes: wrap(text, 17, F.regular, CLUE_W - 28).flatMap((ln, i) => words(ln, 17, C.ink, PX + 14, 234 + i * 24).groups) });
fg.push(clueText(OPTIONS[0], "clue-first", between(T.written, T.pick + 4, 6)));
fg.push(clueText(OPTIONS[1], "clue-picked", appear(T.pick + 4, { dur: 6 })));
fg.push(layer({ name: "options-label", o: appear(T.chips - 4), shapes: [sparkle(PX + 7, 318, 7, C.brand700), ...words("AI options", 15, C.subtle, PX + 20, 323, F.semibold, 1).groups] }));
{
  let y = 340;
  OPTIONS.forEach((text, i) => {
    const lines = wrap(text, 16, F.regular, CLUE_W - 32);
    const h = 18 + lines.length * 22;
    const at = T.chips + i * 8;
    const chosenFrom = i === 0 ? T.written : T.pick;
    const chosenTo = i === 0 ? T.pick : T.end;
    const chipShapes = (color, font, bg) => [...lines.flatMap((ln, k) => words(ln, 16, color, 16, 25 + k * 22, font).groups), box(0, 0, CLUE_W, h, h / 2 > 22 ? 22 : h / 2, bg)];
    fg.push(layer({ name: `chip-${i}`, p: kf([{ t: at, v: [PX + 10, y, 0], ease: EASE.expoOut }, { t: at + 18, v: [PX, y, 0] }]), o: appear(at), s: i === 1 ? press(T.pick) : sk([100, 100, 100]), shapes: chipShapes(C.brand700, F.regular, C.brand50) }));
    if (i < 2) fg.unshift(layer({ name: `chip-${i}-chosen`, p: [PX, y], o: between(Math.max(at, chosenFrom), chosenTo, 6), shapes: chipShapes(C.brand800, F.semibold, C.brand100) }));
    y += h + 10;
  });
}

// ---- assemble: the scene is a precomp, so the whole thing fades in and out to loop --------------------------
const sceneLayers = [...fg, ...grid, ...tints, ...base].map((l) => ({ ...l, op: T.end }));
const scene = { id: "scene", layers: sceneLayers };
const sceneLayer = {
  ty: 0,
  ind: 1000,
  nm: "scene",
  refId: "scene",
  w: W,
  h: H,
  ip: 0,
  op: T.end,
  st: 0,
  ks: {
    o: kf([{ t: 0, v: [0], ease: EASE.out }, { t: 12, v: [100] }, { t: T.fadeOut, v: [100], ease: EASE.in }, { t: T.end - 4, v: [0] }]),
    r: sk(0),
    p: sk([W / 2, H / 2, 0]),
    a: sk([W / 2, H / 2, 0]),
    s: sk([100, 100, 100]),
  },
};

function build({ transparent }) {
  const ls = transparent ? [sceneLayer] : [sceneLayer, { ...bgLayer(W, H, { sid: "bgColor", op: T.end }), ind: 1001 }];
  return {
    ...doc({ w: W, h: H, fr: FR, op: T.end, name: "Make your own crossword", ...(transparent ? {} : { slots: slots({ bgColor: C.white }) }), layers: ls }),
    assets: [scene, ...assets],
  };
}

// Coordinates to a tenth of a pixel, colours and easing handles (0–1) to a thousandth: invisible
// at this scale, while the font converter writes fifteen decimals.
const compact = (d) =>
  JSON.stringify(d, (_, v) => {
    if (typeof v !== "number" || Number.isInteger(v)) return v;
    return Math.abs(v) <= 1.5 ? Math.round(v * 1000) / 1000 : Math.round(v * 10) / 10;
  });
const appDoc = build({ transparent: true });
const playerDoc = build({ transparent: false });
writeFileSync(join(HERE, "../../src/assets/studio-demo.json"), compact(appDoc));
writeFileSync(join(HERE, "studio-demo-player.json"), compact(playerDoc));
console.log(`built ${W}x${H}, ${T.end} frames (${(T.end / FR).toFixed(1)} s), ${sceneLayers.length} layers, ${assets.length} shared glyphs, ${(compact(appDoc).length / 1024).toFixed(0)} KB`);
