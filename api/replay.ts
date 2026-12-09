/**
 * GET /api/replay?s=<share id>        → the solve as a short silent MP4 (H.264, 1280×720, faststart)
 * GET /api/replay?s=<share id>&poster=1 → its last frame as a JPEG (the og:image beside og:video)
 * GET /api/replay?r=<code>            → the same from a code itself (tests, previews)
 *
 * A share ID (src/lib/replayShare.ts) names a code filed in `replay_shares`
 * and never changes meaning, so either form caches for good.
 *
 * The code (src/lib/replayCode.ts) is the grid's shape and a timeline of what
 * each square showed and which clue the solver was on, never a letter, so the
 * clip shows *how* a daily was solved without giving it away: squares turn
 * blue with a right letter and red with a wrong one (a letter Autocheck
 * refused flashes red, then the square is empty again), the clue being worked
 * on is pale gold, a clock races to the finish time and a bar fills. Nothing is stored:
 * the clip is drawn from the code on request (flat colours straight into RGB
 * buffers, no canvas or fonts) and encoded by ffmpeg, and the response is
 * cached for good at the CDN (the code is the content). The completion screen
 * plays the same URL for the sender first, which also warms that cache before
 * any link preview asks.
 *
 * A code of version 3 is a shared-grid race (Compete, Co-op; encodeRaceReplay
 * in src/lib/replayCode.ts): the same clip with each square in its claimant's
 * colour and a score bar per player in place of the progress bar.
 *
 * iMessage's animated preview is plain `og:video` → an H.264 MP4 (the recipe
 * Andrew's space-race and periodic-table use; api/share.ts writes the tags).
 *
 * Outside the Vite/tsc project like the rest of api/; Node runtime (it runs a
 * binary). vercel.json bundles the ffmpeg binary with this function.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Vercel's Node runtime provides process.env; api/ has no @types/node.
declare const process: { env: Record<string, string | undefined> };

// --- The code (mirror of decodeReplay in src/lib/replayCode.ts) ---

/** 0 emptied · 1 right letter · 2 wrong letter · 3 refused (a red flash) · 4 / 5 now on the Across / Down clue starting at this square. */
export type Kind = 0 | 1 | 2 | 3 | 4 | 5;

export interface Replay {
  width: number;
  height: number;
  blocks: boolean[];
  seconds: number;
  events: { ms: number; cell: number; kind: Kind }[];
}

const MAX_SIDE = 25;
const MAX_SECONDS = 36_000;

export function decodeReplay(code: string): Replay | null {
  if (!/^[A-Za-z0-9_-]{4,3000}$/.test(code)) return null;
  let bytes: Uint8Array;
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
  let at = 0;
  const byte = () => (at < bytes.length ? bytes[at++] : -1);
  const varint = () => {
    let v = 0;
    let scale = 1;
    for (let i = 0; i < 5; i++) {
      const b = byte();
      if (b < 0) return -1;
      v += (b & 0x7f) * scale;
      if (!(b & 0x80)) return v;
      scale *= 128;
    }
    return -1;
  };
  const version = byte();
  if (version !== 2) return null;
  const width = byte();
  const height = byte();
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return null;
  const bits: number[] = [];
  for (let i = 0; i < Math.ceil((width * height) / 8); i++) {
    const b = byte();
    if (b < 0) return null;
    bits.push(b);
  }
  const blocks: boolean[] = [];
  for (let i = 0; i < width * height; i++) blocks.push(!!(bits[i >> 3] & (1 << (i & 7))));
  const seconds = varint();
  if (seconds < 0 || seconds > MAX_SECONDS) return null;
  const step = varint();
  if (step < 1 || step > MAX_SECONDS) return null;
  const events: Replay["events"] = [];
  let tick = 0;
  let cell = 0;
  while (at < bytes.length) {
    const head = varint();
    const delta = varint();
    if (head < 0 || delta < 0) return null;
    const kind = head & 7;
    if (kind > 5) return null;
    tick += head >> 3;
    cell += delta % 2 === 0 ? delta / 2 : -(delta + 1) / 2;
    if (cell < 0 || cell >= width * height || tick * step > seconds * 10 + 10 + step) return null;
    events.push({ ms: tick * step * 100, cell, kind: kind as Kind });
  }
  if (at !== bytes.length) return null;
  return { width, height, blocks, seconds, events };
}

