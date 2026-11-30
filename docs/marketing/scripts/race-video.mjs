// The race video: racing friends' finished solves. 1080×1920 (WIDE=1: 1920×1080), 30 fps,
// rendered frame by frame from real captures; it closes on the promo reel's end card.
// Frames are drawn at 2× and scaled down, so slow moves land between pixels
// instead of stepping from one to the next.
import { mkdirSync, existsSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/");
const { chromium } = require("@playwright/test");
const ST = process.env.ST, WIDE = !!process.env.WIDE, OUT = ST + "/reel/" + (process.env.OUT_DIR ?? (WIDE ? "frames-wide" : "frames"));
import { copyFileSync } from "node:fs";
// ONLY re-renders some frames into an existing render.
if (!process.env.ONLY) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const W = WIDE ? 1920 : 1080, H = WIDE ? 1080 : 1920, u = WIDE ? 10.8 : W / 100;
const seq = (dir) => readdirSync(ST + "/frames/" + dir).filter((f) => f.endsWith(".jpg")).sort().map((f) => "frames/" + dir + "/" + f);
const pick = seq("pick"), solve = seq("solve"), race = seq("race"), end = seq(process.env.END ?? (WIDE ? "end-w" : "end-v"));
const at = (list, t) => list[Math.min(list.length - 1, Math.floor(t * list.length))];
// The end card plays at its own speed, then holds its last frame for a second.
// Its first six frames fade in from the reel's dark scene before it, so they show the seventh.
const endAt = (f) => end[Math.min(end.length - 1, Math.max(6, f))];
const clamp = (x) => Math.min(1, Math.max(0, x));
const out5 = (x) => 1 - Math.pow(1 - clamp(x), 5);
const inOut = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
// The site's .crossword-bg tile (src/index.css), with the ink colour swappable.
const css = readFileSync(process.cwd() + "/src/index.css", "utf8");
const tile = css.match(/url\("(data:image\/svg\+xml,[^"]+)"\)/)[1];
const pattern = (ink, op) => tile.replaceAll("%23000", ink).replaceAll("opacity='0.04'", `opacity='${op}'`).replace("stroke-width='0.5'", "stroke-width='0.6'");
const BADGES = existsSync(ST + "/badges/app-store.svg") && existsSync(ST + "/badges/google-play.png");
const SCENES = [
  { n: 60, kind: "title", title: "Race your<br>friends' solves" },
  { n: 120, kind: "phone", img: (t) => at(pick, t), title: "Pick whose<br>solve to race", sub: "Friends who solved this morning are ready when you are." },
  { n: 210, kind: "phone", img: (t) => at(solve, t), title: "Their squares fill<br>in as you go", sub: "On your own clock, whenever you play." },
  { n: 150, kind: "phone", img: (t) => at(race, t), title: "See who got<br>there first", sub: "Everyone's solve, replayed on one clock." },
  { n: 135, kind: "copy", img: (t, f) => endAt(f) },
];
// The end card is the promo reel's (frames 751–855), so the backdrop drifts as if this were that reel.
const G0 = 750 - SCENES.slice(0, -1).reduce((a, x) => a + x.n, 0);
const starts = []; { let a = 0; for (const s of SCENES) { starts.push(a); a += s.n; } }
const FADE = 10; // frames a light↔dark background change takes, centred on the cut
const backdrop = (g) => {
  const i = SCENES.findIndex((s, k) => g >= starts[k] && g < starts[k] + s.n), s = SCENES[i], f = g - starts[i];
  const here = s.plus ? 1 : 0, prev = SCENES[i - 1]?.plus ? 1 : 0, next = SCENES[i + 1]?.plus ? 1 : 0;
  let dark = here;
  if (f < FADE / 2 && prev !== here) dark = prev + (here - prev) * (0.5 + f / FADE);
  if (s.n - f <= FADE / 2 && next !== here) dark = here + (next - here) * (0.5 - (s.n - f) / FADE);
  const drift = (g + G0) * 0.35, size = 54 * 8;
  const layer = (ink, op, bg, o) => `<div style="position:absolute;inset:0;opacity:${o};background:${bg}"><div style="position:absolute;inset:0;background-image:url(&quot;${pattern(ink, op)}&quot;);background-size:${size}px ${size}px;background-position:${-drift}px ${-drift * 0.6}px;mask-image:linear-gradient(180deg,#000 0%,rgba(0,0,0,.55) 45%,rgba(0,0,0,.2) 100%)"></div></div>`;
  return layer("%23000", 0.06, "linear-gradient(180deg,#f7f9fc 0%,#f4f6fa 50%,#e9eef8 100%)", 1) + layer("%23fff", 0.055, "radial-gradient(120% 70% at 50% 0%,#1d2947 0%,#0e1320 70%)", dark);
};
const device = (src, w, r = 7, bez = 1.2) => `<div style="width:${w * u}px;padding:${bez * u}px;border-radius:${r * u}px;background:#0b0f1a;box-shadow:0 ${5 * u}px ${11 * u}px rgba(20,26,38,.28),0 ${1.2 * u}px ${2.6 * u}px rgba(20,26,38,.22),inset 0 0 0 ${0.18 * u}px #2a3247"><img src="/__store/${src}" style="display:block;width:100%;border-radius:${(r - bez) * u}px;background:#fff"></div>`;
const frameHtml = (s, f, g) => {
  const t = f / (s.n - 1), exit = s.end ? 0 : inOut((f - (s.n - 8)) / 7), gone = 1 - exit;
  const rise = (delay, dist, len = 20) => { const a = out5((f - delay) / len); return `opacity:${Math.min(a * 1.6, 1) * gone};transform:translateY(${(1 - a) * dist * u - exit * 2.5 * u}px)`; };
  const ink = s.plus ? "#fff" : "#141a26", soft = s.plus ? "#c9d2e6" : "#4b5670";
  const wrap = (inner) => `<div id="tile" style="position:fixed;inset:0;z-index:99999;width:${W}px;height:${H}px;overflow:hidden;background:#f4f6fa">${backdrop(g)}${inner}</div>`;
  if (s.kind === "title") {
    return wrap(`<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:${ink};opacity:${gone}">
      <div id="lg" data-lf="${Math.min(90, (s.end ? 0 : 36) + f * 2)}" style="width:${(WIDE ? 78 : 88) * u}px;aspect-ratio:1222/326"></div>
      <div style="font:800 ${(s.end ? 9.4 : 8.2) * u}px/1.05 'Bricolage Grotesque Variable',sans-serif;letter-spacing:-.025em;margin-top:${(WIDE ? 4 : 5) * u}px;${rise(10, 3)}">${s.title}</div>
      ${s.end && BADGES ? `<div style="display:flex;gap:${3 * u}px;align-items:center;margin-top:${8 * u}px;${rise(42, 3)}"><img src="/__store/badges/app-store.svg" style="height:${11 * u}px"><img src="/__store/badges/google-play.png" style="height:${16.37 * u}px;margin:${-2.68 * u}px"></div>` : ""}
    </div>`);
  }
  const chip = s.plus ? `<div style="display:inline-block;background:#f5bd2c;color:#141a26;font:800 ${2.7 * u}px 'Figtree Variable',sans-serif;letter-spacing:.14em;padding:${0.9 * u}px ${2.2 * u}px;border-radius:999px;margin-bottom:${2.2 * u}px">CROSSWORD CLASH PLUS</div><br>` : "";
  // The phone rises in once and holds one place until the last phone scene ends: only the
  // titles change between them. A zoom, or a fresh rise per scene, made the grid swim as
  // letters went in.
  const k = SCENES.indexOf(s), fromPhone = SCENES[k - 1]?.kind === "phone", toPhone = SCENES[k + 1]?.kind === "phone";
  const a = fromPhone ? 1 : out5((f - 3) / 26), cardExit = toPhone ? 0 : exit;
  const cardStyle = `opacity:${Math.min(a * 1.5, 1) * (1 - cardExit)};transform:translateY(${(1 - a) * 16 * u - cardExit * 3 * u}px) scale(${0.94 + 0.06 * a});transform-origin:50% 0;will-change:transform`;
  const body = `<div style="display:flex;justify-content:center;${cardStyle}">${device(s.img(t), WIDE ? 39 : 70, WIDE ? 4 : 7, WIDE ? 0.75 : 1.2)}</div>`;
  if (WIDE) return wrap(`<div style="position:absolute;inset:0;display:flex;align-items:center;color:${ink}">
      <div style="flex:none;width:${88 * u}px;box-sizing:border-box;padding-left:${12 * u}px;position:relative;z-index:2">
        <div style="${rise(0, 3)}"><div style="font:800 ${8.2 * u}px/1.02 'Bricolage Grotesque Variable',sans-serif;letter-spacing:-.025em;white-space:nowrap">${s.title}</div></div>
        <div style="font:500 ${3.4 * u}px/1.3 'Figtree Variable',sans-serif;margin-top:${2.4 * u}px;max-width:${56 * u}px;color:${soft};text-wrap:balance;${rise(5, 3)}">${s.sub}</div>
      </div>
      <div style="flex:1;display:flex;justify-content:center;align-items:center;align-self:stretch;padding-right:${8 * u}px">${body}</div>
    </div>`);
  return wrap(`<div style="position:relative;z-index:2;text-align:center;padding:${8 * u}px ${6 * u}px ${5 * u}px;color:${ink}">
      <div style="${rise(0, 3)}"><div style="font:800 ${9.6 * u}px/1.02 'Bricolage Grotesque Variable',sans-serif;letter-spacing:-.025em">${s.title}</div></div>
      <div style="font:500 ${3.9 * u}px/1.3 'Figtree Variable',sans-serif;margin-top:${2.4 * u}px;height:${2 * 1.3 * 3.9 * u}px;color:${soft};text-wrap:balance;${rise(5, 3)}">${s.sub}</div>
    </div>${body}`);
};
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 })).newPage();
await page.route("**/__store/**", (r) => { const f = ST + "/" + r.request().url().split("/__store/")[1]; return existsSync(f) ? r.fulfill({ path: f, headers: { "cache-control": "max-age=3600" } }) : r.fulfill({ status: 404 }); });
await page.goto("http://localhost:5311/support"); await page.waitForTimeout(1200);
await page.evaluate(() => Promise.all([document.fonts.load("800 40px 'Bricolage Grotesque Variable'"), document.fonts.load("500 20px 'Figtree Variable'"), document.fonts.load("800 20px 'Figtree Variable'")]));
await page.addScriptTag({ path: process.cwd() + "/node_modules/.pnpm/lottie-web@5.13.0/node_modules/lottie-web/build/player/lottie.min.js" });
await page.evaluate((data) => { const h = document.createElement("div"); h.style.cssText = "width:100%;height:100%"; document.body.appendChild(h); window.__host = h; window.__anim = lottie.loadAnimation({ container: h, renderer: "svg", loop: false, autoplay: false, animationData: data }); }, JSON.parse(readFileSync(process.cwd() + "/src/assets/logo-intro.json", "utf8")));
const only = process.env.ONLY?.split(",").map(Number);
let g = 0;
for (const s of SCENES) for (let f = 0; f < s.n; f++, g++) {
  if (only && !only.includes(g)) continue;
  if (s.kind === "copy") { copyFileSync(ST + "/" + s.img(f / (s.n - 1), f), OUT + "/" + String(g + 1).padStart(5, "0") + ".jpg"); continue; }
  await page.evaluate(async (h) => { const old = document.getElementById("tile"); document.body.insertAdjacentHTML("beforeend", h); const all = document.querySelectorAll("#tile"); const fresh = all[all.length - 1]; const lg = fresh.querySelector("#lg"); if (lg) { lg.appendChild(window.__host); window.__anim.goToAndStop(Number(lg.dataset.lf), true); } await Promise.all([...fresh.querySelectorAll("img")].map((i) => i.decode().catch(() => {}))); old?.remove(); }, frameHtml(s, f, g));
  for (let k = 0; ; k++) { try { await page.screenshot({ path: OUT + "/" + String(g + 1).padStart(5, "0") + ".jpg", type: "jpeg", quality: 92, timeout: 15000, clip: { x: 0, y: 0, width: W, height: H } }); break; } catch (e) { if (k >= 3) throw e; } }
}
console.log("frames", g, "seconds", g / 30);
await browser.close();
