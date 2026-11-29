/**
 * A device marked for testing (Andrew, 2026-11-29: signed-out test driving in
 * Chrome and on the simulators counted as real guests, since an anonymous
 * player carries no account to hide). Opening any page or app link with
 * `?test=1` marks the device and `?test=0` clears the mark. A marked device
 * sends no play statistics, no analytics and no daily leaderboard times, so
 * the dashboards, the studio's insights and the boards count real players
 * only. Rooms and accounts work as usual. index.html reads the same key
 * before Google Analytics starts.
 */
export const TEST_DEVICE_KEY = "crossword-clash:test-device";

export function isTestDevice(): boolean {
  try {
    return localStorage.getItem(TEST_DEVICE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Marks or clears the device from a URL's query (`?test=1` / `?test=0`); other queries leave it alone. */
export function noteTestFlag(search: string): void {
  const value = new URLSearchParams(search).get("test");
  if (value !== "1" && value !== "0") return;
  try {
    if (value === "1") localStorage.setItem(TEST_DEVICE_KEY, "1");
    else localStorage.removeItem(TEST_DEVICE_KEY);
  } catch {
    // Storage unavailable: the device stays unmarked.
  }
}