/** A shared-grid race: who claimed each square and when, and the players' colours (mirror of decodeRaceReplay). */
export interface Race {
  race: true;
  width: number;
  height: number;
  blocks: boolean[];
  seconds: number;
  colors: [number, number, number][];
  claims: { ms: number; cell: number; player: number }[];
  /**
   * A friends' race (recorded solves side by side) as its sharer finished it,
   * from the link (raceMoment below): the code itself holds only who reached
   * each square first, and the last of those is nobody's finish. With it the
   * clock runs to the sharer's time and the end frame, which is the still,
   * is the lanes as the race dialog shows them then: a full bar and a time
   * for everyone who had finished, a part bar and a percentage for anyone
   * still solving (Andrew: draw nothing here that is not in the product). A
   * room's shared grid has none: there the squares are the result.
   */
  moment?: RaceMoment;
}

/** Per player in the code's order: finish seconds; the clock when the sharer finished; percent settled then. */
export interface RaceMoment {
  times: number[];
  at: number;
  progress: number[];
}

const MAX_RACE_PLAYERS = 8;

/** The link's `fin=22,25,39&at=22&p=100,88,61` for a race clip: one value per player; null unless all of it is sound. */
export function raceMoment(params: URLSearchParams, players: number): RaceMoment | null {
  const list = (key: string, pattern: RegExp, max: number): number[] | null => {
    const parts = (params.get(key) ?? "").split(",");
    if (parts.length !== players || !parts.every((s) => pattern.test(s))) return null;
    const values = parts.map(Number);
    return values.every((v) => v <= max) ? values : null;
  };
  const times = list("fin", /^[1-9]\d{0,4}$/, MAX_SECONDS);
  const progress = list("p", /^\d{1,3}$/, 100);
  const at = Number(/^[1-9]\d{0,4}$/.test(params.get("at") ?? "") ? params.get("at") : NaN);
  if (!times || !progress || !(at <= MAX_SECONDS)) return null;
  return { times, at, progress };
}

export function decodeRace(code: string): Race | null {
  if (!/^[A-Za-z0-9_-]{4,3000}$/.test(code)) return null;
  let bytes: Uint8Array;
  try {
    const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
    bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
  let at = 0;
  const byte = () => (at < bytes.length ? bytes[at++] : -1);
  const varint = () => {
    let v = 0;
    let scale = 1;
    for (let i = 0; i < 5; i++) {
      const b = byte();
      if (b < 0) return -1;
      v += (b & 0x7f) * scale;
      if (!(b & 0x80)) return v;
      scale *= 128;
    }
    return -1;
  };
  if (byte() !== 3) return null;
  const width = byte();
  const height = byte();
  if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return null;
  const bits: number[] = [];
  for (let i = 0; i < Math.ceil((width * height) / 8); i++) {
    const b = byte();
    if (b < 0) return null;
    bits.push(b);
  }
  const blocks: boolean[] = [];
  for (let i = 0; i < width * height; i++) blocks.push(!!(bits[i >> 3] & (1 << (i & 7))));
  const seconds = varint();
  if (seconds < 0 || seconds > MAX_SECONDS) return null;
  const step = varint();
  if (step < 1 || step > MAX_SECONDS) return null;
  const count = byte();
  if (count < 1 || count > MAX_RACE_PLAYERS) return null;
  const colors: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const r = byte();
    const g = byte();
    const b = byte();
    if (b < 0) return null;
    colors.push([r, g, b]);
  }
  const claims: Race["claims"] = [];
  let tick = 0;
  let cell = 0;
  while (at < bytes.length) {
    const head = varint();
    const delta = varint();
    if (head < 0 || delta < 0) return null;
    const player = head & 7;
    if (player >= count) return null;
    tick += head >> 3;
    cell += delta % 2 === 0 ? delta / 2 : -(delta + 1) / 2;
    if (cell < 0 || cell >= width * height || blocks[cell] || tick * step > seconds * 10 + 10 + step) return null;
    claims.push({ ms: tick * step * 100, cell, player });
  }
  if (claims.length === 0) return null;
  return { race: true, width, height, blocks, seconds, colors, claims };
}

