// @vitest-environment jsdom
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PinnedAction } from "./PinnedAction";

// jsdom lays nothing out, so each test says, per button label, the width its content
// needs and the width the button gets. A label not listed fits exactly.
let widths: Record<string, { need: number; has: number }> = {};
const size = (el: HTMLElement) => widths[(el.textContent ?? "").trim()] ?? { need: 100, has: 100 };
Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
  configurable: true,
  get(this: HTMLElement) {
    return this.tagName === "BUTTON" ? size(this).need : 0;
  },
});
Object.defineProperty(HTMLElement.prototype, "clientWidth", {
  configurable: true,
  get(this: HTMLElement) {
    return this.tagName === "BUTTON" ? size(this).has : 0;
  },
});

afterEach(() => {
  cleanup();
  widths = {};
});
// jsdom defines both on Element: drop the stand-ins for any later file in this worker.
afterAll(() => {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  delete proto.scrollWidth;
  delete proto.clientWidth;
});

const watch = (short: boolean, block: boolean) => (
  <button type="button" data-block={block || undefined}>
    {short ? "Watch" : "Watch solves"}
  </button>
);

function fitOf() {
  render(
    <PinnedAction pin secondary={watch}>
      <button type="button">Play</button>
    </PinnedAction>,
  );
  return screen.getByTestId("pinned-action").querySelector("[data-fit]")!.getAttribute("data-fit");
}

describe("PinnedAction with a secondary button", () => {
  it("puts Watch solves left of Play in one row when both labels fit and Play is the wider", () => {
    widths = { "Watch solves": { need: 120, has: 120 }, Play: { need: 40, has: 200 } };
    expect(fitOf()).toBe("full");
    const row = screen.getByTestId("pinned-action").querySelector("[data-fit]")!;
    expect([...row.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Watch solves", "Play"]);
  });

  it("falls back to the short label when the full one would run past its button", () => {
    widths = { "Watch solves": { need: 120, has: 80 }, Watch: { need: 50, has: 50 }, Play: { need: 40, has: 200 } };
    expect(fitOf()).toBe("short");
    expect(screen.getByRole("button", { name: "Watch" })).toBeTruthy();
  });

  it("falls back to the short label when Play would be narrower than Watch solves", () => {
    widths = { "Watch solves": { need: 120, has: 120 }, Watch: { need: 50, has: 50 }, Play: { need: 40, has: 90 } };
    expect(fitOf()).toBe("short");
  });

  it("stacks the two buttons, full width, when even the short label would not fit", () => {
    widths = { "Watch solves": { need: 120, has: 80 }, Watch: { need: 50, has: 40 }, Play: { need: 40, has: 200 } };
    expect(fitOf()).toBe("stack");
    expect(screen.getByRole("button", { name: "Watch solves" }).getAttribute("data-block")).toBe("true");
  });

  it("shows the secondary alone, full width, when there is no action beside it", () => {
    render(<PinnedAction pin secondary={watch}>{null}</PinnedAction>);
    expect(screen.getByRole("button", { name: "Watch solves" }).getAttribute("data-block")).toBe("true");
  });

  it("renders nothing with neither", () => {
    const { container } = render(<PinnedAction pin>{null}</PinnedAction>);
    expect(container.innerHTML).toBe("");
  });
});
