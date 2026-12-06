// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import "../../i18n/i18n";

const wide = vi.hoisted(() => ({ value: true }));
vi.mock("../../hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => (q.includes("min-width") ? wide.value : false) }));
const acct = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }));
vi.mock("../../contexts/AccountContext", () => ({ useMaybeAccount: () => acct.value }));
vi.mock("../../lib/plus", async (orig) => ({ ...(await orig<typeof import("../../lib/plus")>()), plusEnabled: () => true }));
const free = vi.hoisted(() => ({ value: true }));
vi.mock("../../hooks/useFreeMonth", () => ({ useFreeMonth: () => ({ annual: free.value, monthly: free.value }) }));
const navigate = vi.fn();
vi.mock("../../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
// jsdom has no canvas or SVG layout for lottie: the demo is a stand-in that reports a step.
const demo = vi.hoisted(() => ({ onStep: null as null | ((s: number | null) => void) }));
vi.mock("./StudioDemo", () => ({
  default: ({ label, onStep }: { label: string; onStep?: (s: number | null) => void }) => {
    demo.onStep = onStep ?? null;
    return <div role="img" aria-label={label} />;
  },
}));

const { MakeYourOwn } = await import("./MakeYourOwn");
const { stepAt, STEP_STARTS } = await import("./studioDemoSteps");

beforeEach(() => {
  wide.value = true;
  free.value = true;
  navigate.mockClear();
  acct.value = { available: true, plus: false, openPaywall: vi.fn() };
});
afterEach(cleanup);

describe("MakeYourOwn", () => {
  it("on a wide screen, shows the studio at work beside its steps, lighting the one being played", async () => {
    render(<MakeYourOwn />);
    expect(await screen.findByRole("img", { name: /The studio building a birthday crossword/ })).toBeTruthy();
    const steps = screen.getAllByRole("listitem");
    expect(steps.map((s) => s.textContent)).toEqual([
      "1Type the words that matter",
      "2Lay out the grid around them",
      "3Tap Fill: the rest fills itself",
      "4Pick from AI clue options",
      "5Name it and publish",
    ]);
    expect(steps.some((s) => s.getAttribute("aria-current"))).toBe(false);
    act(() => demo.onStep?.(2));
    expect(screen.getAllByRole("listitem")[2].getAttribute("aria-current")).toBe("step");
    act(() => demo.onStep?.(null));
    expect(screen.getAllByRole("listitem").some((s) => s.getAttribute("aria-current"))).toBe(false);
  });

  it("opens the Plus sheet without Plus, saying the first month is free when it is", () => {
    render(<MakeYourOwn />);
    expect(screen.getByText("Part of Plus · first month free")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Build a crossword" }));
    expect((acct.value as { openPaywall: ReturnType<typeof vi.fn> }).openPaywall).toHaveBeenCalledWith({ placement: "community", feature: "studio", returnTo: "/puzzles" });
    cleanup();
    free.value = false;
    render(<MakeYourOwn />);
    expect(screen.getByText("Part of Plus")).toBeTruthy();
  });

  it("goes straight to the studio for a subscriber, with no Plus note", () => {
    acct.value = { available: true, plus: true, openPaywall: vi.fn() };
    render(<MakeYourOwn />);
    expect(screen.queryByText(/Part of Plus/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Build a crossword" }));
    expect(navigate).toHaveBeenCalledWith("/studio");
  });

  it("is one row below lg, with no animation", () => {
    wide.value = false;
    render(<MakeYourOwn />);
    expect(screen.queryByRole("img")).toBeNull();
    const row = screen.getByTestId("make-your-own");
    expect(row.tagName).toBe("BUTTON");
    expect(row.textContent).toContain("Part of Plus · first month free");
    expect(row.textContent).not.toContain("Your words, then Fill");
    cleanup();
    acct.value = { available: true, plus: true, openPaywall: vi.fn() };
    render(<MakeYourOwn />);
    expect(screen.getByTestId("make-your-own").textContent).toContain("Your words, then Fill");
  });
});

describe("stepAt", () => {
  it("maps the animation's frames to the five steps", () => {
    expect(STEP_STARTS).toEqual([0, 112, 296, 404, 566]);
    expect([0, 111, 112, 295, 296, 403, 404, 565, 566, 729].map(stepAt)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});