/** Either kind of clip, by the code's version byte. */
export function decodeAny(code: string): Replay | Race | null {
  return decodeReplay(code) ?? decodeRace(code);
}

// --- Drawing ---

export const W = 1280;
export const H = 720;
export const FPS = 24;
/** The solve plays in this long whatever its length, then the finished grid holds. */
const ANIM_S = 4.5;
const HOLD_S = 1.5;
export const FRAME_COUNT = Math.round((ANIM_S + HOLD_S) * FPS);
/** How long (of the clip) a refused letter shows red before the square clears again. */
const FLASH_S = 0.35;

type Rgb = readonly [number, number, number];
const CANVAS: Rgb = [244, 246, 250]; // --color-canvas
const INK: Rgb = [20, 26, 38]; // --color-ink
const WHITE: Rgb = [255, 255, 255];
const BLUE: Rgb = [58, 107, 240]; // --color-brand-500
const RED: Rgb = [239, 68, 68]; // red-500: a wrong letter, as the share block's red squares
const CLUE: Rgb = [253, 239, 196]; // --color-gold-100: the clue being worked on, as in the game
const TRACK: Rgb = [221, 231, 255]; // --color-brand-100

function fillRect(buf: Uint8Array, x: number, y: number, w: number, h: number, [r, g, b]: Rgb): void {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(W, Math.round(x + w));
  const y1 = Math.min(H, Math.round(y + h));
  for (let yy = y0; yy < y1; yy++) {
    let i = (yy * W + x0) * 3;
    for (let xx = x0; xx < x1; xx++) {
      buf[i++] = r;
      buf[i++] = g;
      buf[i++] = b;
    }
  }
}

// Seven-segment digits: segments a b c d e f g.
const SEGMENTS: Record<string, string> = {
  "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg",
};

function drawDigit(buf: Uint8Array, ch: string, x: number, y: number, dw: number, dh: number, t: number, color: Rgb): void {
  const on = SEGMENTS[ch] ?? "";
  const half = dh / 2;
  const seg: Record<string, [number, number, number, number]> = {
    a: [x + t, y, dw - 2 * t, t],
    b: [x + dw - t, y + t, t, half - 1.5 * t],
    c: [x + dw - t, y + half + 0.5 * t, t, half - 1.5 * t],
    d: [x + t, y + dh - t, dw - 2 * t, t],
    e: [x, y + half + 0.5 * t, t, half - 1.5 * t],
    f: [x, y + t, t, half - 1.5 * t],
    g: [x + t, y + half - t / 2, dw - 2 * t, t],
  };
  for (const s of on) fillRect(buf, ...seg[s], color);
}

/** "m:ss", or "mm:ss" from ten minutes. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

interface Layout {
  cell: number;
  gap: number;
  x0: number;
  y0: number;
}

function layoutFor(replay: Pick<Replay, "width" | "height">): Layout {
  const side = Math.max(replay.width, replay.height);
  const gap = side > 11 ? 3 : 4;
  const box = 600;
  const cell = Math.floor((box - gap * (side + 1)) / side);
  const gridW = cell * replay.width + gap * (replay.width + 1);
  const gridH = cell * replay.height + gap * (replay.height + 1);
  return { cell, gap, x0: 90 + Math.floor((box - gridW) / 2), y0: Math.floor((H - gridH) / 2) };
}

/** The squares of the clue that starts at `start` and runs `across` or down: to the first black square or the edge. */
function wordCells(replay: Replay, start: number, across: boolean): number[] {
  const out: number[] = [];
  const w = replay.width;
  let r = Math.floor(start / w);
  let c = start % w;
  while (r < replay.height && c < w && !replay.blocks[r * w + c]) {
    out.push(r * w + c);
    if (across) c++;
    else r++;
  }
  return out;
}

