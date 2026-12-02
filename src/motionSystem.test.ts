// The motion and elevation system holds (Andrew, 2026-12-02; CLAUDE.md "Motion and elevation"):
// overlays use the named layers and the elevation shadows, scrims come from ov-scrim, and the
// retired one-off animations stay retired. A new file picking its own numbers fails here.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Every component and screen, as text (Vite reads them for the test).
const modules = import.meta.glob(["./**/*.tsx", "!./**/*.test.tsx"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const files = Object.entries(modules).map(([path, text]) => ({ path, text }));
const css = readFileSync(decodeURIComponent(new URL("./index.css", import.meta.url).pathname), "utf8");

function offenders(pattern: RegExp): string[] {
  return files.flatMap(({ path, text }) => (pattern.test(text) ? [path] : []));
}

describe("the motion and elevation system", () => {
  it("reads the components", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("floats overlays on the named layers, never a number in brackets", () => {
    expect(offenders(/\bz-\[\d+\]/)).toEqual([]);
  });

  it("uses the elevation shadows, never Tailwind's stock ones", () => {
    expect(offenders(/\bshadow-(?:sm|md|lg|xl|2xl)\b/)).toEqual([]);
  });

  it("draws every modal's shade with ov-scrim, not a tint of its own", () => {
    expect(offenders(/\bbg-black\/\d+|\bbg-(?:stage|ink)\/\d+[^"`]*\bbackdrop-blur/)).toEqual([]);
  });

  it("keeps the one-off animations retired", () => {
    expect(offenders(/\b(?:lf-pop-in|lf-fade-in|modal-enter|consent-enter|trophy-pulse|cta-primary)\b/)).toEqual([]);
    expect(css).not.toMatch(/@keyframes (?:lf-pop-in|lf-fade-in|modal-enter|consent-enter|trophy-pulse|cta-primary-glow)\b/);
  });

  it("defines the tokens and layers the components lean on", () => {
    for (const token of ["--dur-fast", "--dur-base", "--dur-slow", "--ease-enter", "--ease-exit", "--shadow-popover", "--shadow-overlay", "--color-scrim"]) {
      expect(css).toContain(token);
    }
    for (const layer of ["z-route-dialog", "z-dialog", "z-alert", "z-popover", "z-toast"]) expect(css).toContain(`@utility ${layer}`);
  });
});
