// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { holdScrollAtTop, takeHeldScroll } from "./pageScroll";

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});

describe("holdScrollAtTop", () => {
  it("shifts the root up by the scroll, scrolls to the top, and releases the shift", () => {
    const root = document.createElement("div");
    Object.defineProperty(window, "scrollY", { value: 640, configurable: true });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const release = holdScrollAtTop(root);
    expect(root.style.translate).toBe("0 -640px");
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: "instant" });
    release();
    expect(root.style.translate).toBe("");
  });

  it("keeps the offset under the history entry's key, for Back, once", () => {
    window.history.replaceState({ key: "menu1", idx: 0 }, "");
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    holdScrollAtTop(document.createElement("div"));
    expect(takeHeldScroll("menu1")).toBe(300);
    expect(takeHeldScroll("menu1")).toBeUndefined();
  });

  it("files the app's first page, which has no history state, under the router's \"default\" key", () => {
    window.history.replaceState(null, "");
    Object.defineProperty(window, "scrollY", { value: 600, configurable: true });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    holdScrollAtTop(document.createElement("div"));
    expect(takeHeldScroll("default")).toBe(600);
  });

  it("does nothing on a page at the top", () => {
    const root = document.createElement("div");
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    holdScrollAtTop(root)();
    expect(root.style.translate).toBe("");
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
