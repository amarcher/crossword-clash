import { describe, it, expect, vi } from "vitest";
import { APP_WARM_ROUTES, createRoutePrefetcher, isRouteLoaded, warmAppRoutes } from "./routeModules";

function loaders() {
  return {
    "/archive": vi.fn(() => Promise.resolve({})),
    "/daily/leaderboard": vi.fn(() => Promise.resolve({})),
    "/daily": vi.fn(() => Promise.resolve({})),
    "/broken": vi.fn(() => Promise.reject(new Error("offline"))),
  };
}

describe("createRoutePrefetcher", () => {
  it("loads a route's module once, however many times it is warmed", async () => {
    const l = loaders();
    const p = createRoutePrefetcher(l);
    const a = p.prefetch("/archive");
    const b = p.prefetch("/archive");
    expect(a).toBe(b);
    await a;
    expect(l["/archive"]).toHaveBeenCalledTimes(1);
    expect(p.isLoaded("/archive")).toBe(true);
  });

  it("matches the longest prefix on a path boundary and ignores query/hash", async () => {
    const l = loaders();
    const p = createRoutePrefetcher(l);
    await p.prefetch("/daily/leaderboard/large?x=1#y");
    expect(l["/daily/leaderboard"]).toHaveBeenCalledTimes(1);
    expect(l["/daily"]).not.toHaveBeenCalled();
    expect(p.isLoaded("/daily/leaderboard")).toBe(true);
    expect(p.isLoaded("/daily")).toBe(false);
    // "/archivefoo" is not under "/archive".
    expect(p.prefetch("/archivefoo")).toBeNull();
  });

  it("returns null for statically bundled paths, which count as loaded", () => {
    const p = createRoutePrefetcher(loaders());
    expect(p.prefetch("/menu")).toBeNull();
    expect(p.prefetch("/")).toBeNull();
    expect(p.isLoaded("/menu")).toBe(true);
  });

  it("forgets a failed load so the next intent retries it", async () => {
    const l = loaders();
    const p = createRoutePrefetcher(l);
    await p.prefetch("/broken");
    expect(p.isLoaded("/broken")).toBe(false);
    await p.prefetch("/broken");
    expect(l["/broken"]).toHaveBeenCalledTimes(2);
  });
});

describe("warmAppRoutes", () => {
  it("warms every menu destination, one at a time, when idle", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const warmed: string[] = [];
    let inFlight = 0;
    warmAppRoutes((path) => {
      expect(inFlight).toBe(0);
      inFlight++;
      warmed.push(path);
      return Promise.resolve().then(() => {
        inFlight--;
      });
    });
    expect(warmed).toEqual([]);
    await vi.runAllTimersAsync();
    expect(warmed).toEqual(APP_WARM_ROUTES);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("names only routes that have a chunk", () => {
    for (const path of APP_WARM_ROUTES) expect(isRouteLoaded(path), path).toBe(false);
  });
});