/**
 * Draws every frame into one buffer, calling `emit` with it after each (the
 * same buffer each time: copy or write it before returning). Squares are
 * white when empty, blue with a right letter, red with a wrong one (a refused
 * letter flashes red and the square clears again), and the empty squares of
 * the clue being worked on are pale gold, as the game shows them. The last
 * 1.5 s hold the finished grid. Only squares whose colour changed, the clock
 * and the bar are redrawn per frame.
 */
export async function drawFrames(replay: Replay, emit: (frame: Uint8Array, index: number) => Promise<void> | void, frames = FRAME_COUNT): Promise<void> {
  const buf = new Uint8Array(W * H * 3);
  fillRect(buf, 0, 0, W, H, CANVAS);
  const { cell, gap, x0, y0 } = layoutFor(replay);
  const gridW = cell * replay.width + gap * (replay.width + 1);
  const gridH = cell * replay.height + gap * (replay.height + 1);
  fillRect(buf, x0, y0, gridW, gridH, INK);
  const totalMs = Math.max(1, replay.seconds) * 1000;
  const white: number[] = [];
  for (let i = 0; i < replay.blocks.length; i++) if (!replay.blocks[i]) white.push(i);
  const cellX = (i: number) => x0 + gap + (i % replay.width) * (cell + gap);
  const cellY = (i: number) => y0 + gap + Math.floor(i / replay.width) * (cell + gap);
  for (const i of white) fillRect(buf, cellX(i), cellY(i), cell, cell, WHITE);
  const painted = new Map<number, string>();

  // Each square's letter state (0 empty, 1 right, 2 wrong), refusal flashes, and the clue on screen.
  const state = new Uint8Array(replay.width * replay.height);
  const flashUntil = new Map<number, number>();
  let clue = new Set<number>();
  let next = 0;
  const flashMs = (FLASH_S / ANIM_S) * totalMs;

  // Right panel: the clock above a progress bar.
  const panelX = 760;
  const panelW = 440;
  const barY = 450;

  for (let f = 0; f < frames; f++) {
    const clipS = Math.min(f / FPS, ANIM_S);
    const holding = f / FPS >= ANIM_S;
    const solveMs = holding ? Infinity : (clipS / ANIM_S) * totalMs;
    while (next < replay.events.length && replay.events[next].ms <= solveMs) {
      const e = replay.events[next++];
      if (e.kind <= 2) {
        state[e.cell] = e.kind;
        flashUntil.delete(e.cell);
      } else if (e.kind === 3) flashUntil.set(e.cell, e.ms + flashMs);
      else clue = new Set(wordCells(replay, e.cell, e.kind === 4));
    }
    let right = 0;
    for (const i of white) {
      if (state[i] === 1) right++;
      const flashing = !holding && (flashUntil.get(i) ?? -1) > solveMs;
      const color: Rgb = flashing || state[i] === 2 ? RED : state[i] === 1 ? BLUE : !holding && clue.has(i) ? CLUE : WHITE;
      const key = color.join(",");
      if (painted.get(i) !== key) {
        painted.set(i, key);
        fillRect(buf, cellX(i), cellY(i), cell, cell, color);
      }
    }

    drawClock(buf, clockText((clipS / ANIM_S) * replay.seconds), panelX, panelW, 220);

    // Progress bar: the share of squares holding their right letter.
    const share = white.length ? right / white.length : 1;
    fillRect(buf, panelX + 20, barY, panelW - 40, 22, TRACK);
    fillRect(buf, panelX + 20, barY, (panelW - 40) * share, 22, BLUE);

    await emit(buf, f);
  }
}

