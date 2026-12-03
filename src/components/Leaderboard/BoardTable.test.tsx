// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import "../../i18n/i18n";
import { BoardTable } from "./BoardTable";
import type { RankedDailyEntry } from "../../lib/dailyLeaderboard";

const rows = [
  { rank: 1, userId: "ann", displayName: "ann", seconds: 108, mode: "race" },
  { rank: 2, userId: "me", displayName: "archer", seconds: 192, mode: "solo" },
  { rank: 3, userId: "bo", displayName: "bo", seconds: 240, mode: "solo" },
] as RankedDailyEntry[];

afterEach(cleanup);

describe("BoardTable", () => {
  it("is rank, name and time, with no action on any row (Andrew, 2026-12-03)", () => {
    render(<BoardTable rows={rows} userId="me" />);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.getAllByRole("row").slice(1).map((r) => r.textContent)).toEqual(["1annLive race1:48", "2archerYou3:12", "3bo4:00"]);
    // The viewer's row is marked.
    expect(screen.getByText("You").closest("tr")?.className).toContain("bg-brand-50");
  });
});
