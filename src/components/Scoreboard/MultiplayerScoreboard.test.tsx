// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import "../../i18n/i18n";
import { MultiplayerScoreboard } from "./MultiplayerScoreboard";
import type { Player } from "../../types/game";

const players = [
  { userId: "a", displayName: "Maya", color: "#3b82f6", score: 23 },
  { userId: "b", displayName: "Theo", color: "#ef4444", score: 17 },
] as Player[];

afterEach(cleanup);

describe("MultiplayerScoreboard", () => {
  it("crowns the leader of a finished race", () => {
    render(<MultiplayerScoreboard players={players} totalCells={40} isComplete />);
    expect(screen.getByText("Maya wins!")).toBeTruthy();
    expect(screen.getByText(/🏆/)).toBeTruthy();
  });

  it("crowns nobody in a finished co-op room", () => {
    render(<MultiplayerScoreboard players={players} totalCells={40} isComplete coop />);
    expect(screen.getByText("Solved together!")).toBeTruthy();
    expect(screen.queryByText("Maya wins!")).toBeNull();
    expect(screen.queryByText(/🏆/)).toBeNull();
  });
});