/** The clock, centred in the right panel. */
function drawClock(buf: Uint8Array, text: string, panelX: number, panelW: number, y: number): void {
  const dh = 150;
  const dw = 84;
  const t = 18;
  const space = 22;
  const colonW = 30;
  const textW = [...text].reduce((w, ch) => w + (ch === ":" ? colonW : dw) + space, -space);
  let x = panelX + Math.floor((panelW - textW) / 2);
  fillRect(buf, panelX, y - 10, panelW, dh + 20, CANVAS);
  for (const ch of text) {
    if (ch === ":") {
      fillRect(buf, x + (colonW - t) / 2, y + dh * 0.28, t, t, INK);
      fillRect(buf, x + (colonW - t) / 2, y + dh * 0.66, t, t, INK);
      x += colonW + space;
    } else {
      drawDigit(buf, ch, x, y, dw, dh, t, INK);
      x += dw + space;
    }
  }
}

/** A square's fill for a claimant: their colour mixed towards white, as the game tints a claimed square. */
function tint([r, g, b]: Rgb, share = 0.72): Rgb {
  const mix = (v: number) => Math.round(v * share + 255 * (1 - share));
  return [mix(r), mix(g), mix(b)];
}

/**
 * A shared-grid race, frame by frame (as drawFrames): each square takes its
 * claimant's colour when it is claimed, the clock runs to the race's length,
 * and under it each player has a bar of their colour as long as their share
 * of the grid, with their count of squares beside it. Players are in the
 * code's order (the sharer's ranking).
 */
