// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Presence } from "./Presence";

// jsdom has no Web Animations API; a test that needs it installs a stand-in.
function animate(list: () => unknown[]) {
  Object.defineProperty(HTMLElement.prototype, "getAnimations", { value: list, configurable: true });
}
afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
});

const view = (open: boolean) => <Presence>{open && <p>panel</p>}</Presence>;

describe("Presence", () => {
  it("lets go at once where nothing animates out (jsdom has no Web Animations)", () => {
    const { rerender } = render(view(true));
    expect(screen.getByText("panel").parentElement?.getAttribute("data-presence")).toBe("open");
    rerender(view(false));
    expect(screen.queryByText("panel")).toBeNull();
  });

  it("keeps the last child, closed and inert, until its exit animation has finished", async () => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const exit = { animationName: "ov-dialog-out", finished };
    const spinner = { animationName: "spin", finished: new Promise(() => {}) };
    animate(() => [exit, spinner]);

    const { rerender } = render(view(true));
    rerender(view(false));
    const wrapper = screen.getByText("panel").parentElement!;
    expect(wrapper.getAttribute("data-presence")).toBe("closed");
    expect(wrapper.hasAttribute("inert")).toBe(true);

    await act(async () => {
      finish();
      await finished;
    });
    expect(screen.queryByText("panel")).toBeNull();
  });

  it("comes back open when the child returns during its exit", () => {
    animate(() => [{ animationName: "ov-fade-out", finished: new Promise(() => {}) }]);
    const { rerender } = render(view(true));
    rerender(view(false));
    rerender(view(true));
    expect(screen.getByText("panel").parentElement?.getAttribute("data-presence")).toBe("open");
  });
});
