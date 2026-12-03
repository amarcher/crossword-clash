// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router";
import "../../i18n/i18n";
import { navigateWithTransition } from "../../lib/transitionNavigate";
import type { BoardSlot } from "../../lib/dailyLeaderboard";
import { BoardTabs } from "./BoardTabs";

vi.mock("../../lib/transitionNavigate", () => ({ navigateWithTransition: vi.fn() }));
const navigateSpy = vi.mocked(navigateWithTransition);

afterEach(cleanup);

function Tabs() {
  const { slot } = useParams();
  const location = useLocation();
  return (
    <>
      <BoardTabs active={(slot ?? "mini") as BoardSlot} day={null} />
      <p>now {location.pathname}</p>
    </>
  );
}

it("a phone gets a tab per daily, the shown one marked, a past day carried across", () => {
  render(<BoardTabs active="midi" day="2026-11-10" />, { wrapper: MemoryRouter });
  const tabs = screen.getAllByRole("link");
  expect(tabs.map((a) => a.textContent)).toEqual(["Mini", "Midi", "Large"]);
  expect(tabs.map((a) => a.getAttribute("href"))).toEqual(["/daily/leaderboard?day=2026-11-10", "/daily/leaderboard/midi?day=2026-11-10", "/daily/leaderboard/large?day=2026-11-10"]);
  expect(tabs.map((a) => a.getAttribute("aria-current"))).toEqual([null, "page", null]);
});

it("in the apps, a tab to the left slides back and one to the right forward", async () => {
  const directions: (string | undefined)[] = [];
  navigateSpy.mockImplementation(async (navigate, to, options, direction) => {
    directions.push(direction);
    await navigate(to, options);
  });
  render(
    <MemoryRouter initialEntries={["/daily/leaderboard/large"]}>
      <Routes>
        <Route path="/daily/leaderboard/:slot?" element={<Tabs />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("link", { name: "Midi" }));
  await screen.findByText("now /daily/leaderboard/midi");
  fireEvent.click(screen.getByRole("link", { name: "Large" }));
  await screen.findByText("now /daily/leaderboard/large");
  fireEvent.click(screen.getByRole("link", { name: "Mini" }));
  await screen.findByText("now /daily/leaderboard");
  fireEvent.click(screen.getByRole("link", { name: "Large" }));
  await screen.findByText("now /daily/leaderboard/large");
  expect(directions).toEqual(["back", "forward", "back", "forward"]);
});

it("shows nothing when there is only one board to show", () => {
  const { container } = render(<BoardTabs active="mini" day={null} slots={["mini"]} />, { wrapper: MemoryRouter });
  expect(container.firstChild).toBeNull();
});
