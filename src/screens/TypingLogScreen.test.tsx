// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import "../i18n/i18n";
import { TYPING_LOG_KEY, type RefusalEntry } from "../lib/typingLog";
import { SupportScreen } from "./legal/SupportScreen";
import { TypingLogScreen } from "./TypingLogScreen";

const entry: RefusalEntry = { t: 1, cause: "next", typed: "Y", expected: "T", next: "Y", prev: "S", gapMs: 180, dx: 0.12, dy: 0.46, source: "keys", mode: "solo" };
const show = (path: string) =>
  render(<RouterProvider router={createMemoryRouter([
    { path: "/support", element: <SupportScreen /> },
    { path: "/typing-log", element: <TypingLogScreen /> },
  ], { initialEntries: [path] })} />);

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("typing log page", () => {
  it("is linked from Support only on a device that has a log (the apps have no address bar)", async () => {
    show("/support");
    expect(screen.queryByRole("link", { name: "Typing log" })).toBeNull();
    cleanup();
    localStorage.setItem(TYPING_LOG_KEY, JSON.stringify([entry]));
    show("/support");
    expect((await screen.findByRole("link", { name: "Typing log" })).getAttribute("href")).toBe("/typing-log");
  });

  it("shows the counts and the entries, and Clear empties them", async () => {
    localStorage.setItem(TYPING_LOG_KEY, JSON.stringify([entry, { ...entry, t: 2, cause: "neighbour" }]));
    show("/typing-log");
    expect(screen.getByText("One square early").nextElementSibling?.textContent).toBe("1");
    expect(screen.getByText("Neighbouring key").nextElementSibling?.textContent).toBe("1");
    expect(screen.getAllByRole("row")).toHaveLength(3);
    screen.getByRole("button", { name: "Clear" }).click();
    expect(await screen.findByText(/The last 0 letters/)).toBeTruthy();
    expect(localStorage.getItem(TYPING_LOG_KEY)).toBeNull();
  });
});
