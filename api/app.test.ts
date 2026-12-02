import { describe, expect, it } from "vitest";
import { GET, IOS_APP_ID, storeTarget } from "./app";
import { IOS_APP_ID as PLATFORM_IOS_APP_ID } from "../src/lib/platform";

const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0.0";
const ANDROID_INSTAGRAM = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 350.0.0.0.0 Android";
const FIRE = "Mozilla/5.0 (Linux; Android 11; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.1.1 like Chrome/120.0.0.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

describe("/app, the install link", () => {
  it("uses the app's own App Store id", () => {
    expect(IOS_APP_ID).toBe(PLATFORM_IOS_APP_ID);
  });

  it("sends an iPhone to the App Store page, tagged with the campaign", () => {
    expect(storeTarget(IPHONE_INSTAGRAM, "meta", "race-reel")).toBe(`https://apps.apple.com/app/apple-store/id${IOS_APP_ID}?pt=119002707&ct=meta-race-reel&mt=8`);
  });

  it("sends an Android phone to Play with a referrer Play Console reports", () => {
    const target = new URL(storeTarget(ANDROID_INSTAGRAM, "meta", "race-reel"));
    expect(target.origin + target.pathname).toBe("https://play.google.com/store/apps/details");
    expect(target.searchParams.get("id")).toBe("com.crosswordclash.app");
    expect(target.searchParams.get("referrer")).toBe("utm_source=meta&utm_medium=paid&utm_campaign=race-reel");
  });

  it("sends a Fire tablet and a computer to the website", () => {
    expect(storeTarget(FIRE, "meta", "race-reel")).toBe("/?utm_source=meta&utm_medium=paid&utm_campaign=race-reel");
    expect(storeTarget(MAC, "meta", "race-reel")).toBe("/?utm_source=meta&utm_medium=paid&utm_campaign=race-reel");
  });

  it("answers a 302 that no shared cache keeps, and ignores tags it does not accept", () => {
    const res = GET(new Request("https://crosswordclash.com/app?s=meta&c=Race%20Reel<script>", { headers: { "user-agent": IPHONE_INSTAGRAM } }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`https://apps.apple.com/app/apple-store/id${IOS_APP_ID}?pt=119002707&ct=meta-app-link&mt=8`);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});
