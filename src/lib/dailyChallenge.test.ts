import { describe, it, expect } from "vitest";
import { bonusPath, buildDailyLink, buildPuzzleLink, dailyPath, isDailyDay, parseDailyChallenge, parseDailyRoute, parseRaceLink, puzzleRefPath } from "./dailyChallenge";

describe("buildDailyLink", () => {
  it("builds the short date link with the ghost time and name", () => {
    expect(buildDailyLink("https://crosswordclash.com", { day: "2026-10-20", slot: "mini", seconds: 102, name: "Archer" })).toBe(
      "https://crosswordclash.com/daily/2026-10-20/mini?beat=102&by=Archer",
    );
  });

  it("drops the query when there is no time and no name, and trims a trailing slash", () => {
    expect(buildDailyLink("https://crosswordclash.com/", { day: "2026-10-20", slot: "large" })).toBe(
      "https://crosswordclash.com/daily/2026-10-20/large",
    );
  });

  it("floors fractional seconds, clamps negatives and collapses the name's whitespace", () => {
    expect(buildDailyLink("https://x.test", { day: "2026-10-20", slot: "midi", seconds: 61.9, name: "  A   B " })).toBe(
      "https://x.test/daily/2026-10-20/midi?beat=61&by=A+B",
    );
    expect(buildDailyLink("https://x.test", { day: "2026-10-20", slot: "midi", seconds: -4 })).toContain("beat=0");
  });

  it("omits a blank name", () => {
    expect(buildDailyLink("https://x.test", { day: "2026-10-20", slot: "mini", seconds: 9, name: "   " })).toBe(
      "https://x.test/daily/2026-10-20/mini?beat=9",
    );
  });
});

describe("parseDailyRoute", () => {
  it("accepts a calendar day and a known slot", () => {
    expect(parseDailyRoute("2026-10-20", "mini")).toEqual({ day: "2026-10-20", slot: "mini" });
    expect(parseDailyRoute("2026-10-20", "large")).toEqual({ day: "2026-10-20", slot: "large" });
  });

  it("refuses anything else", () => {
    expect(parseDailyRoute("leaderboard", "mini")).toBeNull();
    expect(parseDailyRoute("2026-10-20", "huge")).toBeNull();
    expect(parseDailyRoute(undefined, undefined)).toBeNull();
    expect(isDailyDay("2026-1-2")).toBe(false);
    expect(dailyPath("2026-10-20", "midi")).toBe("/daily/2026-10-20/midi");
  });
});

describe("parseDailyChallenge", () => {
  it("reads the ghost time and name", () => {
    expect(parseDailyChallenge("?beat=102&by=Archer", "A friend")).toEqual({ name: "Archer", seconds: 102 });
    expect(parseDailyChallenge("beat=0&by=Sam", "A friend")).toEqual({ name: "Sam", seconds: 0 });
  });

  it("carries the sender's replay share ID when the link has one", () => {
    expect(parseDailyChallenge("?beat=612&by=Andrew&r=E0Gqr8Iw09i", "A friend")).toEqual({ name: "Andrew", seconds: 612, replay: "E0Gqr8Iw09i" });
    expect(parseDailyChallenge("?beat=612&by=Andrew&r=nope", "A friend")).toEqual({ name: "Andrew", seconds: 612 });
  });

  it("falls back to the given name when `by` is missing or blank", () => {
    expect(parseDailyChallenge("?beat=30", "A friend")).toEqual({ name: "A friend", seconds: 30 });
    expect(parseDailyChallenge("?beat=30&by=%20", "A friend")).toEqual({ name: "A friend", seconds: 30 });
  });

  it("is null without a usable time, so a plain daily link is not a challenge", () => {
    expect(parseDailyChallenge("", "A friend")).toBeNull();
    expect(parseDailyChallenge("?by=Archer", "A friend")).toBeNull();
    expect(parseDailyChallenge("?beat=fast", "A friend")).toBeNull();
    expect(parseDailyChallenge("?beat=-3", "A friend")).toBeNull();
    expect(parseDailyChallenge("?beat=1.5", "A friend")).toBeNull();
  });
});

describe("a Daily Plus finish's link", () => {
  it("names the day and carries the time, the solver and the replay, never the puzzle", () => {
    const url = buildPuzzleLink("https://crosswordclash.com", { bonusDay: "2026-11-18" }, { seconds: 102, name: "Archer", replay: "yESHp2hxuzp" });
    expect(url).toBe("https://crosswordclash.com/bonus/2026-11-18?beat=102&by=Archer&r=yESHp2hxuzp");
    expect(parseDailyChallenge(new URL(url).search, "A friend")).toEqual({ name: "Archer", seconds: 102, replay: "yESHp2hxuzp" });
    expect(bonusPath("2026-11-18")).toBe("/bonus/2026-11-18");
    expect(puzzleRefPath({ bonusDay: "2026-11-18" })).toBe("/bonus/2026-11-18");
    // Without a filed replay the link still names the day and the time.
    expect(buildPuzzleLink("https://x.test", { bonusDay: "2026-11-18" }, { seconds: 102, replay: "nope" })).toBe("https://x.test/bonus/2026-11-18?beat=102");
  });
});

