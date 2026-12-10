/**
 * Rich share links (Vercel Edge).
 *
 * GET /share?t=race&code=ABC123&title=…        → invite card + redirect to /?join=ABC123
 * GET /share?t=result&title=…&time=1:42&rank=1&total=4&name=…
 *                                              → boast card + redirect to /
 * GET /daily/2026-10-20/mini?beat=102&by=Archer[&r=<replay share id>] (rewritten here by vercel.json
 *     as ?t=daily&day=…&slot=…, the original query merged in)
 *                                              → "beat my time" card, and the
 *                                                SPA itself: the built
 *                                                index.html with the card's
 *                                                tags spliced into its head,
 *                                                so the short daily link both
 *                                                unfurls and plays.
 * GET /puzzles/ab12cd34[?beat=75&by=Archer&r=<replay share id>] (rewritten here as
 *     ?t=puzzle&id=…, the query merged in)    → the community puzzle's card
 *                                                (title, author, size; the
 *                                                race-my-solve card and clip
 *                                                with a challenge), spliced
 *                                                into the SPA the same way.
 *
 * GET /bonus/2026-11-18?beat=102&by=Archer[&r=<replay share id>], or a shared race's ?r=…&race=2&who=… (rewritten here as
 *     ?t=bonus&day=…, the query merged in)    → a Daily Plus finish's card (the
 *                                                clip with a replay), spliced
 *                                                into the SPA the same way. The
 *                                                page plays the solve and offers
 *                                                the puzzle (BonusLinkScreen);
 *                                                the puzzle itself is Plus only
 *                                                and never read here.
 *
 * Crawlers (iMessage/Slack/Twitter/…) read the OG meta tags — including a
 * per-link og:image rendered by /api/og — and never follow the redirect.
 * Humans hit the instant meta-refresh/JS redirect into the SPA (or, for the
 * daily link, simply get the SPA).
 *
 * URL builders live in src/lib/shareLinks.ts and src/lib/dailyChallenge.ts
 * (pure, unit-tested). This file is outside the Vite/tsc project; Vercel
 * compiles it for the Edge runtime.
 */

export const config = { runtime: "edge" };

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clean(url: URL, key: string, max: number): string {
  const raw = url.searchParams.get(key) ?? "";
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max).trim();
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHORT_ID = /^[a-z0-9]{8}$/;
const DIFFICULTY: Record<string, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };

/** What a community puzzle's card says about it (the public `community_puzzles` view). */
export interface CommunityFacts {
  title: string;
  author: string;
  width: number;
  height: number;
  difficulty: string;
}

/** A published community puzzle's facts over REST with the anon key; null when it isn't one or can't be read. */
async function communityFacts(id: string): Promise<CommunityFacts | null> {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) return null;
  try {
    const res = await fetch(`${base}/rest/v1/community_puzzles?short_id=eq.${id}&status=eq.published&select=title,author,width,height,difficulty`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as CommunityFacts[];
    return rows[0] ?? null;
  } catch {
    return null;
  }
}
const SLOT_LABEL: Record<string, string> = { mini: "Daily Mini", midi: "Daily Midi", large: "Daily Large" };

/** "1:42" from whole seconds; "" for anything unusable. */
export function formatSeconds(raw: string): string {
  if (!/^\d{1,6}$/.test(raw)) return "";
  const total = Number(raw);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** "Oct 20" from a YYYY-MM-DD key (UTC-safe: the key is a calendar day, not an instant). */
export function formatDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))),
  );
}

/**
 * "Archer solved the Nov 18 Daily Mini in 1:02": a shared solve's title, a
 * plain statement with no ask (Andrew, 2026-11-18). The finish screen shows
 * the sender this same line before they share: src/lib/linkPreview.ts holds a
 * copy, and its test fails when the two differ.
 */
export function solveTitle(who: string, what: string, time: string): string {
  return `${who || "I"} solved ${what} in ${time}`;
}

/** Meta tags for the daily link, as [name, content] (property for og:, name for the rest). */
export interface HeadTags {
  title: string;
  description: string;
  image: string;
  url: string;
  /**
   * A daily link with a replay (`r`, a share ID): the solve as an MP4 from
   * /api/replay, for `og:video` (iMessage plays it in the preview); `image`
   * is then that clip's poster frame, 1280×720.
   */
  video?: string;
}

