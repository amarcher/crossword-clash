import { describe, expect, it, vi } from "vitest";
import { briefLabel, briefReady, clashWith, fetchThemeIdeas, groupByLength, IDEAS_COUNT, selectionVerdict, themeIdeasRequest, vetIdeas } from "./themeIdeas";

describe("theme ideas", () => {
  it("asks for a long list that is both things at once, sized to the grid, without what was offered", () => {
    const req = themeIdeasRequest({ kind: "mashup", a: " Football ", b: "Music" }, 15, { exclude: ["TOUCHDOWNUNDER"] });
    expect(req.prompt).toContain('a mashup of "Football" and "Music"');
    expect(req.prompt).toContain(`Propose ${IDEAS_COUNT} candidate theme answers for a 15×15`);
    expect(req.prompt).toContain("7–15 letters");
    expect(req.prompt).toContain("TOUCHDOWNUNDER");
    expect(req.schema).toMatchObject({ required: ["ideas"] });
    const one = themeIdeasRequest({ kind: "theme", theme: "Things that fly" }, 11);
    expect(one.prompt).toContain('Theme: "Things that fly"');
    expect(one.prompt).not.toContain("Already offered");
  });

  it("says when a brief is ready and what the puzzle's theme note is", () => {
    expect(briefReady({ kind: "mashup", a: "Football", b: "" })).toBe(false);
    expect(briefReady({ kind: "mashup", a: "Football", b: "Music" })).toBe(true);
    expect(briefReady({ kind: "theme", theme: " " })).toBe(false);
    expect(briefLabel({ kind: "mashup", a: "Football ", b: " Music" })).toBe("Football × Music");
  });

  it("keeps answers that fit the grid, each once, never one already offered", () => {
    const raw = [
      { answer: "Touchdown  Under", why: "touchdown + Down Under" },
      { answer: "touchdown under", why: "again" },
      { answer: "Goal Post Malone", why: "goal post + Post Malone" },
      { answer: "Punt", why: "too short" },
      { answer: "Quarterback Sneak Preview", why: "too long" },
      { answer: "Kickoff Spring", why: "offered before" },
      { why: "no answer" },
      "junk",
    ];
    const ideas = vetIdeas(raw, 15, ["KICKOFFSPRING"]);
    expect(ideas.map((i) => i.answer)).toEqual(["TOUCHDOWNUNDER", "GOALPOSTMALONE"]);
    expect(ideas[0].display).toBe("Touchdown Under");
    expect(vetIdeas("nope", 15)).toEqual([]);
  });

  it("fetches through the caller and vets the reply", async () => {
    const call = vi.fn(async () => ({ ideas: [{ answer: "Blitzkrieg Bop", why: "blitz + the Ramones" }] }));
    const ideas = await fetchThemeIdeas(call as never, { kind: "mashup", a: "Football", b: "Music" }, 15, ["TOUCHDOWNUNDER"]);
    expect(ideas).toEqual([{ answer: "BLITZKRIEGBOP", display: "Blitzkrieg Bop", why: "blitz + the Ramones" }]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("groups by length, longest first", () => {
    const groups = groupByLength([{ answer: "KICKOFFSPRING" }, { answer: "TOUCHDOWNUNDER" }, { answer: "BLITZKRIEGBOP" }, { answer: "GOALPOSTMALONE" }]);
    expect(groups.map((g) => [g.length, g.ideas.map((i) => i.answer)])).toEqual([
      [14, ["TOUCHDOWNUNDER", "GOALPOSTMALONE"]],
      [13, ["KICKOFFSPRING", "BLITZKRIEGBOP"]],
    ]);
  });

  it("names the picked answer a candidate repeats a word of", () => {
    expect(clashWith("FIRSTDOWNBEAT", ["TOUCHDOWNUNDER"])).toEqual({ other: "TOUCHDOWNUNDER", run: "DOWN" });
    expect(clashWith("GOALPOSTMALONE", ["TOUCHDOWNUNDER"])).toBeNull();
    expect(clashWith("TOUCHDOWNUNDER", ["TOUCHDOWNUNDER"])).toBeNull();
  });

  it("judges a selection in a constructor's words", () => {
    expect(selectionVerdict([], 15)).toEqual({ ok: false, note: "" });
    expect(selectionVerdict(["TOUCHDOWNUNDER", "GOALPOSTMALONE", "KICKOFFSPRING", "BLITZKRIEGBOP"], 15)).toEqual({ ok: true, note: "Two 14s mirror each other, two 13s mirror each other." });
    expect(selectionVerdict(["candles", "present"], 7).ok).toBe(true);
    const lone = selectionVerdict(["TOUCHDOWNUNDER", "KICKOFFSPRING"], 15);
    expect(lone.ok).toBe(false);
    expect(lone.note).toContain("TOUCHDOWNUNDER (14) and KICKOFFSPRING (13) each need a partner");
    expect(selectionVerdict(["TOUCHDOWNUNDER", "GOALPOSTMALONE", "KICKOFFSPRING"], 15)).toEqual({ ok: true, note: "Two 14s mirror each other, KICKOFFSPRING (13) sits in the middle row." });
    expect(selectionVerdict(["SNOWANGEL", "SNOWGLOBE"], 11).note).toContain("share SNOW");
  });
});