describe("a shared race's link", () => {
  it("carries the clip and how many are in it, and is read back as a race", () => {
    const url = buildPuzzleLink("https://crosswordclash.com", { day: "2026-11-17", slot: "mini" }, { replay: "yESHp2hxuzp", race: 2 });
    expect(url).toBe("https://crosswordclash.com/daily/2026-11-17/mini?r=yESHp2hxuzp&race=2");
    expect(parseRaceLink(new URL(url).search)).toEqual({ id: "yESHp2hxuzp", names: [], times: [] });
    const named = buildPuzzleLink("https://crosswordclash.com", { day: "2026-11-17", slot: "mini" }, { replay: "yESHp2hxuzp", race: 2, who: ["minna", "archer"] });
    expect(named).toBe("https://crosswordclash.com/daily/2026-11-17/mini?r=yESHp2hxuzp&race=2&who=minna%2Carcher");
    expect(parseRaceLink(new URL(named).search)).toEqual({ id: "yESHp2hxuzp", names: ["minna", "archer"], times: [] });
    // Everyone named, or nobody.
    expect(buildPuzzleLink("https://x.test", { day: "2026-11-17", slot: "mini" }, { replay: "yESHp2hxuzp", race: 3, who: ["minna", "archer"] })).toBe("https://x.test/daily/2026-11-17/mini?r=yESHp2hxuzp&race=3");
  });

  it("leaves the count off without a clip, and reads an older link by its clip alone", () => {
    expect(buildPuzzleLink("https://x.test", { shortId: "ab12cd34" }, { race: 2 })).toBe("https://x.test/puzzles/ab12cd34");
    // A friends' race carries the moment its sharer finished, for the clip's end frame: a time and a progress for everyone, or nothing.
    const mini = { day: "2026-12-09", slot: "mini" } as const;
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 3, moment: { times: [22, 25, 39], at: 22, progress: [100, 88, 61] } })).toBe("https://x.test/daily/2026-12-09/mini?r=yESHp2hxuzp&race=3&fin=22%2C25%2C39&at=22&p=100%2C88%2C61");
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 3, moment: { times: [22, 25], at: 22, progress: [100, 88, 61] } })).toBe("https://x.test/daily/2026-12-09/mini?r=yESHp2hxuzp&race=3");
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 2, moment: { times: [22, 0], at: 22, progress: [100, 50] } })).toBe("https://x.test/daily/2026-12-09/mini?r=yESHp2hxuzp&race=2");
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 2, moment: { times: [22, 25], at: 22, progress: [100, 101] } })).toBe("https://x.test/daily/2026-12-09/mini?r=yESHp2hxuzp&race=2");
    expect(buildPuzzleLink("https://x.test", mini, { race: 2, moment: { times: [22, 25], at: 22, progress: [100, 50] } })).toBe("https://x.test/daily/2026-12-09/mini");
    // Read back, the finish times ride with the names; a broken list is no times.
    expect(parseRaceLink("?r=yESHp2hxuzp&race=3&who=a1b,c2d,e3f&fin=22%2C25%2C39&at=22&p=100%2C88%2C61")).toEqual({ id: "yESHp2hxuzp", names: ["a1b", "c2d", "e3f"], times: [22, 25, 39], pace: { at: 22, progress: [100, 88, 61] } });
    expect(parseRaceLink("?r=yESHp2hxuzp&race=3&fin=22,25,39&at=22&p=100,88")).toEqual({ id: "yESHp2hxuzp", names: [], times: [22, 25, 39] });
    expect(parseRaceLink("?r=yESHp2hxuzp&race=2&fin=22,x")?.times).toEqual([]);
    // The steps ID goes out only beside the moment, and is read back only beside the times.
    const stepped = buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 2, moment: { times: [22, 25], at: 22, progress: [100, 50] }, steps: "abcDEF_-123" });
    expect(stepped).toContain("&pc=abcDEF_-123");
    expect(parseRaceLink(new URL(stepped).search)?.steps).toBe("abcDEF_-123");
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 2, steps: "abcDEF_-123" })).not.toContain("pc=");
    expect(buildPuzzleLink("https://x.test", mini, { replay: "yESHp2hxuzp", race: 2, moment: { times: [22, 25], at: 22, progress: [100, 50] }, steps: "short" })).not.toContain("pc=");
    expect(parseRaceLink("?r=yESHp2hxuzp&race=2&pc=abcDEF_-123")?.steps).toBeUndefined();
    expect(parseRaceLink("?r=yESHp2hxuzp")).toEqual({ id: "yESHp2hxuzp", names: [], times: [] });
  });

  it("is not a challenge link, or a link without a clip", () => {
    expect(parseRaceLink("?beat=102&by=Archer&r=yESHp2hxuzp")).toBeNull();
    expect(parseRaceLink("?r=nope")).toBeNull();
    expect(parseRaceLink("")).toBeNull();
  });
});
