import { afterEach, describe, expect, it, vi } from "vitest";
import { AB_AUTO, AB_TESTS, EMPTY_AB, chanceBest, decide, nextInQueue, resolveTests, type AbTest } from "./abTests.js";

const DAY = 86_400_000;
const T: AbTest = { id: "t", status: "queued", versions: { a: 50, b: 50 } };
const c = (sa: number, ka: number, sb: number, kb: number, la = 5, lb = 5) => ({ a: { see: sa, click: ka, lead: la }, b: { see: sb, click: kb, lead: lb } });

describe("self-running website tests (docs/AB-TESTING.md)", () => {
  it("the chances are sensible and add up", () => {
    const even = chanceBest([{ hits: 20, of: 200 }, { hits: 20, of: 200 }]);
    expect(even[0]).toBeCloseTo(0.5, 2);
    const clear = chanceBest([{ hits: 10, of: 300 }, { hits: 45, of: 300 }]);
    expect(clear[1]).toBeGreaterThan(0.999);
    expect(clear[0]! + clear[1]!).toBeCloseTo(1, 6);
    expect(chanceBest([{ hits: 0, of: 0 }, { hits: 0, of: 0 }])[0]).toBeCloseTo(0.5, 2);
  });
  it("waits for two weeks, whole weeks and enough visitors", () => {
    const won = c(400, 40, 400, 80);
    expect(decide(T, won, 0, 7 * DAY)).toBeNull();
    expect(decide(T, won, 0, 16 * DAY)).toBeNull();
    expect(decide(T, c(100, 5, 100, 30), 0, 14 * DAY)).toBeNull();
    expect(decide(T, won, 0, 14 * DAY)).toEqual({ winner: "b", why: "clear" });
    // The nightly check runs a few minutes early some nights.
    expect(decide(T, won, 0, 14 * DAY - 30 * 60_000)).toEqual({ winner: "b", why: "clear" });
  });
  it("at the last week it takes a fair lean, and otherwise keeps the first", () => {
    expect(decide(T, c(120, 12, 120, 19), 0, 42 * DAY)).toEqual({ winner: "b", why: "lean" });
    expect(decide(T, c(400, 40, 400, 41), 0, 42 * DAY)).toEqual({ winner: "a", why: "same" });
    expect(decide(T, c(0, 0, 0, 0, 0, 0), 0, 42 * DAY)).toEqual({ winner: "a", why: "same" });
  });
  it("more taps don't win if fewer turn into bookings, and a broken split never wins", () => {
    expect(decide(T, c(500, 50, 500, 100, 40, 15), 0, 14 * DAY)).toEqual({ winner: "a", why: "bookings" });
    expect(decide(T, c(700, 50, 300, 90), 0, 14 * DAY)).toEqual({ winner: "a", why: "uneven" });
  });
  it("one at a time, in order, and a test started by hand goes first", () => {
    const list: AbTest[] = [T, { ...T, id: "u" }];
    expect(nextInQueue(list, EMPTY_AB)).toBe("t");
    const done = { ...EMPTY_AB, done: { t: { winner: "b", why: "clear" as const, counts: {}, startedAt: 0, endedAt: 1 } } };
    expect(nextInQueue(list, done)).toBe("u");
    expect(nextInQueue(list, { ...EMPTY_AB, paused: true })).toBeNull();
    expect(nextInQueue([{ ...T, id: "m", status: "running" }, ...list], EMPTY_AB)).toBeNull();
    expect(resolveTests(list, { ...done, current: { id: "u", startedAt: 0 } }).map((t) => [t.status, t.winner])).toEqual([["ended", "b"], ["running", undefined]]);
    expect(resolveTests(list, null).map((t) => t.status)).toEqual(["off", "off"]);
    expect(resolveTests(list, null, true).map((t) => t.status)).toEqual(["running", "off"]);
  });
});

function memStore() {
  const m = new Map<string, string>(), tag = new Map<string, number>();
  let n = 0;
  return {
    m,
    get: async (k: string) => (m.has(k) ? JSON.parse(m.get(k)!) : null),
    getWithMetadata: async (k: string) => (m.has(k) ? { data: JSON.parse(m.get(k)!), etag: String(tag.get(k)) } : null),
    setJSON: async (k: string, v: unknown, o: { onlyIfMatch?: string; onlyIfNew?: boolean } = {}) => {
      if ((o.onlyIfNew && m.has(k)) || (o.onlyIfMatch && o.onlyIfMatch !== String(tag.get(k)))) return { modified: false };
      m.set(k, JSON.stringify(v)); tag.set(k, ++n); return { modified: true };
    },
    set: async (k: string, v: string) => { m.set(k, v); },
    delete: async (k: string) => { m.delete(k); },
    list: async ({ prefix }: { prefix: string }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
  };
}

describe("the nightly check", () => {
  afterEach(() => vi.unstubAllGlobals());
  const env = { GIFT_REBUILD_HOOK: "https://api.netlify.com/build_hooks/abc123" };
  const queue = AB_TESTS.filter((t) => t.status === "queued");
  const load = async () => ({
    ...(await import("../../../netlify/functions/ab-nightly.mjs" as string)),
    ...(await import("../../../netlify/functions/_ab.mjs" as string)),
  });

  it("does nothing without the build hook", async () => {
    const { run } = await load();
    const store = memStore();
    expect(await run({ store, env: {}, site: "https://x.test", now: 0 })).toBe("no build hook");
    expect(store.m.size).toBe(0);
  });

  it("ends a won test, starts the next, clears the entries and rebuilds once", async () => {
    const { run, changeState, addEvent, endTest, loadState } = await load();
    const store = memStore(), t = queue[0]!, [a, b] = Object.keys(t.versions) as [string, string];
    await changeState(store, (s: object) => ({ ...s, rev: 4, current: { id: t.id, startedAt: 0 } }));
    for (let i = 0; i < AB_AUTO.minVisitors + 50; i++) {
      await addEvent(store, t.id, a, "see"); await addEvent(store, t.id, b, "see");
      if (i % 10 === 0) await addEvent(store, t.id, a, "click");
      if (i % 3 === 0) await addEvent(store, t.id, b, "click");
    }
    const calls: string[] = [];
    let shown = 4;
    vi.stubGlobal("fetch", async (u: string, o?: { method: string }) => {
      calls.push(`${o?.method ?? "GET"} ${new URL(u).host}`);
      return { ok: true, text: async () => `window.AC_EXPERIMENTS_REV = ${shown};` };
    });
    expect(await run({ store, env, site: "https://x.test", now: 14 * DAY })).toBe("rebuilding");
    const s = await loadState(store);
    expect(s.done[t.id]).toMatchObject({ winner: b, why: "clear", counts: { [b]: { see: AB_AUTO.minVisitors + 50 } } });
    // hero-headline runs by hand now, so nothing starts until it ends.
    expect(s.current).toBeNull();
    expect([...store.m.keys()].filter((k) => k.startsWith("e/"))).toEqual([]);
    expect(calls).toEqual(["GET x.test", "POST api.netlify.com"]);
    shown = s.rev;
    expect(await run({ store, env, site: "https://x.test", now: 15 * DAY })).toBe("nothing to change");
    // Ending it twice changes nothing.
    await endTest(store, t.id, { winner: a, why: "owner" }, {}, 1);
    expect((await loadState(store)).done[t.id].winner).toBe(b);
  });
});
