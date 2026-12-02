// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "../../i18n/i18n";

const card = { day: "2026-11-13", title: "Grounds for Arrest", theme: "Coffee", author: "Crossword Clash", width: 3, height: 3, blocks: "#........", identity: "abc" };
const bonus = vi.hoisted(() => ({ fetchBonusCard: vi.fn(), loadBonusPuzzle: vi.fn() }));
vi.mock("../../lib/bonus", async (orig) => ({ ...(await orig<typeof import("../../lib/bonus")>()), ...bonus }));
const account = vi.hoisted(() => ({ value: { available: true, plus: false, openPaywall: vi.fn() } }));
vi.mock("../../contexts/AccountContext", () => ({ useMaybeAccount: () => account.value }));
const game = vi.hoisted(() => ({ handleSoloPuzzleLoaded: vi.fn(async () => true), setSoloTheme: vi.fn() }));
vi.mock("../../contexts/GameContext", () => ({ useGame: () => game }));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("../../hooks/useTransitionNavigate", () => ({ useTransitionNavigate: () => navigate }));
vi.mock("../../hooks/useSolveHistory", () => ({ useBestTimes: () => ({}) }));
vi.mock("../../lib/plus", async (orig) => ({ ...(await orig<typeof import("../../lib/plus")>()), plusEnabled: () => true }));
vi.mock("../../lib/analytics", () => ({ track: vi.fn() }));

const { BonusCard, forgetBonusCard } = await import("./BonusCard");

beforeEach(() => {
  bonus.fetchBonusCard.mockResolvedValue(card);
  bonus.loadBonusPuzzle.mockReset();
  navigate.mockClear();
  forgetBonusCard();
});
afterEach(cleanup);

describe("BonusCard", () => {
  it("shows today's bonus to everyone, and a free player gets the pitch instead of the puzzle", async () => {
    render(<BonusCard />, { wrapper: MemoryRouter });
    expect(await screen.findByText("Grounds for Arrest")).toBeTruthy();
    // The dailies' size line, the clues counted from the shape (3 across, 3 down).
    expect(screen.getByText("3×3 · 6 clues")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unlock with Plus" }));
    expect(account.value.openPaywall).toHaveBeenCalledWith({ placement: "bonus", feature: "bonus" });
    expect(bonus.loadBonusPuzzle).not.toHaveBeenCalled();
  });

  it("wears the dailies' card frame, so the wide menu sizes it like them (index.css)", async () => {
    render(<BonusCard />, { wrapper: MemoryRouter });
    await screen.findByText("Grounds for Arrest");
    // A day without a drawing: the plain card, the grid in the thumbnail's box.
    fireEvent.error(document.querySelector("img[data-art]")!);
    const card = screen.getByRole("region", { name: "Daily Plus" });
    expect(card.hasAttribute("data-menu-card")).toBe(true);
    for (const part of ["head", "body", "text", "title", "thumb", "actions", "foot"]) expect(card.querySelectorAll(`[data-card-${part}]`)).toHaveLength(1);
    expect(card.querySelector("[data-card-title]")!.textContent).toBe("Grounds for Arrest");
    // The thumbnail first in its box: the layout sizes the box's first child.
    expect(card.querySelector("[data-card-thumb] > :first-child")!.className).toContain("grid");
  });

  it("loads and plays it for Plus", async () => {
    account.value = { ...account.value, plus: true };
    const puzzle = { title: "Grounds for Arrest", origin: "bonus" };
    bonus.loadBonusPuzzle.mockResolvedValue(puzzle);
    render(<BonusCard />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/solo/play"));
    expect(bonus.loadBonusPuzzle).toHaveBeenCalledWith("2026-11-13");
    expect(game.handleSoloPuzzleLoaded).toHaveBeenCalledWith(puzzle);
    expect(game.setSoloTheme).toHaveBeenCalledWith("Coffee");
  });

  it("keeps the drawing's place while it loads, fades it in, and falls back to the plain card without one", async () => {
    const { container } = render(<BonusCard />, { wrapper: MemoryRouter });
    // Before the card arrives, a placeholder of its size holds its place.
    expect(screen.getByRole("region", { name: "Daily Plus" }).getAttribute("aria-busy")).toBe("true");
    await screen.findByText("Grounds for Arrest");
    const art = container.querySelector("img[data-art]") as HTMLImageElement;
    expect(art.getAttribute("src")).toBe("/plus-art/2026-11-13.webp");
    expect(art.getAttribute("alt")).toBe("");
    // Loading: the drawing's box and the stamp under the title are already laid out, the drawing invisible.
    const has = (cls: string) => container.querySelector(`div.${cls}`) !== null;
    expect(art.className).toContain("w-28");
    expect(art.className).toContain("opacity-0");
    expect(has("w-11")).toBe(true);
    expect(has("w-20")).toBe(false);
    fireEvent.load(art);
    expect(art.className).not.toContain("opacity-0");
    expect(has("w-11")).toBe(true);
    fireEvent.error(art);
    expect(art.className).toBe("hidden");
    expect(has("w-20")).toBe(true);
    expect(has("w-11")).toBe(false);
  });

  it("says so when the bonus can't be loaded, and renders nothing on a day without one", async () => {
    bonus.loadBonusPuzzle.mockResolvedValue(null);
    const { unmount } = render(<BonusCard />, { wrapper: MemoryRouter });
    fireEvent.click(await screen.findByRole("button", { name: "Play" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    unmount();
    bonus.fetchBonusCard.mockResolvedValue(null);
    const { container } = render(<BonusCard />, { wrapper: MemoryRouter });
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});
