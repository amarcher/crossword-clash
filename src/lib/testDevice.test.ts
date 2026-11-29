// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { isTestDevice, noteTestFlag } from "./testDevice";

beforeEach(() => localStorage.clear());

describe("test device", () => {
  it("is marked by ?test=1 and stays marked", () => {
    expect(isTestDevice()).toBe(false);
    noteTestFlag("?test=1");
    expect(isTestDevice()).toBe(true);
    noteTestFlag("?code=ABC123");
    expect(isTestDevice()).toBe(true);
  });

  it("is cleared by ?test=0", () => {
    noteTestFlag("?test=1");
    noteTestFlag("?x=1&test=0");
    expect(isTestDevice()).toBe(false);
  });

  it("ignores other values", () => {
    noteTestFlag("?test=yes");
    expect(isTestDevice()).toBe(false);
  });
});