export async function drawRaceFrames(race: Race, emit: (frame: Uint8Array, index: number) => Promise<void> | void, frames = FRAME_COUNT): Promise<void> {
  const buf = new Uint8Array(W * H * 3);
  fillRect(buf, 0, 0, W, H, CANVAS);
  const { cell, gap, x0, y0 } = layoutFor(race);
  const gridW = cell * race.width + gap * (race.width + 1);
  const gridH = cell * race.height + gap * (race.height + 1);
  fillRect(buf, x0, y0, gridW, gridH, INK);
  // A friends' race runs to the moment its sharer finished.
  const moment = race.moment?.times.length === race.colors.length ? race.moment : null;
  const endS = moment ? moment.at : Math.max(1, race.seconds);
  const totalMs = endS * 1000;
  const white: number[] = [];
  for (let i = 0; i < race.blocks.length; i++) if (!race.blocks[i]) white.push(i);
  const cellX = (i: number) => x0 + gap + (i % race.width) * (cell + gap);
  const cellY = (i: number) => y0 + gap + Math.floor(i / race.width) * (cell + gap);
  for (const i of white) fillRect(buf, cellX(i), cellY(i), cell, cell, WHITE);
  const fills = race.colors.map((c) => tint(c));
  const counts = race.colors.map(() => 0);
  let next = 0;

  const panelX = 760;
  const panelW = 440;
  const n = race.colors.length;
  // Up to four players get roomy rows; more are packed closer. The count's
  // digits are taller than the bar and centred on it.
  const roomy = n <= 4;
  const barH = roomy ? 28 : 18;
  const digitH = roomy ? 46 : 30;
  const digitW = roomy ? 26 : 17;
  const digitT = roomy ? 6 : 4;
  const digitGap = roomy ? 8 : 6;
  const pitch = digitH + (roomy ? 22 : 10);
  const rowsH = n * pitch - (pitch - digitH);
  const clockY = Math.max(40, Math.floor((H - (150 + 56 + rowsH)) / 2));
  const rowsY = clockY + 150 + 56;
  const colonW = digitT * 2;
  const textW = (text: string) => [...text].reduce((w, ch) => w + (ch === ":" ? colonW : digitW) + digitGap, -digitGap);
  // The widest thing a row may say: three digits, "100%" on the way, or a finish time.
  const countW = Math.max(3 * digitW + 2 * digitGap, ...(moment ? [textW("100%"), ...moment.times.map((t) => textW(clockText(t)))] : []));
  const barX = panelX + 20;
  const barW = panelW - 40 - countW - 20;

  for (let f = 0; f < frames; f++) {
    const clipS = Math.min(f / FPS, ANIM_S);
    const holding = f / FPS >= ANIM_S;
    const raceMs = holding && !moment ? Infinity : (clipS / ANIM_S) * totalMs;
    const clockS = (clipS / ANIM_S) * endS;
    while (next < race.claims.length && race.claims[next].ms <= raceMs) {
      const c = race.claims[next++];
      counts[c.player]++;
      fillRect(buf, cellX(c.cell), cellY(c.cell), cell, cell, fills[c.player]);
    }
    drawClock(buf, clockText((clipS / ANIM_S) * endS), panelX, panelW, clockY);
    for (let p = 0; p < n; p++) {
      const y = rowsY + p * pitch;
      // A friends' race draws each solver's own lane: whole with their time once they have finished, else how far
      // they have got. The link says where each stood at the end, and the clip gets there at an even pace.
      const done = !!moment && moment.times[p] <= clockS;
      const share = !moment
        ? white.length ? counts[p] / white.length : 0
        : done
          ? 1
          : moment.times[p] <= endS
            ? clockS / moment.times[p]
            : (moment.progress[p] / 100) * (clockS / endS);
      const barY = y + Math.floor((digitH - barH) / 2);
      fillRect(buf, barX, barY, barW, barH, WHITE);
      fillRect(buf, barX, barY, barW * share, barH, race.colors[p]);
      // The count, right-aligned in its own column; once the race is over, a friends' race shows each solver's finish time there.
      const text = !moment ? String(counts[p]) : done ? clockText(moment.times[p]) : `${Math.floor(share * 100)}%`;
      const countX = barX + barW + 20;
      fillRect(buf, countX, y, countW, digitH, CANVAS);
      let tx = countX + countW - textW(text);
      for (const ch of text) {
        if (ch === ":") {
          fillRect(buf, tx + (colonW - digitT) / 2, y + digitH * 0.28, digitT, digitT, INK);
          fillRect(buf, tx + (colonW - digitT) / 2, y + digitH * 0.66, digitT, digitT, INK);
          tx += colonW + digitGap;
        } else if (ch === "%") {
          // Two dots and a stepped stroke between them.
          const d = Math.max(4, Math.round(digitW * 0.3));
          fillRect(buf, tx, y, d, d, INK);
          fillRect(buf, tx + digitW - d, y + digitH - d, d, d, INK);
          const steps = 6;
          for (let k = 0; k < steps; k++) {
            fillRect(buf, tx + digitW - digitT - ((digitW - digitT) * k) / (steps - 1), y + (digitH * k) / steps, digitT, digitH / steps + 1, INK);
          }
          tx += digitW + digitGap;
        } else {
          drawDigit(buf, ch, tx, y, digitW, digitH, digitT, INK);
          tx += digitW + digitGap;
        }
      }
    }
    await emit(buf, f);
  }
}

/** Either clip's frames. */
function drawAny(clip: Replay | Race, emit: (frame: Uint8Array, index: number) => Promise<void> | void): Promise<void> {
  return "race" in clip ? drawRaceFrames(clip, emit) : drawFrames(clip, emit);
}

// --- Encoding ---

/**
 * The ffmpeg binary: FFMPEG_PATH when set, else @ffmpeg-installer's for this
 * platform (vercel.json bundles the linux-x64 one with this function). Looked
 * up on first use, so a missing binary fails a render, not the module.
 */
