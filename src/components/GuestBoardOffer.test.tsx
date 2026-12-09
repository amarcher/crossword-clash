// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "../i18n/i18n";
import { guestOfferKind, guestRank, isStreakMilestone } from "../lib/guestOffer";

const track = vi.hoisted(() => vi.fn());
vi.mock("../lib/analytics", () => ({ track }));
const auth = vi.hoisted(() => ({ providers: ["apple", "google"] as string[], enabled: { apple: true, google: true } }));
vi.mock("../lib/account", async (orig) => ({
  ...(await orig<typeof import("../lib/account")>()),
  availableProviders: () => auth.providers,
  fetchEnabledProviders: async () => auth.enabled,
}));
const account = vi.hoisted(() => ({ value: null as null | { available: boolean; signIn: ReturnType<typeof vi.fn> } }));
vi.mock("../contexts/AccountContext", () => ({ useMaybeAccount: () => account.value }));

const { GuestBoardOffer } = await import("./GuestBoardOffer");

beforeEach(() => {
  track.mockReset();
  auth.providers = ["apple", "google"];
  account.value = { available: true, signIn: vi.fn().mockResolvedValue("signed-in") };
});
afterEach(cleanup);

describe("guestOffer", () => {
  it("leads with the streak only on its milestone days", () => {
    expect([1, 2, 3, 4, 7, 14, 30, 31].filter(isStreakMilestone)).toEqual([3, 7, 14, 30]);
    expect(guestOfferKind(undefined)).toBe("rank");
    expect(guestOfferKind(7)).toBe("streak");
  });

  it("ranks a time among the rows read, and admits it cannot past a full page", () => {
    const rows = [60, 90, 120].map((seconds, i) => ({ userId: `u${i}`, displayName: "x", mode: "solo" as const, seconds }));
    expect(guestRank(rows, 100, 50)).toBe(3);
    expect(guestRank(rows, 30, 50)).toBe(1);
    expect(guestRank(rows, 500, 3)).toBeNull();
    expect(guestRank(rows, 100, 3)).toBe(3);
  });
});

describe("GuestBoardOffer", () => {
  it("names the rank over both sign-in buttons, stacked, with nothing to dismiss", async () => {
    render(<GuestBoardOffer rank={3} streak={1} placement="finish" returnTo="/" />);
    expect(screen.getByRole("heading", { name: "Your #3 isn't on the leaderboard yet" })).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Continue with Apple", "Continue with Google"]);
    expect(buttons.every((b) => b.className.includes("w-full"))).toBe(true);
    expect(track).toHaveBeenCalledWith("guest_offer_shown", { placement: "finish", kind: "rank" });
    await waitFor(() => expect((buttons[1] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(buttons[1]);
    expect(account.value!.signIn).toHaveBeenCalledWith("google", { placement: "finish-rank", returnTo: "/" });
  });

  it("says only that the time is not on the board while the rank is unknown", () => {
    render(<GuestBoardOffer rank={null} placement="board" />);
    expect(screen.getByRole("heading", { name: "Your time isn't on the leaderboard yet" })).toBeTruthy();
  });

  it("leads with the streak on a milestone day and names the rank in its line", () => {
    render(<GuestBoardOffer rank={2} streak={3} placement="finish" />);
    expect(screen.getByRole("heading", { name: "Your 3-day streak lives on this device only" })).toBeTruthy();
    expect(screen.getByText("Sign in to keep it, and to put your time on the leaderboard at #2.")).toBeTruthy();
    expect(screen.getByTestId("guest-offer").dataset.kind).toBe("streak");
    expect(track).toHaveBeenCalledWith("guest_offer_shown", { placement: "finish", kind: "streak" });
  });

  it("shows only the providers the device has, and says so when a sign-in is refused", async () => {
    auth.providers = ["google"];
    account.value!.signIn.mockRejectedValue(new Error("developer text"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    render(<GuestBoardOffer rank={1} placement="finish" />);
    const only = screen.getByRole("button") as HTMLButtonElement;
    expect(only.textContent).toBe("Continue with Google");
    await waitFor(() => expect(only.disabled).toBe(false));
    fireEvent.click(only);
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't sign in. Try again.");
    expect(only.disabled).toBe(false);
    warn.mockRestore();
  });

  it("draws nothing, and records nothing, where no account can be offered", () => {
    account.value = { available: false, signIn: vi.fn() };
    const { container } = render(<GuestBoardOffer rank={1} placement="finish" />);
    expect(container.innerHTML).toBe("");
    account.value = null;
    render(<GuestBoardOffer rank={1} placement="finish" />);
    expect(screen.queryByTestId("guest-offer")).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });
});
