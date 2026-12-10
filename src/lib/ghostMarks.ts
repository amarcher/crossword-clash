import type { CSSProperties } from "react";

/**
 * Where each other solver's mark sits in a square (Andrew, 2026-12-09: "All
 * solves" drew one bottom-right corner for whoever was listed first, so a
 * square three people had filled showed one of them). A solver keeps one
 * place on every square: the three free corners first (the clue number has
 * the top left), then the middles of the edges, for up to seven others.
 */
const CORNER = "max(6px, 30cqi)";
const PIP = "max(4px, 16cqi)";
const MIDDLE = `calc(50% - ${PIP} / 2)`;
const SLOTS: readonly CSSProperties[] = [
  { right: 0, bottom: 0, width: CORNER, height: CORNER, clipPath: "polygon(100% 0, 100% 100%, 0 100%)" },
  { left: 0, bottom: 0, width: CORNER, height: CORNER, clipPath: "polygon(0 0, 0 100%, 100% 100%)" },
  { right: 0, top: 0, width: CORNER, height: CORNER, clipPath: "polygon(0 0, 100% 0, 100% 100%)" },
  { left: MIDDLE, bottom: 0, width: PIP, height: PIP },
  { right: 0, top: MIDDLE, width: PIP, height: PIP },
  { left: 0, top: MIDDLE, width: PIP, height: PIP },
  { left: MIDDLE, top: 0, width: PIP, height: PIP },
];

/** How many solvers have a place of their own; any beyond share the last. */
export const GHOST_SLOTS = SLOTS.length;

/** The mark's box for the solver in place `slot`. */
export function ghostMarkStyle(slot: number): CSSProperties {
  return SLOTS[Math.min(Math.max(0, slot), SLOTS.length - 1)];
}

/** One square's marks as the grid's tint value: each place's colour, "" where that solver has not filled it. */
export function joinGhostColors(colors: readonly (string | null | undefined)[]): string {
  return colors.map((c) => c ?? "").join("|");
}

/** A tint value's marks: [place, colour] for each solver who has the square. A plain colour is the first place. */
export function splitGhostColors(value: string): [number, string][] {
  return value
    .split("|")
    .map((color, slot): [number, string] => [slot, color])
    .filter(([, color]) => color !== "");
}