let ffmpegPath: Promise<string> | null = null;
function ffmpeg(): Promise<string> {
  ffmpegPath ??= process.env.FFMPEG_PATH
    ? Promise.resolve(process.env.FFMPEG_PATH)
    : import("@ffmpeg-installer/ffmpeg").then((m) => ((m as { default?: { path: string }; path?: string }).default ?? (m as { path: string })).path);
  return ffmpegPath;
}

async function run(args: string[], input: (stdin: NodeJS.WritableStream) => Promise<void>): Promise<Buffer> {
  const bin = await ffmpeg();
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    let err = "";
    proc.stdout.on("data", (d: Buffer) => out.push(d));
    proc.stderr.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${code}: ${err}`))));
    input(proc.stdin)
      .then(() => proc.stdin.end())
      .catch(reject);
  });
}

function writeFrame(stdin: NodeJS.WritableStream, frame: Uint8Array): Promise<void> {
  return new Promise((resolve) => {
    if (stdin.write(Buffer.from(frame))) resolve();
    else stdin.once("drain", resolve);
  });
}

const RAW_IN = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "pipe:0"];

/** The clip as MP4 bytes. faststart needs a seekable output, so it goes through a temp file. */
export async function renderVideo(replay: Replay | Race): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "replay-"));
  const file = join(dir, "replay.mp4");
  try {
    await run(
      ["-hide_banner", "-loglevel", "error", ...RAW_IN, "-an", "-c:v", "libx264", "-preset", "veryfast", "-tune", "animation", "-crf", "26", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-y", file],
      (stdin) => drawAny(replay, (frame) => writeFrame(stdin, frame)),
    );
    return await readFile(file);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The finished grid as a JPEG: the poster apps show when they won't play the clip. */
export async function renderPoster(replay: Replay | Race): Promise<Buffer> {
  let last: Uint8Array | null = null;
  await drawAny(replay, (frame, i) => {
    if (i === FRAME_COUNT - 1) last = Uint8Array.from(frame);
  });
  return run(["-hide_banner", "-loglevel", "error", ...RAW_IN, "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe", "pipe:1"], (stdin) =>
    writeFrame(stdin, last!),
  );
}

// --- The endpoint ---

const FOREVER = "public, max-age=31536000, s-maxage=31536000, immutable";

/** A share ID's code from `replay_shares` (public by ID), or null when there is none. */
export async function lookupShare(id: string): Promise<string | null | "unavailable"> {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  try {
    const res = await fetch(`${base}/rest/v1/replay_shares?id=eq.${id}&select=code`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!res.ok) return "unavailable";
    const rows = (await res.json()) as { code?: string }[];
    return rows[0]?.code ?? null;
  } catch {
    return "unavailable";
  }
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const shareId = url.searchParams.get("s");
  let code = url.searchParams.get("r") ?? "";
  if (shareId !== null) {
    const found = await lookupShare(shareId);
    if (found === "unavailable") return new Response("Try again", { status: 503, headers: { "cache-control": "no-store" } });
    if (!found) return new Response("No such replay", { status: 404, headers: { "cache-control": "public, max-age=300" } });
    code = found;
  }
  const replay = decodeAny(code);
  if (!replay) return new Response("Bad replay code", { status: 400, headers: { "cache-control": "public, max-age=3600" } });
  // A friends' race's finish rides on the link, not in the code; one that does not fit the clip is ignored.
  if ("race" in replay) {
    const moment = raceMoment(url.searchParams, replay.colors.length);
    if (moment) replay.moment = moment;
  }
  const poster = url.searchParams.get("poster") === "1";
  try {
    const body = poster ? await renderPoster(replay) : await renderVideo(replay);
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": poster ? "image/jpeg" : "video/mp4",
        "content-length": String(body.length),
        "cache-control": FOREVER,
        "access-control-allow-origin": "*",
      },
    });
  } catch {
    return new Response("Couldn't render the replay", { status: 500, headers: { "cache-control": "no-store" } });
  }
}
