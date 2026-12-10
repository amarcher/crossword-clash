// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { CLICK_AFTER_POINTER_MS, PuzzleKeyboard } from "./PuzzleKeyboard";
import { useGridNavigation } from "./useGridNavigation";

afterEach(cleanup);
const actions = () => ({ inputLetter: vi.fn(), deleteLetter: vi.fn(), moveSelection: vi.fn(),
  nextWord: vi.fn(), prevWord: vi.fn(), toggleDirection: vi.fn() });

describe("puzzle keyboard", () => {
  it("takes a finger just off the likely key as that key, and leaves the rest of its neighbours alone", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} likely={["S"]} />);
    const key = (name: string) => ui.getByRole("button", { name });
    // Keys 40 wide, 5 apart, in one row for the test: A at 0, S at 45, D at 90.
    const place = (name: string, left: number) => {
      key(name).getBoundingClientRect = () => ({ left, top: 0, width: 40, height: 50, right: left + 40, bottom: 50, x: left, y: 0, toJSON: () => ({}) });
    };
    place("A", 0); place("S", 45); place("D", 90);
    const touch = (name: string, clientX: number, pointerType = "touch") => {
      const event = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, clientX, clientY: 25 });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      fireEvent(key(name), event);
    };
    touch("D", 95);   // D's edge nearest S: meant S.
    touch("A", 35);   // A's edge nearest S: meant S.
    touch("D", 110);  // The middle of D is D.
    touch("A", 10);   // The far side of A is A.
    touch("D", 95, "mouse"); // A mouse points where it means.
    expect(a.inputLetter.mock.calls).toEqual([["S"], ["S"], ["D"], ["A"], ["D"]]);
    // Typing through a letter already on the grid: it is likely too, and its own key is never taken from it.
    ui.rerender(<PuzzleKeyboard actions={a} likely={["S", "A"]} />);
    place("A", 0); place("S", 45); place("D", 90);
    touch("A", 35);
    touch("D", 95);
    expect(a.inputLetter.mock.calls.slice(-2)).toEqual([["A"], ["S"]]);
    // No likely letter (autocheck off, or a settled square): every key is its own.
    ui.rerender(<PuzzleKeyboard actions={a} />);
    place("A", 0); place("S", 45); place("D", 90);
    touch("D", 95);
    expect(a.inputLetter.mock.lastCall).toEqual(["D"]);
  });
  it("is immediately available without focusing a text input and emits one letter per tap", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} />);
    expect(ui.container.querySelector("input")).toBeNull();
    for (const letter of "CAT") fireEvent.click(ui.getByRole("button", { name: letter }));
    expect(a.inputLetter.mock.calls).toEqual([["C"], ["A"], ["T"]]);
    fireEvent.click(ui.getByRole("button", { name: "Delete letter" }));
    expect(a.deleteLetter).toHaveBeenCalledOnce();
    fireEvent.click(ui.getByRole("button", { name: "Switch Across / Down" }));
    expect(a.toggleDirection).toHaveBeenCalledOnce();
  });
  it("preserves multiplayer's no-delete rule and disables entry behind a sheet", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} allowDelete={false} />);
    expect(ui.queryByRole("button", { name: "Delete letter" })).toBeNull();
    fireEvent.click(ui.getByRole("button", { name: "Next clue" }));
    expect(a.nextWord).toHaveBeenCalledOnce();
    ui.rerender(<PuzzleKeyboard actions={a} disabled />);
    fireEvent.click(ui.getByRole("button", { name: "A" }));
    expect(a.inputLetter).not.toHaveBeenCalled();
  });
  it("types when the finger lands, so overlapping thumbs lose no letter, and never twice for one tap", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} />);
    const key = (name: string) => ui.getByRole("button", { name });
    // Rollover: C down, A down before C lifts. A phone makes no click out of either touch.
    fireEvent.pointerDown(key("C"));
    fireEvent.pointerDown(key("A"));
    fireEvent.pointerUp(key("C"));
    fireEvent.pointerUp(key("A"));
    expect(a.inputLetter.mock.calls).toEqual([["C"], ["A"]]);
    // A lone tap: pointer down, up, then the click the browser adds. One letter.
    fireEvent.pointerDown(key("T"));
    fireEvent.pointerUp(key("T"));
    fireEvent.click(key("T"));
    expect(a.inputLetter.mock.calls).toEqual([["C"], ["A"], ["T"]]);
    // A long hold still ends in that press's click, however late it comes.
    fireEvent.pointerDown(key("S"));
    fireEvent.click(key("S"));
    expect(a.inputLetter).toHaveBeenCalledTimes(4);
    // The same key twice in a row is two letters.
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(key("L"));
      fireEvent.pointerUp(key("L"));
      fireEvent.click(key("L"));
    }
    expect(a.inputLetter).toHaveBeenCalledTimes(6);
    // The action keys press the same way.
    fireEvent.pointerDown(key("Delete letter"));
    fireEvent.pointerUp(key("Delete letter"));
    fireEvent.click(key("Delete letter"));
    expect(a.deleteLetter).toHaveBeenCalledOnce();
  });
  it("still answers a click with no pointer (Enter on a key, a screen reader), also long after an unclicked touch", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} />);
    const c = ui.getByRole("button", { name: "C" });
    fireEvent.click(c);
    expect(a.inputLetter).toHaveBeenCalledTimes(1);
    // A touch whose click never came (rollover), then an activation well after it.
    const down = new Event("pointerdown", { bubbles: true, cancelable: true });
    const up = new Event("pointerup", { bubbles: true });
    Object.defineProperty(up, "timeStamp", { value: 1000 });
    c.dispatchEvent(down);
    c.dispatchEvent(up);
    expect(a.inputLetter).toHaveBeenCalledTimes(2);
    const late = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(late, "timeStamp", { value: 1000 + CLICK_AFTER_POINTER_MS + 1 });
    c.dispatchEvent(late);
    expect(a.inputLetter).toHaveBeenCalledTimes(3);
  });
  it("a touch whose click the phone aims at the key next door is still one letter", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} />);
    const key = (name: string) => ui.getByRole("button", { name });
    const at = (type: string, name: string, timeStamp: number) => {
      const event = type === "click" ? new MouseEvent("click", { bubbles: true }) : new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "timeStamp", { value: timeStamp });
      key(name).dispatchEvent(event);
    };
    // A finger on E near R: the touch is E's, its click arrives on R.
    at("pointerdown", "E", 1000);
    at("pointerup", "E", 1080);
    at("click", "R", 1085);
    expect(a.inputLetter.mock.calls).toEqual([["E"]]);
    // A long hold ends the same way: the click follows the lift, not the landing.
    at("pointerdown", "O", 3000);
    at("pointerup", "O", 3000 + CLICK_AFTER_POINTER_MS + 200);
    at("click", "I", 3000 + CLICK_AFTER_POINTER_MS + 205);
    expect(a.inputLetter.mock.calls).toEqual([["E"], ["O"]]);
    // A click with no touch near it in time (Enter on a key, a screen reader) is a press.
    at("click", "R", 3000 + 3 * CLICK_AFTER_POINTER_MS);
    expect(a.inputLetter.mock.calls).toEqual([["E"], ["O"], ["R"]]);
  });
  it("a disabled keyboard takes no touch, and a right mouse button is no press", () => {
    const a = actions();
    const ui = render(<PuzzleKeyboard actions={a} disabled />);
    fireEvent.pointerDown(ui.getByRole("button", { name: "A" }));
    expect(a.inputLetter).not.toHaveBeenCalled();
    ui.rerender(<PuzzleKeyboard actions={a} />);
    fireEvent.pointerDown(ui.getByRole("button", { name: "A" }), { pointerType: "mouse", button: 2 });
    expect(a.inputLetter).not.toHaveBeenCalled();
  });
  it("supports physical keyboards without stealing shortcuts or input in dialogs", () => {
    const a = actions();
    function Harness() { useGridNavigation(a); return <><button>Control</button><div role="dialog"><button>Dialog control</button></div></>; }
    const ui = render(<Harness />);
    fireEvent.keyDown(window, { key: "A" });
    expect(a.inputLetter).toHaveBeenCalledExactlyOnceWith("A");
    fireEvent.keyDown(window, { key: "a", metaKey: true });
    fireEvent.keyDown(ui.getByText("Dialog control"), { key: "C" });
    fireEvent.keyDown(ui.getByText("Control"), { key: " " });
    expect(a.inputLetter).toHaveBeenCalledOnce();
    expect(a.toggleDirection).not.toHaveBeenCalled();
  });
});