/** A replay share ID's shape (src/lib/replayShare.ts); api/replay.ts looks the code up. */
export const REPLAY_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * A shared race link's `race`: how many solvers its clip holds
 * (dailyChallenge.buildPuzzleLink), or 0. A clip with no time to beat is a
 * race's with or without it: links sent before `race` existed carry `r` alone.
 */
function raceCount(url: URL): number {
  const n = Number(url.searchParams.get("race") ?? "");
  return Number.isInteger(n) && n >= 1 && n <= 8 ? n : 0;
}

/** A shared race link's `who`: its solvers' names in the clip's order, only when there is one for each of them. */
function raceNames(url: URL, racers: number): string[] {
  const names = clean(url, "who", 200).split(",").map((n) => n.replace(/\s+/g, " ").trim().slice(0, 20)).filter(Boolean);
  return racers > 0 && names.length === racers ? names : [];
}

/**
 * A shared friends' race as its sharer finished it (dailyChallenge's
 * `moment`), as the query pairs to hand on: `fin`, each solver's finish time
 * in the clip's order (`t` is this endpoint's own link type); `at`, the clock
 * when the sharer finished; `p`, how far each had got then. All three, one
 * value per solver, or none. api/replay.ts draws the clip's end frame, which
 * is the still, from them.
 */
function raceTimes(url: URL, racers: number): [string, string][] {
  const list = (key: string, ok: (s: string) => boolean) => {
    const parts = clean(url, key, 80).split(",");
    return racers > 0 && parts.length === racers && parts.every(ok) ? parts.join(",") : "";
  };
  const seconds = (s: string) => /^[1-9]\d{0,4}$/.test(s) && Number(s) <= 36_000;
  const fin = list("fin", seconds);
  const at = clean(url, "at", 6);
  const p = list("p", (s) => /^(100|[1-9]?\d)$/.test(s));
  if (!(fin && seconds(at) && p)) return [];
  // `pc`: the share ID of the race's steps (when each solver's squares settled), for the page's own replay.
  const pc = clean(url, "pc", 11);
  return [["fin", fin], ["at", at], ["p", p], ...(/^[A-Za-z0-9_-]{11}$/.test(pc) ? ([["pc", pc]] as [string, string][]) : [])];
}

/** "archer vs minna" for two named solvers; else how many raced. */
function raceHeadline(racers: number, names: string[]): string {
  if (names.length === 2) return `${names[0]} vs ${names[1]}`;
  return racers === 2 ? "A head-to-head race" : racers > 2 ? `A ${racers}-way race` : "A race";
}

function raceDescription(names: string[]): string {
  const rest = "Watch who got to each square first, then solve it and join the race on Crossword Clash.";
  return names.length > 2 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}. ${rest}` : rest;
}

/**
 * Replace the page's own title and social tags with the card's, so crawlers
 * that take the first tag they see get the result, not the generic site.
 */
export function spliceHead(html: string, tags: HeadTags): string {
  const stripped = html
    .replace(/<title>[\s\S]*?<\/title>/i, "")
    .replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>\s*/gi, "");
  const head = `<title>${esc(tags.title)}</title>
