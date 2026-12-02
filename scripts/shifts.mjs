#!/usr/bin/env node
// Layout shifts after first paint, on every screen, at every breakpoint, signed
// out and as the test accounts (Andrew, 2026-12-02: "nothing moves after it
// lands"). Run before a release: `pnpm shifts` (all), or narrow it with
// `pnpm shifts /menu /stats --as plus --width 390,1440`. Exits 1 when a screen
// moves more than the budget (Chrome's layout-shift score; 0.001 by default,
// which still lets a one-pixel font settle through) and prints what moved.
//
// Accounts as in scripts/shots.mjs: `shots_free` and `shots_plus`, passwords in
// ~/.config/crossword-clash/shots-accounts.json. The script starts its own dev
// server unless `--url` names one; local dev reads production but posts nothing
// to the boards. Opening /daily/<today>/mini lands on the start gate, before any
// clock or play session.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args.splice(i, 2)[1];
};
const states = flag("as", "anon,free,plus").split(",");
const widths = flag("width", "390,700,820,1100,1440,1700").split(",").map(Number);
const budget = Number(flag("budget", "0.001"));
const settle = Number(flag("wait", "5000"));
let url = flag("url", null);
const CONCURRENCY = Number(flag("parallel", "3"));
const today = new Date().toLocaleDateString("en-CA");
const ROUTES = [
  "/", "/menu", "/account", "/archive", "/stats", "/race", "/race/friends", "/join", "/pick-puzzle",
  "/import", "/solo/import", "/host-game/import", "/host-game/name", "/nyt-import",
  "/daily/leaderboard", "/daily/leaderboard/large", "/bonus/leaderboard", "/puzzles", "/studio", "/host", "/watch",
  "/privacy", "/terms", "/support", "/copyright", `/daily/${today}/mini`,
];
const routes = args.length ? args : ROUTES;

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]),
);
const ref = new URL(env.VITE_SUPABASE_URL).hostname.split(".")[0];
const accounts = states.some((s) => s !== "anon") ? JSON.parse(readFileSync(join(homedir(), ".config/crossword-clash/shots-accounts.json"), "utf8")) : {};

async function session(as) {
  if (as === "anon") return null;
  const account = accounts[as];
  if (!account) throw new Error(`No "${as}" account; use free, plus or anon.`);
  const res = await fetch(`${env.VITE_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env.VITE_SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });
  if (!res.ok) throw new Error(`Sign-in as ${as} failed: HTTP ${res.status}`);
  return res.json();
}

/** Runs in the page before anything else: records every shift not caused by input. */
function observe() {
  try {
    // The consent banner is its own, known entrance.
    localStorage.setItem("crossword-clash:consent", JSON.stringify({ analytics: false, ads: false, v: 1, ts: Date.now() }));
  } catch {
    // No storage: the banner shows and its entrance is measured too.
  }
  const describe = (n) => {
    if (!n || !n.tagName) return "?";
    const text = (n.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50);
    const testid = n.getAttribute("data-testid");
    const cls = (n.getAttribute("class") || "").split(" ").slice(0, 3).join(".");
    return `${n.tagName.toLowerCase()}${testid ? `[${testid}]` : ""}${cls ? "." + cls : ""} "${text}"`;
  };
  window.__shifts = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__shifts.push({
        t: Math.round(e.startTime),
        value: e.value,
        sources: (e.sources || []).map((s) => `dy=${Math.round(s.currentRect.y - s.previousRect.y)} dh=${Math.round(s.currentRect.height - s.previousRect.height)} ${describe(s.node)}`),
      });
    }
  }).observe({ type: "layout-shift", buffered: true });
}

let server = null;
if (!url) {
  const port = 5300 + Math.floor(Math.random() * 400);
  server = spawn("node_modules/.bin/vite", ["--port", String(port), "--strictPort"], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ready, fail) => {
    server.stdout.on("data", (d) => String(d).includes("Local:") && ready());
    server.on("exit", () => fail(new Error("The dev server did not start.")));
  });
  url = `http://localhost:${port}`;
}

const worst = new Map(); // route → { [state@width]: score }
const failures = [];
try {
  const browser = await chromium.launch({ channel: "chrome" });
  // A few browsers at a time: eighteen at once starved the dev server, and reads
  // slower than any visitor's ran past the pages' wait and showed as shifts.
  const jobs = states.flatMap((as) => widths.map((width) => ({ as, width })));
  const run = async ({ as, width }) => {
        const auth = await session(as);
        const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });
        if (auth) await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(auth)]);
        await context.addInitScript(observe);
        const page = await context.newPage();
        for (const route of routes) {
          await page.goto(url + route, { waitUntil: "load" });
          await page.waitForTimeout(settle);
          // A page that sends the visitor elsewhere (a link for Plus only, a finished room) is measured where it lands.
          const shifts = await page.evaluate(() => window.__shifts).catch(async () => {
            await page.waitForLoadState("load");
            await page.waitForTimeout(settle);
            return page.evaluate(() => window.__shifts);
          });
          const score = shifts.reduce((sum, s) => sum + s.value, 0);
          if (!worst.has(route)) worst.set(route, {});
          worst.get(route)[`${as}@${width}`] = score;
          if (score > budget) failures.push({ route, as, width, score, shifts });
        }
        await context.close();
  };
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
    while (queue.length) await run(queue.shift());
  }));
  await browser.close();
} finally {
  server?.kill();
}

console.log(["screen".padEnd(28), ...widths.map((w) => String(w).padStart(7))].join(""));
for (const [route, scores] of worst) {
  const byWidth = widths.map((w) => Math.max(...states.map((as) => scores[`${as}@${w}`] ?? 0)));
  console.log([route.padEnd(28), ...byWidth.map((v) => (v === 0 ? "0" : v.toFixed(3)).padStart(7))].join(""));
}
if (failures.length) {
  console.log(`\n${failures.length} over the ${budget} budget:`);
  for (const f of failures) {
    console.log(`\n${f.route}  ${f.as} ${f.width}px  ${f.score.toFixed(4)}`);
    for (const s of f.shifts) for (const line of s.sources.slice(0, 3)) console.log(`  ${s.t}ms  ${line}`);
  }
  process.exit(1);
}
console.log("\nNothing moved after it rendered.");
