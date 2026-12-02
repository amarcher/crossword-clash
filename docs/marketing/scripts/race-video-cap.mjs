// The race video's captures: racing three friends' finished solves of the Nov 13 midi
// on a phone, from the daily's page through the finish, then The race replayed.
import { mkdirSync, rmSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { open } from "../../../scripts/store-shots/cap.mjs";
import { feed, stageRace, stageBoard, synthSolve } from "../../../scripts/store-shots/stage.mjs";
const ST = process.env.ST;
const DAY = "2026-11-13", URL = process.env.DRIVE_URL || "http://localhost:5311";
const p = feed(DAY, "midi");
// Two clue lines name a brand or a product; the video shows neutral wording (the grid is unchanged).
const CLUES = { "12. Lego kit, e.g.": "12. Matching group", "22. Big British dictionary, for short": "22. Wordsmith's reference, for short" };
const OWN = 248, FRIENDS = [["maya", 231], ["theo", 263], ["priya", 312]];
for (const d of ["pick", "solve", "race"]) { rmSync(join(ST, "frames", d), { recursive: true, force: true }); mkdirSync(join(ST, "frames", d), { recursive: true }); }
const count = { pick: 0, solve: 0, race: 0 };
const s = await open(URL, "plus", "iphone", join(ST, "raw"), { day: DAY });
const snap = async (dir, hold = 1) => {
  const first = join(ST, "frames", dir, String(++count[dir]).padStart(4, "0") + ".jpg");
  await s.page.screenshot({ path: first, type: "jpeg", quality: 92 });
  for (let k = 1; k < hold; k++) copyFileSync(first, join(ST, "frames", dir, String(++count[dir]).padStart(4, "0") + ".jpg"));
};
try {
  await s.page.route(`**/daily-puzzles/midi/${DAY}.json`, async (route) => {
    const res = await route.fetch(); const j = await res.json();
    for (const k of ["across", "down"]) j.puzzle.clues[k] = j.puzzle.clues[k].map((c) => CLUES[c] ?? c);
    await route.fulfill({ response: res, json: j });
  });
  await s.page.route("**/rest/v1/profiles*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replaceAll("shots_plus", "archer") });
  });
  // The test account solved this puzzle once; the video races it fresh.
  await s.page.route("**/rest/v1/solves*", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const res = await route.fetch(); const rows = await res.json();
    await route.fulfill({ response: res, json: Array.isArray(rows) ? rows.filter((r) => r.title !== p.title) : rows });
  });
  await stageRace(s.page, p, { own: OWN, friends: FRIENDS });
  await stageBoard(s.page, { selfId: s.userId, times: [231, 248, 263, 312, 345, 402, 471, 536], selfRank: 2 });
  await s.go(`/daily/${DAY}/midi`, 3000);
  await snap("pick", 30);
  await s.tap(s.page.getByRole("button", { name: "Play", exact: true }));
  await s.page.waitForTimeout(900); await snap("pick", 24);
  await s.tap(s.page.getByTestId("start-ask-race"));
  await s.page.waitForTimeout(900); await snap("pick", 20);
  for (const name of ["maya", "theo", "priya"]) { await s.tap(s.page.getByRole("checkbox", { name: new RegExp(name) })); await s.page.waitForTimeout(350); await snap("pick", 12); }
  // From here only scripted time passes, so the finish lands on the staged time.
  await s.page.clock.pauseAt(new Date(`${DAY}T10:31:00`));
  await s.tap(s.page.getByRole("button", { name: "Race 3 solves" }));
  for (let k = 0; k < 4; k++) { await s.page.waitForTimeout(150); await snap("pick", 6); await s.page.clock.runFor(1000); }
  await s.page.waitForTimeout(500);
  const white = [...p.grid.keys()].filter((i) => p.grid[i] !== ".");
  const nth = new Map(white.map((i, n) => [i, n]));
  const cells = s.page.locator('[role="gridcell"]:not([aria-hidden])');
  const mine = synthSolve(p, 977, OWN - 1).events; // the steps after each letter add about a second
  let clock = 0;
  await snap("solve");
  for (const [ms, i] of mine) {
    // The raced solves move on the racer's clock: step it to this letter, in pieces under a minute.
    let gap = ms - clock;
    while (gap > 0) { const stepMs = Math.min(gap, 2500); await s.page.clock.runFor(stepMs); gap -= stepMs; if (gap > 0) await snap("solve"); }
    clock = ms;
    await s.tap(cells.nth(nth.get(i)));
    await s.tap(s.page.getByRole("button", { name: p.grid[i], exact: true }).first());
    await s.page.clock.runFor(16);
    await snap("solve");
  }
  for (let k = 0; k < 20; k++) { await s.page.clock.runFor(100); await s.page.waitForTimeout(60); }
  await s.page.waitForTimeout(1200);
  await s.page.clock.runFor(1000);
  await snap("solve", 45);
  await s.page.clock.resume();
  console.log("solve frames", count.solve, "errors", s.errors?.slice?.(0, 3));
  // The race, replayed on the day's board.
  await s.go(`/daily/leaderboard/midi`, 3000);
  await s.tap(s.page.getByTestId("the-race").last()); await s.page.waitForTimeout(900);
  const sl = s.page.getByRole("slider", { name: "Race clock" });
  const max = Number(await sl.getAttribute("max"));
  for (let i = 0; i < 150; i++) { await sl.fill(String(Math.round(((i / 149) * max) / 250) * 250)); await snap("race"); }
  await snap("race", 30);
} catch (e) {
  console.log("ERR", String(e).split("\n")[0]);
  await s.page.screenshot({ path: join(ST, "err.png") });
} finally {
  console.log(JSON.stringify(count));
  await s.close();
}