<meta name="description" content="${esc(tags.description)}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Crossword Clash" />
<meta property="og:title" content="${esc(tags.title)}" />
<meta property="og:description" content="${esc(tags.description)}" />
<meta property="og:url" content="${esc(tags.url)}" />
<meta property="og:image" content="${esc(tags.image)}" />
<meta property="og:image:width" content="${tags.video ? 1280 : 1200}" />
<meta property="og:image:height" content="${tags.video ? 720 : 630}" />
${
  tags.video
    ? `<meta property="og:video" content="${esc(tags.video)}" />
<meta property="og:video:secure_url" content="${esc(tags.video)}" />
<meta property="og:video:type" content="video/mp4" />
<meta property="og:video:width" content="1280" />
<meta property="og:video:height" content="720" />
`
    : ""
}<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(tags.title)}" />
<meta name="twitter:description" content="${esc(tags.description)}" />
<meta name="twitter:image" content="${esc(tags.image)}" />
`;
  return stripped.includes("<head>") ? stripped.replace("<head>", `<head>\n${head}`) : head + stripped;
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = url.origin;
  const type = clean(url, "t", 10);
  const title = clean(url, "title", 80);

  let pageTitle: string;
  let description: string;
  let dest: string; // same-origin path ONLY — never taken from user input
  const og = new URLSearchParams();

  if (type === "daily") {
    const day = clean(url, "day", 10);
    const slot = clean(url, "slot", 5);
    const time = formatSeconds(clean(url, "beat", 6));
    const by = clean(url, "by", 40);
    const label = SLOT_LABEL[slot];
    if (!DAY.test(day) || !label) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    }
    const date = formatDay(day);
    const replay = clean(url, "r", 11);
    const hasReplay = REPLAY_ID.test(replay);
    pageTitle = time ? solveTitle(by, `the ${date} ${label}`, time) : `Play the ${label} for ${date} on Crossword Clash`;
    description = time
      ? hasReplay
        ? `Race ${by ? `${by}'s` : "this"} solve on Crossword Clash.`
        : "Same puzzle, your clock. Compare times on Crossword Clash."
      : "Tap to play this daily on Crossword Clash, solo or racing friends live.";
    // A shared race (FriendRaceDialog): the clip is everyone's solve on one grid, and the link opens it.
    const isRace = hasReplay && !time;
    const racers = isRace ? raceCount(url) : 0;
    const racing = raceNames(url, racers);
    const finished = raceTimes(url, racers);
    if (isRace) {
      pageTitle = `${raceHeadline(racers, racing)} on the ${label} for ${date}`;
      description = raceDescription(racing);
    }
    const query = new URLSearchParams();
    if (time) query.set("beat", clean(url, "beat", 6));
    if (by) query.set("by", by);
    if (hasReplay) query.set("r", replay);
    if (racers) query.set("race", String(racers));
    if (racing.length) query.set("who", racing.join(","));
    for (const [key, value] of finished) query.set(key, value);
    dest = `/daily/${day}/${slot}${query.size ? `?${query.toString()}` : ""}`;
    og.set("heading", `${label} · ${date}`);
    if (by) og.set("title", by);
    if (time) og.set("metric", time);
    og.set("detail", time ? "Compare times" : "Play it");
    og.set("glyph", time ? "⏱" : "🧩");

    // With a replay the preview plays the solve (og:video), its last frame as the poster.
    const replayUrl = hasReplay ? `${origin}/api/replay?s=${replay}${finished.filter(([key]) => key !== "pc").map(([key, value]) => `&${key}=${value}`).join("")}` : "";
    const image = hasReplay ? `${replayUrl}&poster=1` : `${origin}/api/og?${og.toString()}`;
    const tags: HeadTags = { title: pageTitle, description, image, url: `${origin}${dest}`, ...(hasReplay ? { video: replayUrl } : {}) };
    return serveShell(tags, origin);
  }

  if (type === "bonus") {
    // A Daily Plus finish (src/lib/dailyChallenge.ts bonusPath): the solver, the time and the solve's squares.
    const day = clean(url, "day", 10);
    if (!DAY.test(day)) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    }
    const time = formatSeconds(clean(url, "beat", 6));
    const by = clean(url, "by", 40);
    const replay = clean(url, "r", 11);
    const hasReplay = REPLAY_ID.test(replay);
    const date = formatDay(day);
    pageTitle = time ? solveTitle(by, `the ${date} Daily Plus`, time) : `The Daily Plus for ${date} on Crossword Clash`;
    description = hasReplay && time
      ? `Watch ${by ? `${by}'s` : "this"} solve square by square, then race it. The Daily Plus is an extra crossword every day with Crossword Clash Plus.`
      : "The Daily Plus is an extra crossword every day with Crossword Clash Plus.";
    // A shared race (FriendRaceDialog), as on a daily: everyone's squares on one grid.
    const isRace = hasReplay && !time;
    const racers = isRace ? raceCount(url) : 0;
    const racing = raceNames(url, racers);
    const finished = raceTimes(url, racers);
    if (isRace) {
      pageTitle = `${raceHeadline(racers, racing)} on the Daily Plus for ${date}`;
      description = raceDescription(racing);
    }
    const query = new URLSearchParams();
    if (time) query.set("beat", clean(url, "beat", 6));
    if (by) query.set("by", by);
    if (hasReplay) query.set("r", replay);
    if (racers) query.set("race", String(racers));
    if (racing.length) query.set("who", racing.join(","));
    for (const [key, value] of finished) query.set(key, value);
    dest = `/bonus/${day}${query.size ? `?${query.toString()}` : ""}`;
    og.set("heading", `Daily Plus · ${date}`);
    if (by) og.set("title", by);
    if (time) og.set("metric", time);
    og.set("detail", time ? (hasReplay ? "Race my solve" : "Compare times") : "Play it");
    og.set("glyph", time ? "⏱" : "🧩");
    const replayUrl = hasReplay ? `${origin}/api/replay?s=${replay}${finished.filter(([key]) => key !== "pc").map(([key, value]) => `&${key}=${value}`).join("")}` : "";
    const image = hasReplay ? `${replayUrl}&poster=1` : `${origin}/api/og?${og.toString()}`;
    return serveShell({ title: pageTitle, description, image, url: `${origin}${dest}`, ...(hasReplay ? { video: replayUrl } : {}) }, origin);
  }

  if (type === "puzzle") {
    const id = clean(url, "id", 8);
    if (!SHORT_ID.test(id)) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    }
    const facts = await communityFacts(id);
    const time = formatSeconds(clean(url, "beat", 6));
    const by = clean(url, "by", 40);
    const replay = clean(url, "r", 11);
    const hasReplay = REPLAY_ID.test(replay);
    const named = facts ? `“${facts.title}”` : "a community crossword";
    pageTitle = time
      ? solveTitle(by, named, time)
      : facts
        ? `${named} by @${facts.author} — Crossword Clash`
        : "A community crossword on Crossword Clash";
    const about = facts ? `A ${facts.width}×${facts.height} community crossword by @${facts.author}${DIFFICULTY[facts.difficulty] ? ` · ${DIFFICULTY[facts.difficulty]}` : ""}.` : "A community crossword.";
    description = time
      ? `${about} Same puzzle, your clock: tap to race ${by ? `${by}'s` : "this"} ${hasReplay ? "solve" : "time"}.`
      : `${about} Play it free on Crossword Clash, solo or racing friends.`;
    const isRace = hasReplay && !time;
    const racers = isRace ? raceCount(url) : 0;
    const racing = raceNames(url, racers);
    const finished = raceTimes(url, racers);
    if (isRace) {
      pageTitle = `${raceHeadline(racers, racing)} on ${named}`;
      description = raceDescription(racing);
    }
    const query = new URLSearchParams();
    if (time) query.set("beat", clean(url, "beat", 6));
    if (by) query.set("by", by);
    if (hasReplay) query.set("r", replay);
    if (racers) query.set("race", String(racers));
    if (racing.length) query.set("who", racing.join(","));
    for (const [key, value] of finished) query.set(key, value);
    dest = `/puzzles/${id}${query.size ? `?${query.toString()}` : ""}`;
    og.set("heading", "Community puzzle");
    if (facts) og.set("title", facts.title);
    if (time) og.set("metric", time);
    og.set("detail", time ? (hasReplay ? `Race ${by || "my"}${by ? "'s" : ""} solve` : "Compare times") : facts ? `by @${facts.author} · ${facts.width}×${facts.height}` : "Play it");
    og.set("glyph", time ? "⏱" : "🧩");
    const replayUrl = hasReplay ? `${origin}/api/replay?s=${replay}${finished.filter(([key]) => key !== "pc").map(([key, value]) => `&${key}=${value}`).join("")}` : "";
    const image = replayUrl ? `${replayUrl}&poster=1` : `${origin}/api/og?${og.toString()}`;
    return serveShell({ title: pageTitle, description, image, url: `${origin}${dest}`, ...(replayUrl ? { video: replayUrl } : {}) }, origin);
  }

  if (type === "add") {
    // A player's add-me link (friends.ts): the preview says who is asking, so the message can be the link alone.
    const username = clean(url, "u", 20);
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    }
    og.set("heading", "Friend invite");
    og.set("title", `@${username}`);
    og.set("detail", "Add me as a friend");
    og.set("glyph", "🤝");
    return serveShell(
      {
        title: `@${username} wants to be friends on Crossword Clash`,
        description: `Add @${username} to challenge each other on the daily crosswords and race live in the same grid.`,
        image: `${origin}/api/og?${og.toString()}`,
        url: `${origin}/add/${username}`,
      },
      origin,
    );
  }

  if (type === "race") {
    const code = clean(url, "code", 6).toUpperCase().replace(/[^A-Z0-9]/g, "");
    pageTitle = title
      ? `Join my crossword race: ${title}`
      : "Join my crossword race!";
    description = code
      ? `Room ${code} — tap to jump into the grid on Crossword Clash.`
      : "Tap to jump into the grid on Crossword Clash.";
    dest = code ? `/?join=${code}` : "/";
    og.set("heading", "Live crossword race!");
    if (title) og.set("title", title);
    if (code) og.set("metric", code);
    og.set("detail", "Tap to join the room");
    og.set("glyph", "⚔️");
  } else if (type === "result") {
    const time = clean(url, "time", 10).replace(/[^0-9:]/g, "");
    const rank = clean(url, "rank", 4).replace(/\D/g, "");
    const total = clean(url, "total", 4).replace(/\D/g, "");
    const name = clean(url, "name", 40);
    const who = name || "I";
    pageTitle = time
      ? `${who} solved ${title ? `“${title}”` : "a crossword"} in ${time}`
      : `${who} solved ${title ? `“${title}”` : "a crossword"}`;
    description = "Think you can beat that? Play Crossword Clash — race friends live or take on today's mini.";
    dest = "/";
    og.set("heading", "Solved!");
    if (title) og.set("title", title);
    if (time) og.set("metric", time);
    if (rank && total) {
      og.set("detail", rank === "1" ? `Victory! #1 of ${total}` : `Finished #${rank} of ${total}`);
      og.set("glyph", rank === "1" ? "🏆" : "🧩");
    } else {
      og.set("detail", "Can you beat this time?");
    }
  } else {
    pageTitle = "Free Daily Mini, Midi & Large Crosswords — Crossword Clash";
    description =
      "Three free crosswords a day — a mini, a midi and a full-size large. Solve solo, or race friends live on the same grid.";
    dest = "/";
    og.set("heading", "Crossword Clash");
    og.set("detail", "Race friends to fill the grid");
    og.set("glyph", "🧩");
  }

  const image = `${origin}/api/og?${og.toString()}`;
  return redirectPage({ title: pageTitle, description, image, url: `${origin}${dest}` }, dest, origin);
}

