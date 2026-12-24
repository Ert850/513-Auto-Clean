/**
 * Two vehicles, each at a time of its own ("My vehicles need separate times",
 * or "Two days" on the popup; Elijah, December 22). Both times are checked
 * before either is written, and the total is on the first event only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zonedToUtc } from "./time/zone.js";
import { priceFromWire, validateWire, type WireCart } from "./server-entry.js";
// @ts-expect-error: plain ESM Netlify function, no types
import { handler } from "../../netlify/functions/send-confirmation.mjs";

const DAY = 86_400_000;
const local = new Date(Date.now() + 10 * DAY);
const at = (d: number, h: number) => zonedToUtc(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate() + d, h, 0, 0, "America/New_York");
const iso = (ms: number) => new Date(ms).toISOString();
type Ev = { summary: string; description: string; start: { dateTime: string }; end: { dateTime: string } };

let written: Ev[], mails: { to: string[]; subject: string; html: string }[], busy: [number, number][];
beforeEach(() => {
  written = []; mails = []; busy = [];
  for (const [k, v] of Object.entries({ GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "s", GOOGLE_OAUTH_REFRESH_TOKEN: "r",
    GOOGLE_CALENDAR_API_KEY: "k", GOOGLE_CALENDAR_ID: "jobs@x", GOOGLE_OWNER_AVAILABILITY_ID: "open@x", GOOGLE_BUSY_ONLY_CALENDAR_IDS: "",
    PERSONAL_CALENDAR_OFF: "1", DETAILERS: "", RESEND_API_KEY: "test", OWNER_EMAIL: "owner@example.com", ALL_JOBS_CALENDAR_ID: "", GOOGLE_MAPS_API_KEY: "" })) vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async (url: string, o: { method?: string; body?: string } = {}) => {
    const u = String(url), ok = (b: unknown) => new Response(JSON.stringify(b));
    if (u.includes("oauth2.googleapis.com/token")) return ok({ access_token: "t", expires_in: 3600 });
    if (u.includes("api.resend.com")) { mails.push(JSON.parse(o.body!)); return ok({ id: "m" }); }
    if (u.includes("/calendar/v3/calendars/")) {
      if (o.method === "POST") { written.push(JSON.parse(o.body!)); return ok({ id: "e" + written.length }); }
      if (u.includes("privateExtendedProperty")) return ok({ items: [] });
      if (u.includes(encodeURIComponent("open@x"))) {
        return ok({ items: [-1, 0, 1, 2, 3].map((d) => ({ id: "o" + d, summary: "OPEN", start: { dateTime: iso(at(d, 8)) }, end: { dateTime: iso(at(d, 22)) } })) });
      }
      return ok({ items: busy.map(([a, z], i) => ({ id: "b" + i, summary: "Job", start: { dateTime: iso(a) }, end: { dateTime: iso(z) } })) });
    }
    return new Response("{}", { status: 500 });
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const cart = (more: object = {}) => ({
  vehicles: [{ sizeId: "small", packageIds: ["basic-interior"] }, { sizeId: "medium", packageIds: ["full-interior"] }],
  address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" },
  slot: at(0, 10), visits: 2, laterSlots: [at(1, 13)], ...more,
});
const book = async (c: object) => {
  const r = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({
    cart: c, contact: { name: "Ada", phone: "5135551212", email: "ada@example.com" }, idempotencyKey: "k-" + Math.random() }) });
  return { status: r.statusCode as number, body: JSON.parse(r.body) };
};

describe("a time for each vehicle", () => {
  it("writes one event per vehicle, each its own length, with the total once", async () => {
    const r = await book(cart());
    expect(r.status).toBe(200);
    expect(written.map((e) => Date.parse(e.start.dateTime))).toEqual([at(0, 10), at(1, 13)]);
    const mins = written.map((e) => (Date.parse(e.end.dateTime) - Date.parse(e.start.dateTime)) / 60_000);
    const priced = priceFromWire(cart() as WireCart);
    expect(mins).toEqual(priced.vehicleMinutes);
    expect(priced.vehicleMinutes.reduce((a, b) => a + b, 0)).toBe(priced.serviceDurationMin);
    expect(written.filter((e) => /TOTAL:/.test(e.description))).toHaveLength(1);
    // The form the Accounting sheet and the team app read as one booking.
    expect(written[0]!.description).toMatch(/Day 1 of 2\. This job runs/);
    expect(written[1]!.summary).toMatch(/^Day 2 of 2, Full Interior, Ada$/);
    for (const m of mails) expect(m.html, m.subject).toMatch(/ at 10am and .* at 1pm/);
    expect(mails.map((m) => m.to[0]).sort()).toEqual(["ada@example.com", "owner@example.com"]);
  });

  it("one of the two taken: nothing is written, nobody is emailed, and the form hears which", async () => {
    busy = [[at(1, 14), at(1, 16)]];
    const r = await book(cart());
    expect(r).toEqual({ status: 409, body: { error: "slot_taken", taken: true, visit: 1 } });
    expect([written.length, mails.length]).toEqual([0, 0]);
  });

  it("two times on top of each other are refused, though the calendar is empty", async () => {
    expect((await book(cart({ laterSlots: [at(0, 11)] }))).status).toBe(409);
    expect(written).toEqual([]);
  });

  it("each time's fee is on its own vehicle, and every vehicle needs a time", () => {
    const check = (more: object) => validateWire({ cart: cart(more), contact: { name: "Ada", phone: "5135551212" } }, { nowMs: Date.now(), mode: "card_only" });
    const early = priceFromWire(cart({ laterSlots: [at(1, 6)] }) as WireCart);
    const fees = early.lines.filter((l) => /fee/i.test(l.label));
    expect(fees.some((l) => /\(vehicle 2\)$/.test(l.label))).toBe(true);
    expect(fees.every((l) => /\(vehicle [12]\)$/.test(l.label))).toBe(true);
    expect(check({}).ok).toBe(true);
    for (const bad of [{ laterSlots: [] }, { laterSlots: [at(1, 9), at(2, 9)] }, { laterSlots: ["x"] }, { laterSlots: [Date.now() - DAY] },
      { visits: 1 }, { slot: null }, { laterSlots: "x" }]) expect(check(bad).ok, JSON.stringify(bad)).toBe(false);
  });
});
