/**
 * A customer asks for another time and the owner answers (December 22). The
 * real functions and Blobs package, with stand-ins for Google and Resend.
 * Nobody here is a real person.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { blobFetch, startBlobs } from "./blobsNetlify.js";
import { fakeGoogle } from "./fake-gcal.js";
import { priceFromWire, type WireCart } from "./server-entry.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
// @ts-ignore: plain ESM Netlify function, no types
import { SESSION_COOKIE, signToken } from "../../netlify/functions/_admin.mjs";
// @ts-ignore: a built bundle, no types
import { SIGNIN } from "../../netlify/functions/_pricing.mjs";
// @ts-ignore: plain ESM Netlify function, no types
import { eventDescription } from "../../netlify/functions/send-confirmation.mjs";

const H = 3_600_000, DAY = 24 * H;
const T0 = Date.parse("2027-03-02T17:00:00Z"); // a Tuesday, noon in Cincinnati
const at = (d: number, h: number) => Date.parse("2027-03-02T05:00:00Z") + d * DAY + h * H;
const JOBS = "jobs@example.com", OPEN = "open@example.com", OWNER = "owner@example.com", ANN = "ann@example.com", BEN = "ben@example.com";
const PHONE = "5135550100", KEY = "bk_test_key_1", SECRET = "x".repeat(40);
let net: Awaited<ReturnType<typeof startBlobs>>, google: ReturnType<typeof fakeGoogle>, ip = 0;

function book(startMs: number, o: { email?: string; key?: string; title?: string; more?: string } = {}) {
  const cart: WireCart = { vehicles: [{ sizeId: "medium", packageIds: ["full-interior"], addons: [] }], zip: "45220",
    address: { line1: "1 Sample St", city: "Cincinnati", region: "OH", zip: "45220" }, slot: startMs, kind: "booking", payInFull: false };
  const description: string = eventDescription({ contact: { name: "Test Person", phone: PHONE, email: o.email ?? ANN }, cart, priced: priceFromWire(cart, { nowMs: T0 }), payInFull: false, kind: "booking", extras: {} });
  return google.add(JOBS, { summary: o.title ?? "Full Interior, Test Person", description: description + (o.more ?? ""), startMs, endMs: startMs + 3 * H,
    extendedProperties: { private: { bookingKey: o.key ?? KEY, phone: PHONE } } });
}
const HOST = "513autoclean.com";
const send = async (fn: string, body: object, headers = {}, from = `203.0.113.${++ip % 250}`) => {
  const r = await net.callFunction(fn, { body, ip: from, headers: { origin: `https://${HOST}`, ...headers } });
  return { status: r.status, ...JSON.parse(r.body), cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" };
};
const me = (slot: number, o = {}) => ({ key: KEY, phone: PHONE, slot, detailer: "", ...o });
const change = (body: object, headers = {}) => send("booking-change", body, headers);
const boss = (body: object) => send("crew", body, { cookie: `${SESSION_COOKIE}=${signToken({ email: OWNER, sv: "1", exp: Date.now() + 1e9 }, SECRET)}` });
const startOf = (id: string) => Date.parse(google.cal(JOBS).events.get(id)!.start!.dateTime!);
const mailTo = (x: string) => google.emails.filter((m) => m.to[0] === x);
async function signIn(email: string) {
  await send("my-bookings", { action: "link", email });
  const token = /#t=([A-Za-z0-9_.-]+)"/.exec(mailTo(email).at(-1)!.html)![1];
  return { cookie: (await send("my-bookings", { action: "open", token })).cookie };
}
const mine = async (h: object) => JSON.parse((await net.callFunction("my-bookings", { method: "GET", headers: h as Record<string, string> })).body);

beforeEach(async () => {
  for (const [k, v] of Object.entries({ SIGNIN_SECRET: "test-secret-that-is-long-enough-for-this", RESEND_API_KEY: "re_fake", OWNER_EMAIL: OWNER,
    GOOGLE_OAUTH_CLIENT_ID: "x", GOOGLE_OAUTH_CLIENT_SECRET: "x", GOOGLE_OAUTH_REFRESH_TOKEN: "x", GOOGLE_BOOKED_CALENDAR_ID: JOBS, GOOGLE_CALENDAR_ID: JOBS,
    GOOGLE_OWNER_AVAILABILITY_ID: OPEN, GOOGLE_CALENDAR_API_KEY: "k", GOOGLE_BUSY_ONLY_CALENDAR_IDS: "", PERSONAL_CALENDAR_OFF: "1", DETAILERS: "", GOOGLE_MAPS_API_KEY: "",
    GOOGLE_CLIENT_ID: "x", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: OWNER, ALL_JOBS_CALENDAR_ID: "", GHL_PRIVATE_TOKEN: "" })) vi.stubEnv(k, v);
  await net?.stop().catch(() => {});
  net = await startBlobs();
  google = fakeGoogle();
  google.cal(JOBS);
  for (let d = 0; d < 40; d++) google.add(OPEN, { summary: "OPEN", startMs: at(d, 8), endMs: at(d, 20) });
  google.install();
  const g = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    String(url instanceof Request ? url.url : url).startsWith(net.url) ? blobFetch(url, init) : g(url as string, init));
  SIGNIN.enabled = true;
  resetRateLimits();
  for (const m of ["log", "error", "warn"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  const { getStore } = await import("@netlify/blobs");
  await net.callFunction("booking-change", { body: {} }); // sets the Blobs context
  await getStore({ name: "admin-team", consistency: "strong" }).setJSON("people", { [OWNER]: { name: "Owner", totp: "t", sv: "1" } });
  google.calls.length = 0;
});
afterAll(async () => { SIGNIN.enabled = false; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); await net.stop(); });

describe("asking for another time", () => {
  it("waits for the owner: the calendar isn't touched, the owner hears once", async () => {
    const ev = book(at(5, 10));
    const t = await change({ action: "times", ...me(at(5, 10)) });
    expect(t.status).toBe(200);
    expect(t.times).toContain(at(7, 13));
    expect(t.times).toContain(at(5, 11)); // its own time isn't in its way
    expect(t.times).not.toContain(at(5, 10));
    expect(Math.min(...t.times)).toBeGreaterThanOrEqual(T0 + DAY);
    const r = await change({ action: "ask", toMs: at(7, 13), note: "Add <b>pet hair</b>", ...me(at(5, 10)) });
    expect(r).toMatchObject({ status: 200, change: { toMs: at(7, 13), state: "waiting" } });
    expect(google.writes()).toEqual([]);
    expect(startOf(ev.id)).toBe(at(5, 10));
    expect(mailTo(OWNER)).toHaveLength(1);
    expect(mailTo(OWNER)[0]!.html).not.toContain("<b>pet hair");
    expect(google.emails).toHaveLength(1);
  });

  it("100 submissions: no calendar write, one email, one open request", async () => {
    book(at(5, 10));
    const one = (i: number) => change({ action: "ask", toMs: at(7 + (i % 5), 13), ...me(at(5, 10)) });
    const seen = await Promise.all(Array.from({ length: 10 }, (_, i) => one(i)));
    for (let i = 10; i < 100; i++) seen.push(await one(i));
    expect(seen.filter((r) => r.status === 200).length).toBeLessThanOrEqual(5);
    expect(seen.filter((r) => r.status === 200).length).toBeGreaterThan(0);
    expect(google.writes()).toEqual([]);
    expect(google.emails).toHaveLength(1);
    expect((await boss({ action: "overview" })).changes).toHaveLength(1);
  }, 60_000);

  it("the newest request replaces the last, and can be taken back", async () => {
    book(at(5, 10));
    await change({ action: "ask", toMs: at(7, 13), ...me(at(5, 10)) });
    await change({ action: "ask", toMs: at(8, 9), ...me(at(5, 10)) });
    expect((await boss({ action: "overview" })).changes.map((c: { toMs: number }) => c.toMs)).toEqual([at(8, 9)]);
    expect((await change({ action: "keep", ...me(at(5, 10)) })).change).toBeNull();
    expect((await boss({ action: "overview" })).changes).toEqual([]);
    expect(google.emails).toHaveLength(1);
  });

  it("refuses a taken time, a time too soon, and a booking it can't move by itself", async () => {
    book(at(5, 10));
    google.add(JOBS, { summary: "Job", startMs: at(7, 12), endMs: at(7, 16) });
    const ask = (toMs: number, o = me(at(5, 10))) => change({ action: "ask", toMs, ...o });
    expect((await ask(at(7, 13))).error).toBe("time_taken");
    expect((await ask(at(7, 3))).error).toBe("time_taken");
    expect((await ask(T0 + 3 * H)).error).toBe("bad_time");
    expect((await ask(NaN)).error).toBe("bad_time");
    book(at(6, 10), { key: "bk_days_1", more: "\n\nDAYS\n  Day 1 of 2. This job runs over 2 days in a row; each day is its own event." });
    expect((await ask(at(8, 10), me(at(6, 10), { key: "bk_days_1" }))).error).toBe("call_us");
    book(T0 + 5 * H, { key: "bk_soon_1" });
    expect((await ask(at(8, 10), me(T0 + 5 * H, { key: "bk_soon_1" }))).error).toBe("call_us");
    google.cal(OPEN).failList = true;
    expect((await ask(at(8, 10))).status).toBe(503);
    expect(google.writes()).toEqual([]);
    expect(google.emails).toEqual([]);
  });

  it("only the person who booked", async () => {
    book(at(5, 10));
    for (const o of [{ phone: "5135550199" }, { key: "bk_other_1" }, { detailer: "kris" }, { slot: at(20, 10) }]) {
      expect(await change({ action: "ask", toMs: at(7, 13), ...me(at(5, 10), o) })).toMatchObject({ status: 404, error: "call_us" });
    }
    expect((await change({ action: "ask", toMs: at(7, 13), ...me(at(5, 10)) }, { origin: "https://evil.example" })).status).toBe(403);
    const ben = await (async () => { book(at(9, 10), { email: BEN, key: "bk_ben_1" }); return signIn(BEN); })();
    const annId = (await mine(await signIn(ANN))).upcoming[0].id;
    expect((await change({ action: "ask", id: annId, toMs: at(7, 13) }, ben)).status).toBe(404);
    expect((await change({ action: "ask", id: annId, toMs: at(7, 13) })).status).toBe(404);
    expect(google.writes()).toEqual([]);
  });
});

describe("My bookings", () => {
  it("shows the request as waiting beside the time still held", async () => {
    book(at(5, 10));
    const ann = await signIn(ANN);
    const b = (await mine(ann)).upcoming[0];
    expect(b).toMatchObject({ canChange: true, change: null });
    expect(b.id).toMatch(/^[a-f0-9]{24}$/);
    expect((await change({ action: "ask", id: b.id, toMs: at(7, 13) }, ann)).status).toBe(200);
    expect((await mine(ann)).upcoming[0]).toMatchObject({ startMs: at(5, 10), change: { toMs: at(7, 13), state: "waiting" } });
  });
});

describe("the owner answers", () => {
  const ask = async () => {
    const ev = book(at(5, 10));
    await change({ action: "ask", toMs: at(7, 13), note: "private words", ...me(at(5, 10)) });
    const c = (await boss({ action: "overview" })).changes[0];
    return { ev, c };
  };
  it("yes moves it once, keeps its length, and tells the customer", async () => {
    const { ev, c } = await ask();
    const two = await Promise.all([1, 2].map(() => boss({ action: "change_decide", id: c.id, at: c.at, yes: true })));
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(google.writes().map((w) => w.method)).toEqual(["PATCH"]);
    expect(startOf(ev.id)).toBe(at(7, 13));
    expect(Date.parse(google.cal(JOBS).events.get(ev.id)!.end!.dateTime!) - at(7, 13)).toBe(3 * H);
    expect(google.cal(JOBS).events.get(ev.id)!.description).toContain("TOTAL");
    expect(mailTo(ANN)).toHaveLength(1);
    expect(mailTo(ANN)[0]!.html).not.toContain("private words");
    expect((await boss({ action: "overview" })).changes).toEqual([]);
  });
  it("yes also gives the job's GoHighLevel card the new time, to be tried again if GHL is down", async () => {
    const { ev, c } = await ask();
    for (const [k, v] of Object.entries({ GHL_FEED: "on", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "l" })) vi.stubEnv(k, v);
    // @ts-expect-error: plain ESM Netlify function, no types
    const { openStore } = await import("../../netlify/functions/_store.mjs");
    const note = { kind: "job", id: ev.id, name: "Ann Test", phone: "5135550101", at: Date.now(), slotMs: at(5, 10), made: true, contactId: "c1", cardId: "o1", tries: 0 };
    for (const live of [true, false]) await openStore("ghl-feed", { live }).setJSON(`job/${ev.id}`, note);
    expect(await boss({ action: "change_decide", id: c.id, at: c.at, yes: true })).toMatchObject({ status: 200, state: "approved" });
    const got = (await Promise.all([true, false].map((live) => openStore("ghl-feed", { live }).get(`job/${ev.id}`, { type: "json" })))).filter((x: any) => x.move);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ slotMs: at(7, 13), move: { yes: true, mailed: true } });
  });
  it("no leaves the calendar alone and says so", async () => {
    const { ev, c } = await ask();
    expect(await boss({ action: "change_decide", id: c.id, at: c.at, yes: false })).toMatchObject({ status: 200, state: "declined", mailed: true });
    expect(google.writes()).toEqual([]);
    expect(startOf(ev.id)).toBe(at(5, 10));
    expect((await change({ action: "times", ...me(at(5, 10)) })).change.state).toBe("declined");
  });
  it("never moves onto a time taken since, a newer request, or a booking moved by hand", async () => {
    const { ev, c } = await ask();
    const yes = (when = c.at) => boss({ action: "change_decide", id: c.id, at: when, yes: true });
    const job = google.add(JOBS, { summary: "Job", startMs: at(7, 12), endMs: at(7, 16) });
    expect((await yes()).error).toBe("time_taken");
    google.cal(JOBS).events.delete(job.id);
    vi.setSystemTime(T0 + 60_000);
    await change({ action: "ask", toMs: at(8, 9), ...me(at(5, 10)) });
    expect((await yes()).error).toBe("change_gone");
    google.cal(JOBS).events.get(ev.id)!.start = { dateTime: new Date(at(6, 10)).toISOString() };
    expect((await yes((await boss({ action: "overview" })).changes[0].at)).error).toBe("change_moved");
    expect(google.writes()).toEqual([]);
    expect(mailTo(ANN)).toEqual([]);
  });
  it("stays open when Google refuses the move", async () => {
    const { c } = await ask();
    google.cal(JOBS).failWrite = true;
    expect((await boss({ action: "change_decide", id: c.id, at: c.at, yes: true })).error).toBe("calendar_down");
    expect((await boss({ action: "overview" })).changes).toHaveLength(1);
    expect(mailTo(ANN)).toEqual([]);
    google.cal(JOBS).failWrite = false;
    expect((await boss({ action: "change_decide", id: c.id, at: c.at, yes: true })).state).toBe("approved");
  });
});