/**
 * The real app with the card's tags: humans play, crawlers unfurl. Falls back
 * to the card-plus-redirect page (to the front door, since redirecting to the
 * link's own path would land back here) when the shell can't be fetched.
 */
async function serveShell(tags: HeadTags, origin: string): Promise<Response> {
  try {
    const res = await fetch(`${origin}/index.html`, { headers: { accept: "text/html" } });
    if (res.ok) {
      const html = await res.text();
      return new Response(spliceHead(html, tags), {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, s-maxage=300" },
      });
    }
  } catch {
    // The redirect page below.
  }
  return redirectPage(tags, "/", origin);
}

/** The card page for crawlers plus an instant redirect into the SPA for humans. */
function redirectPage(tags: HeadTags, dest: string, origin: string): Response {
  const pageTitle = tags.title;
  const description = tags.description;
  const image = tags.image;
  const destUrl = `${origin}${dest}`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(pageTitle)}</title>
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Crossword Clash" />
<meta property="og:title" content="${esc(pageTitle)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(destUrl)}" />
<meta property="og:image" content="${esc(image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(pageTitle)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(image)}" />
<meta http-equiv="refresh" content="0;url=${esc(destUrl)}" />
<script>location.replace(${JSON.stringify(destUrl)});</script>
</head>
<body>
<p>Redirecting to <a href="${esc(destUrl)}">Crossword Clash</a>…</p>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
