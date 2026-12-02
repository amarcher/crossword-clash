import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The app's clue bar sits under the board, which is centred in the space above it, so
 * any change in the bar's height moves the board. Its height is fixed (index.css), and
 * a long clue is set smaller instead of growing it (Andrew, 2026-12-01: the board
 * bounced a pixel between one- and two-line clues).
 */
const css = readFileSync(decodeURIComponent(new URL("../../index.css", import.meta.url).pathname), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const topLevel = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? null : css.slice(at, css.indexOf("}", at));
};

describe("the app's clue bar", () => {
  it("has one height, never a minimum its clue can grow past", () => {
    const bar = topLevel(".native-clue-bar");
    expect(bar).toMatch(/[{;]\s*height:/);
    expect(bar).not.toMatch(/min-height/);
    expect(css).not.toMatch(/\n\.native-clue-bar > button \{[^}]*min-height/);
  });

  it("scrolls a clue inside the bar instead of past it", () => {
    expect(topLevel(".native-clue-bar > button > span.line-clamp-2")).toMatch(/max-height:\s*100%/);
  });
});
