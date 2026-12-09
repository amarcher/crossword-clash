// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../i18n/i18n";
import { PlusUsage } from "./PlusUsage";

const usage = vi.hoisted(() => ({ fetchPlusUsage: vi.fn() }));
vi.mock("../../lib/studioUsage", async (orig) => ({ ...(await orig<typeof import("../../lib/studioUsage")>()), fetchPlusUsage: usage.fetchPlusUsage }));

const month = "2026-12-01";
afterEach(cleanup);

describe("PlusUsage", () => {
  it("says nothing while both caps are far away", async () => {
    usage.fetchPlusUsage.mockResolvedValue({ drafts: { used: 79, limit: 100, month }, hostMinutes: { used: 0, limit: 180, month } });
    const { container } = render(<PlusUsage userId="u1" />);
    await waitFor(() => expect(usage.fetchPlusUsage).toHaveBeenCalledWith("u1"));
    expect(container.innerHTML).toBe("");
  });

  it("shows only the feature that is close to its cap, with a meter", async () => {
    usage.fetchPlusUsage.mockResolvedValue({ drafts: { used: 12, limit: 100, month }, hostMinutes: { used: 190, limit: 180, month } });
    render(<PlusUsage userId="u1" />);
    const meter = await screen.findByRole("meter", { name: "AI host minutes" });
    expect(meter.getAttribute("aria-valuenow")).toBe("180");
    expect(screen.getByText("180 of 180")).toBeTruthy();
    expect(screen.queryByRole("meter", { name: "AI drafts in the studio" })).toBeNull();
    expect(screen.getByText("Resets on the 1st of each month.")).toBeTruthy();
  });
});
