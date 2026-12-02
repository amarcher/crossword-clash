/**
 * GET /app?s=meta&c=race-reel → 302 to the visitor's store
 *
 * The one link an ad or a post can carry for installs (Andrew, 2026-12-01): an
 * iPhone or iPad goes to the App Store page, an Android phone that can reach
 * Google Play to the Play page, anything else (a computer, a Fire tablet) to
 * the website. Each store link is tagged with the source and campaign so the
 * stores can tell these installs apart: Play by its `referrer` (Play Console's
 * acquisition report), the App Store by `ct` (App Analytics' campaigns, which
 * also needs Apple's provider token `pt`; see APP_STORE_PROVIDER_TOKEN). Tapped
 * in Instagram or Facebook, the store pages open the store app.
 */

/** Must match IOS_APP_ID in src/lib/platform.ts (app.test.ts checks). */
export const IOS_APP_ID = "6811111993";
export const ANDROID_PACKAGE = "com.crosswordclash.app";
/** Apple's provider ID (the "Andrew Archer" team that owns the app) for App Analytics campaign links. */
export const APP_STORE_PROVIDER_TOKEN: string | null = "119002707";

/** A source or campaign name as given on the link: lowercase letters, digits and dashes, or the fallback. */
function tag(value: string | null, fallback: string): string {
  return value && /^[a-z0-9-]{1,40}$/.test(value) ? value : fallback;
}

export function storeTarget(userAgent: string, source: string, campaign: string): string {
  if (/iPhone|iPad|iPod/.test(userAgent)) {
    const pt = APP_STORE_PROVIDER_TOKEN ? `pt=${APP_STORE_PROVIDER_TOKEN}&` : "";
    return `https://apps.apple.com/app/apple-store/id${IOS_APP_ID}?${pt}ct=${source}-${campaign}&mt=8`;
  }
  // Amazon Fire devices report Android but have no Play (as isAndroidBrowser in platform.ts).
  if (/Android/.test(userAgent) && !/Silk\/|\bKF[A-Z]{2,}/.test(userAgent)) {
    const referrer = encodeURIComponent(`utm_source=${source}&utm_medium=paid&utm_campaign=${campaign}`);
    return `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&referrer=${referrer}`;
  }
  return `/?utm_source=${source}&utm_medium=paid&utm_campaign=${campaign}`;
}

export function GET(request: Request): Response {
  const url = new URL(request.url);
  const target = storeTarget(
    request.headers.get("user-agent") ?? "",
    tag(url.searchParams.get("s"), "web"),
    tag(url.searchParams.get("c"), "app-link"),
  );
  return new Response(null, {
    status: 302,
    headers: {
      location: target,
      // The answer depends on the device: never cache it in a shared cache.
      "cache-control": "private, no-store",
      vary: "User-Agent",
    },
  });
}
