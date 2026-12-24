/**
 * Bookings, requests and the working day reaching GoHighLevel by themselves
 * (netlify/functions/_ghl.mjs, _sync.mjs, _ownertexts.mjs, lead.mjs), against
 * a stand-in GHL and store. Every person is made up; nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: ({ name }: { name: string }) => {
    const k = (x: string) => `${name}|${x}`;
    return {
      get: async (x: string) => (blob.has(k(x)) ? JSON.parse(blob.get(k(x))!.v) : null),
      getWithMetadata: async (x: string) => (blob.has(k(x)) ? { data: JSON.parse(blob.get(k(x))!.v), etag: blob.get(k(x))!.etag } : null),
      setJSON: async (x: string, v: unknown, o: any = {}) => {
        const have = blob.get(k(x));
        if ((o.onlyIfNew && have) || (o.onlyIfMatch && have?.etag !== o.onlyIfMatch)) return { modified: false };
        const etag = `e${++tick}`;
        blob.set(k(x), { v: JSON.stringify(v), etag });
        return { modified: true, etag };
      },
      delete: async (x: string) => { blob.delete(k(x)); },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.length + 1) })) }),
    };
  },
}));
import { getStore } from "@netlify/blobs";
// @ts-expect-error: plain ESM Netlify function, no types
import * as G from "../../netlify/functions/_ghl.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { moveCard } from "../../netlify/functions/_sync.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { ownerText } from "../../netlify/functions/_ownertexts.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { siteEnv } from "../../netlify/functions/_store.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { lead } from "../../netlify/functions/lead.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { handler } from "../../netlify/functions/send-confirmation.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { capture } from "../../netlify/functions/cart-capture.mjs";
import { fakeGoogle } from "./fake-gcal.js";
import { localDayStart, localTimeOnDay } from "./time/zone.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";

const NOW = Date.parse("2027-01-12T17:00:00Z"), MIN = 60_000, DAY = 86_400_000;
const STAGES = ["Booked", "Confirmed", "In Progress", "Completed", "Paid", "Cancelled"];
const ENV: any = { GHL_FEED: "on", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "loc" };
const store: any = getStore({ name: "ghl-feed" } as any);

let w: any;
/** `fail(method, path)` returns a status, or "lost" when GHL did it but the answer never came. */
function world() {
  w = { contacts: [] as any[], cards: [] as any[], calls: [] as string[], fail: () => 0 };
  const res = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s });
  const pipes = [{ id: "p1", name: "Website bookings", stages: STAGES.map((name) => ({ id: `s-${name}`, name })) }, { id: "p2", name: "Leads", stages: ["New", "Quote sent", "Booked", "Not now"].map((name) => ({ id: `l-${name}`, name })) }];
  vi.stubGlobal("fetch", async (url: string, init: any = {}) => {
    const u = new URL(url), m = init.method || "GET", b = init.body ? JSON.parse(init.body) : {}, p = u.pathname, q = u.searchParams;
    if (u.host !== "services.leadconnectorhq.com") throw new Error(`unexpected fetch ${url}`);
    w.calls.push(`${m} ${p}`);
    const f = w.fail(m, p);
    if (typeof f === "number" && f) return res(f, { message: "pat@example.com is wrong" });
    const done = (s: number, x: unknown) => { if (f === "lost") throw new TypeError("network"); return res(s, x); };
    if (p === "/opportunities/pipelines") return done(200, { pipelines: pipes });
    if (p === "/contacts/upsert") {
      const old = w.contacts.find((c: any) => (b.phone && c.phone === b.phone) || (b.email && c.email === b.email));
      if (old) { Object.assign(old, b, { phone: old.phone || b.phone, tags: old.tags }); return done(201, { new: false, contact: old }); }
      const c = { id: `c${w.contacts.length + 1}`, tags: [], ...b }; w.contacts.push(c);
      return done(201, { new: true, contact: c });
    }
    if (p === "/contacts/search/duplicate") return done(200, { contact: w.contacts.find((c: any) => (q.get("number") ? c.phone === q.get("number") : c.email === q.get("email"))) ?? null });
    const t = /^\/contacts\/([^/]+)(\/tags)?$/.exec(p);
    if (t) {
      const c = w.contacts.find((x: any) => x.id === t[1]);
      if (t[2]) c.tags = m === "DELETE" ? c.tags.filter((x: string) => !b.tags.includes(x)) : [...new Set([...c.tags, ...b.tags])];
      else if (m === "PUT") Object.assign(c, b);
      return done(200, { contact: c });
    }
    if (p === "/opportunities/" && m === "POST") { const c = { ...b, id: `o${w.cards.length + 1}`, moves: [] as string[] }; w.cards.push(c); return done(201, { opportunity: c }); }
    if (p === "/opportunities/search") return done(200, { opportunities: w.cards.filter((c: any) => c.contactId === q.get("contactId") && c.pipelineId === q.get("pipelineId")) });
    const c = w.cards.find((x: any) => p === `/opportunities/${x.id}`);
    if (c && m === "PUT") { if (b.pipelineStageId) c.moves.push(b.pipelineStageId.slice(2)); Object.assign(c, b); }
    return c ? done(200, { opportunity: c }) : res(404, {});
  });
}
const booking = (o: any = {}, now = NOW) => G.bookingNote({ contact: { name: "Pat Example", phone: "(513) 555-0101", email: "pat@example.com" }, address: { line1: "1 Sample St", city: "Cincinnati", region: "OH", zip: "45202" }, consent: { sms: true, marketing: false }, title: "Full Interior, Pat Example", slotMs: NOW + 5 * DAY, totalCents: 23500, detailerName: "Kris", key: "bk1", eventId: "ev1", packages: ["Full Interior"], vehicles: 1, told: true, ...o }, now);
const quote = (o: any = {}, now = NOW) => G.leadNote({ what: "quote", name: "Pat Example", phone: "5135550101", email: "pat@example.com", asked: "Stained seats", consent: { sms: false, marketing: false }, source: "Contact form", ...o }, now);
const feed = (x: any, env = ENV, now = NOW) => G.feedNew(store, env, x, { now });
const drain = (now: number, env = ENV, o = {}) => G.drain(store, env, { now, ...o });
const stage = (i = 0) => w.cards[i].pipelineStageId.slice(2);
const put = (i: number, name: string) => { w.cards[i].pipelineStageId = `s-${name}`; };
const field = (key: string, i = 0) => w.cards[i].customFields.find((f: any) => f.key === key)?.fieldValue;

beforeEach(() => {
  blob.clear(); resetRateLimits(); world();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("who is sent", () => {
  it("off, or without its keys: nothing sent and nothing written down", async () => {
    for (const e of [{ ...ENV, GHL_FEED: "" }, { ...ENV, GHL_FEED: "yes" }, { ...ENV, GHL_PRIVATE_TOKEN: "" }]) expect(await feed(booking(), e)).toBe("not_sent");
    expect(w.calls).toEqual([]); expect(blob.size).toBe(0);
  });
  it("test: only when every phone and email given is on the list, and strangers aren't kept for later", async () => {
    const env = { ...ENV, GHL_FEED: "test", GHL_TEST_ALLOW: "+1 (513) 555-0101, Pat@Example.com" };
    expect(await feed(booking({ contact: { name: "A Stranger", phone: "5135550199", email: "" } }), env)).toBe("not_sent");
    expect(await feed(booking({ contact: { name: "A Stranger", phone: "5135550101", email: "stranger@example.com" } }), env)).toBe("not_sent");
    expect(await feed(booking(), { ...env, GHL_TEST_ALLOW: "" })).toBe("not_sent");
    expect(w.calls).toEqual([]); expect(blob.size).toBe(0);
    expect(await feed(booking(), env)).toBe("sent");
    expect(w.cards).toHaveLength(1);
  });
  it("test: a match in GHL with someone else's details is left alone", async () => {
    w.contacts.push({ id: "c1", phone: "+15135550101", email: "stranger@example.com", tags: [] });
    const env = { ...ENV, GHL_FEED: "test", GHL_TEST_ALLOW: "5135550101" };
    await feed(quote({ email: "" }), env);
    expect(w.contacts[0].tags).toEqual([]);
    expect(await moveCard(env, { id: "x", phone: "5135550199" }, "completed", store)).toBe("not on the test list");
  });
});

describe("a booking", () => {
  it("makes the contact, the answers and the card, and keeps no more than it needs", async () => {
    expect(await feed(booking())).toBe("sent");
    expect(w.contacts[0].tags).toEqual([G.SERVICE_TAG]);
    expect(stage()).toBe("Booked");
    expect(field("booking_state")).toBe("confirmed"); expect(field("day_before_kind")).toBe("full");
    const note = await store.get("job/ev1");
    expect(note).toMatchObject({ made: true, contactId: "c1", cardId: "o1" });
    expect(note).not.toHaveProperty("address");
  });
  it("sent twice is one card", async () => {
    await feed(booking()); expect(await feed(booking())).toBe("known");
    await drain(NOW + 5 * MIN);
    expect(w.cards).toHaveLength(1);
  });
  it("GHL down: kept, tried again further apart, then made once", async () => {
    w.fail = () => 500;
    expect(await feed(booking())).toBe("kept");
    expect((await store.get("job/ev1")).error).toBe("contacts 500");
    const n = w.calls.length; await drain(NOW + MIN); expect(w.calls.length).toBe(n);
    w.fail = () => 0;
    await drain(NOW + 5 * MIN); await drain(NOW + 30 * MIN);
    expect(w.cards).toHaveLength(1);
  });
  it("the card was made but the answer was lost: the next try finds it", async () => {
    w.fail = (m: string, p: string) => (m === "POST" && p === "/opportunities/" ? "lost" : 0);
    expect(await feed(booking())).toBe("kept"); expect(w.cards).toHaveLength(1);
    w.fail = () => 0;
    await drain(NOW + 5 * MIN);
    expect(w.cards).toHaveLength(1);
    expect(await store.get("job/ev1")).toMatchObject({ made: true, cardId: "o1" });
  });
  it("too many requests stops the run, not just the one", async () => {
    w.fail = () => 500;
    await feed(booking()); await feed(booking({ eventId: "ev2", key: "bk2" }));
    w.fail = () => 429; w.calls.length = 0;
    await drain(NOW + 5 * MIN);
    expect(w.calls).toHaveLength(1);
  });
  it("the owner hears once after an hour, and it stops after three days", async () => {
    w.fail = () => 500; await feed(booking());
    const tell = vi.fn(async () => true);
    await drain(NOW + 30 * MIN, ENV, { tell }); expect(tell).not.toHaveBeenCalled();
    await drain(NOW + 90 * MIN, ENV, { tell }); await drain(NOW + 9 * 60 * MIN, ENV, { tell });
    expect(tell).toHaveBeenCalledTimes(1);
    await drain(NOW + 4 * DAY); const n = w.calls.length; await drain(NOW + 4.9 * DAY);
    expect(w.calls.length).toBe(n);
  });
  it("two runs at once make one card", async () => {
    w.fail = () => 500; await feed(booking()); w.fail = () => 0;
    await Promise.all([drain(NOW + 5 * MIN), drain(NOW + 5 * MIN)]);
    expect(w.cards).toHaveLength(1);
  });
  it("also moves their open lead to Booked", async () => {
    w.contacts.push({ id: "c1", phone: "+15135550101", tags: [] });
    w.cards.push({ id: "o1", contactId: "c1", pipelineId: "p2", pipelineStageId: "l-New", moves: [] });
    await feed(booking());
    expect(w.cards[0].moves).toEqual(["Booked"]);
  });
});

describe("the two yeses", () => {
  it("stay apart, both ways, and other tags are never touched", async () => {
    w.contacts.push({ id: "c1", phone: "+15135550101", tags: ["vip", G.SERVICE_TAG] });
    await feed(booking({ consent: { sms: false, marketing: true } }));
    expect(w.contacts[0].tags.sort()).toEqual([G.MARKETING_TAG, "vip"].sort());
  });
  it("an older booking that gets through late never undoes a newer answer", async () => {
    w.fail = () => 500; await feed(booking({ consent: { sms: true, marketing: true } })); w.fail = () => 0;
    await feed(booking({ eventId: "ev2", key: "bk2", consent: {} }, NOW + MIN), ENV, NOW + MIN);
    await drain(NOW + 10 * MIN);
    expect(w.cards).toHaveLength(2); expect(w.contacts[0].tags).toEqual([]);
  });
  it("an email that belongs to another phone doesn't pass a yes to texts to that phone", async () => {
    w.contacts.push({ id: "c1", phone: "+15135550777", email: "pat@example.com", tags: [] });
    await feed(booking());
    expect(w.contacts[0].tags).not.toContain(G.SERVICE_TAG);
  });
  it("a form's empty box takes nothing away; a tick adds", async () => {
    w.contacts.push({ id: "c1", firstName: "Patricia", phone: "+15135550101", tags: [G.SERVICE_TAG] });
    await feed(quote());
    expect(w.contacts[0]).toMatchObject({ firstName: "Patricia", tags: [G.SERVICE_TAG, "quote request"] });
    await feed(quote({ asked: "More", consent: { sms: false, marketing: true } }));
    expect(w.contacts[0].tags).toContain(G.MARKETING_TAG);
  });
});

describe("requests and unfinished bookings", () => {
  const ask = (body: any, headers: any = { origin: "https://x.test", host: "x.test" }) => lead({ httpMethod: "POST", headers, body: JSON.stringify(body), live: true }).then((r: any) => ({ status: r.statusCode, ...JSON.parse(r.body) }));
  it("a quote form: contact, tag and what they asked, once however often it is sent", async () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v as string);
    const body = { name: "Pat Example", phone: "513-555-0101", message: "Stained seats", vehicle: "2019 CR-V", sms: true };
    expect(await ask(body)).toMatchObject({ saved: true }); expect(await ask(body)).toMatchObject({ saved: true });
    expect(w.contacts).toHaveLength(1);
    expect(w.contacts[0].tags.sort()).toEqual([G.SERVICE_TAG, "quote request"].sort());
    expect(w.contacts[0].customFields.find((f: any) => f.key === "asked_for").fieldValue).toBe("Stained seats\nVehicle: 2019 CR-V");
    expect(w.calls.filter((c: string) => c === "POST /contacts/upsert")).toHaveLength(1);
    expect(await ask({ ...body, name: "" })).toMatchObject({ saved: false });
    expect((await ask(body, { origin: "https://evil.test", host: "x.test" })).status).toBe(403);
  });
  it("switched off, the form says so and nothing is kept", async () => {
    vi.stubEnv("GHL_FEED", "");
    expect(await ask({ name: "Pat", phone: "5135550101" })).toMatchObject({ saved: false }); expect(blob.size).toBe(0);
  });
  it("an unfinished booking is a tag, and nothing at all once they have booked", async () => {
    const x = quote({ what: "unfinished", consent: null });
    w.fail = () => 500; await feed(x); w.fail = () => 0;
    await feed(booking({}, NOW + MIN), ENV, NOW + MIN);
    await drain(NOW + 10 * MIN);
    expect(w.contacts[0].tags).toEqual([G.SERVICE_TAG]);
    await feed(quote({ what: "unfinished", consent: null, asked: "again" }, NOW + DAY), ENV, NOW + DAY);
    expect(w.contacts[0].tags).toContain("unfinished booking"); expect(w.contacts[0].tags).toContain(G.SERVICE_TAG);
  });
});

describe("after the booking", () => {
  const job = { id: "ev1", phone: "5135550101", day: "2027-01-17" };
  it("a tap that comes before its card waits, then lands on the right one", async () => {
    w.fail = () => 500; await feed(booking()); w.fail = () => 0;
    await expect(moveCard(ENV, job, "completed", store)).rejects.toThrow("isn't made yet");
    await drain(NOW + 5 * MIN); await feed(booking({ eventId: "ev2", key: "bk2" }));
    expect(await moveCard(ENV, job, "paid", store)).toBe("moved");
    expect(w.cards[0].moves).toEqual(["Completed", "Paid"]); expect(w.cards[1].moves).toEqual([]);
  });
  it("a new time: fields first, back to Booked, a pause, then Confirmed, quietly if an email said so", async () => {
    await feed(booking({ consent: {} })); put(0, "Confirmed");
    const to = NOW + 8 * DAY;
    expect(await G.feedMove(store, ENV, "ev1", to, { yes: true, mailed: true }, NOW)).toBe(true);
    await drain(NOW); expect(w.cards[0].moves).toEqual(["Booked"]); expect(field("job_start_time")).toBe(new Date(to).toISOString());
    await drain(NOW + 30_000); expect(w.cards[0].moves).toEqual(["Booked"]);
    await drain(NOW + 2 * MIN); expect(w.cards[0].moves).toEqual(["Booked", "Confirmed"]);
    expect(w.contacts[0].tags).toEqual(["confirmed online"]);
  });
  it("cancelled wins over anything waiting, stays cancelled, and never undoes a finished job", async () => {
    await feed(booking()); put(0, "Confirmed");
    await G.feedMove(store, ENV, "ev1", NOW + 8 * DAY, { yes: true }, NOW); await G.feedCancel(store, ENV, "ev1", NOW);
    await drain(NOW); await drain(NOW + 5 * MIN);
    expect(w.cards[0].moves).toEqual(["Cancelled"]); expect(await moveCard(ENV, job, "in progress", store)).toBe("cancelled");
    await feed(booking({ eventId: "ev2", key: "bk2" })); put(1, "Paid");
    await G.feedCancel(store, ENV, "ev2", NOW); await drain(NOW + MIN);
    expect(stage(1)).toBe("Paid");
  });
  it("cancelled before GHL ever heard of it: no card", async () => {
    w.fail = () => 500; await feed(booking()); w.fail = () => 0;
    await G.feedCancel(store, ENV, "ev1", NOW); await drain(NOW + 5 * MIN);
    expect(w.cards).toHaveLength(0);
  });
  it("GHL down during a cancel: tried again", async () => {
    await feed(booking()); await G.feedCancel(store, ENV, "ev1", NOW);
    w.fail = () => 503; await drain(NOW); w.fail = () => 0; await drain(NOW + 5 * MIN);
    expect(stage()).toBe("Cancelled");
  });
});

describe("jobs moved or deleted on the calendar itself", () => {
  let cal: Record<string, any>, down = false;
  beforeEach(() => {
    for (const [k, v] of Object.entries({ GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c", GOOGLE_BOOKED_CALENDAR_ID: "jobs@x" })) vi.stubEnv(k, v);
    cal = {}; down = false;
    const ghl = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: any, init: any) => {
      const u = new URL(String(url));
      if (u.host === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
      if (u.host !== "www.googleapis.com") return ghl(url, init);
      const e = cal[u.pathname.split("/").at(-1)!];
      return down ? new Response("{}", { status: 500 }) : e ? new Response(JSON.stringify(e)) : new Response("{}", { status: 404 });
    });
  });
  const at = (ms: number) => ({ id: "ev1", status: "confirmed", start: { dateTime: new Date(ms).toISOString() } });
  const look = async (now: number) => { await G.follow(store, ENV, { now }); await drain(now); };
  it("moved: the card follows after two looks, and the customer hears nothing", async () => {
    await feed(booking()); put(0, "Confirmed"); cal.ev1 = at(NOW + 6 * DAY);
    await look(NOW); expect(w.cards[0].moves).toEqual([]);
    await look(NOW + 5 * MIN); await look(NOW + 10 * MIN);
    expect(w.cards[0].moves).toEqual(["Booked", "Confirmed"]); expect(w.contacts[0].tags).toContain("confirmed online");
    expect(field("job_start_time")).toBe(new Date(NOW + 6 * DAY).toISOString());
  });
  it("deleted: Cancelled after two looks, never while Google is down", async () => {
    await feed(booking()); put(0, "Confirmed"); down = true;
    await look(NOW); await look(NOW + 5 * MIN); expect(w.cards[0].moves).toEqual([]);
    down = false; await look(NOW + 10 * MIN); await look(NOW + 15 * MIN);
    expect(w.cards[0].moves).toEqual(["Cancelled"]);
  });
  it("many gone at once is somebody's mistake, so none are cancelled", async () => {
    for (let i = 1; i <= 4; i++) await feed(booking({ eventId: `ev${i}`, key: `bk${i}` }));
    await look(NOW); await look(NOW + 5 * MIN);
    expect(w.cards.every((c: any) => !c.moves.length)).toBe(true);
  });
});

describe("a test copy of the site can't touch real customers, whatever is typed in Netlify", () => {
  const live = { STRIPE_SECRET_KEY: "sk_live_x", PAYPAL_ENV: "live", PAYPAL_CLIENT_ID: "a", PAYPAL_CLIENT_SECRET: "b", GHL_FEED: "on", OTHER: "1" };
  const at = (host: string, env: any = live) => siteEnv({ headers: { host } }, env);
  const preview = "deploy-preview-24--513-auto-clean.netlify.app";
  it("live keys count as none, and everyone counts as the test list", () => {
    expect(at(preview)).toEqual({ GHL_FEED: "test", OTHER: "1" });
    expect(at(preview, { ...live, STRIPE_SECRET_KEY: "rk_live_x" }).STRIPE_SECRET_KEY).toBeUndefined();
  });
  it("test keys work there", () => {
    const test = { STRIPE_SECRET_KEY: "sk_test_x", PAYPAL_ENV: "sandbox", PAYPAL_CLIENT_ID: "a", PAYPAL_CLIENT_SECRET: "b", GHL_FEED: "test" };
    expect(at(preview, test)).toEqual(test);
  });
  it("the site's own domain is left exactly as it is", () => {
    for (const h of ["513autoclean.com", "www.513autoclean.com", ""]) expect(at(h)).toBe(live);
  });
  it("a request on a preview with the feed on reaches nobody who isn't on the list", async () => {
    for (const [k, v] of Object.entries({ ...ENV, GHL_TEST_ALLOW: "5135550101" })) vi.stubEnv(k, v as string);
    const ask = async (host: string) => JSON.parse((await lead({ httpMethod: "POST", headers: { host, origin: `https://${host}` }, live: false, body: JSON.stringify({ name: "A Stranger", phone: "5135550199", email: "", message: "Hi", sms: true, marketing: true }) })).body);
    expect(await ask(preview)).toEqual({ saved: false }); expect(w.calls).toEqual([]); expect(blob.size).toBe(0);
    expect(await ask("513autoclean.com")).toEqual({ saved: true });
  });
});

describe("the apology when we didn't make it", () => {
  const ask = () => G.sorryNew(store, ENV, { id: "ev1", phone: "(513) 555-0101", name: "Pat Example", slotMs: NOW, by: "Kris" }, NOW);
  const say = (o: any = {}) => ownerText({ store, env: ENV, what: "sorry", id: "ev1", now: NOW, ...o });
  it("GoHighLevel said no: it can be sent again. No answer: it can't, because it may have gone", async () => {
    await feed(booking()); await ask(); await ask();
    expect((await G.feedState(store, ENV, NOW)).sorry).toHaveLength(1);
    w.fail = (m: string, p: string) => (p.endsWith("/tags") ? 422 : 0);
    await expect(say({ send: true })).rejects.toMatchObject({ status: 422 });
    w.fail = (m: string, p: string) => (p.endsWith("/tags") ? "lost" : 0);
    await expect(say({ send: true })).rejects.toMatchObject({ code: "maybe_sent" });
    w.fail = () => 0;
    await expect(say({ send: true })).rejects.toMatchObject({ code: "maybe_sent" });
    expect((await G.feedState(store, ENV, NOW)).sorry).toHaveLength(1);
  });
  it("two taps at once send it once", async () => {
    await feed(booking()); await ask();
    const n = w.calls.length, r = await Promise.allSettled([say({ send: true }), say({ send: true })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(w.calls.slice(n).filter((c: string) => c.endsWith("/tags"))).toHaveLength(1);
  });
});

describe("texts only the owner starts", () => {
  const say = (what: string, o: any = {}) => ownerText({ store, env: ENV, what, now: NOW, ...o });
  it("confirming shows the words first, then moves the card once", async () => {
    await feed(booking({ told: false }));
    expect((await G.feedState(store, ENV, NOW)).confirm).toEqual([{ id: "ev1", name: "Pat Example", atMs: NOW + 5 * DAY }]);
    const seen = await say("confirm", { id: "ev1" });
    expect(seen).toMatchObject({ by: "text" }); expect(seen.text).toContain("Hi Pat, your detail is confirmed for Sun, Jan 17 at 12:00 PM.");
    expect(w.cards[0].moves).toEqual([]);
    await say("confirm", { id: "ev1", send: true }); await drain(NOW);
    expect(stage()).toBe("Confirmed"); expect(w.contacts[0].tags).not.toContain("confirmed online");
    expect((await G.feedState(store, ENV, NOW)).confirm).toEqual([]);
    await expect(say("confirm", { id: "ev1", send: true })).rejects.toMatchObject({ code: "already_sent" });
  });
  it("offers need both yeses, one confirmed job, and nothing sent lately", async () => {
    await feed(booking()); put(0, "Confirmed");
    await expect(say("second", { id: "ev1", send: true })).rejects.toMatchObject({ code: "no_offers" });
    w.contacts[0].tags.push(G.MARKETING_TAG);
    expect((await say("second", { id: "ev1" })).text).toContain("20% off"); expect(w.contacts[0].tags).not.toContain("offer second vehicle");
    await say("second", { id: "ev1", send: true }); expect(w.contacts[0].tags).toContain("offer second vehicle");
    w.contacts[0].tags.push("second vehicle asked");
    await expect(say("second", { id: "ev1" })).rejects.toMatchObject({ code: "asked_lately" });
    await feed(booking({ eventId: "ev2", key: "bk2", consent: { sms: true, marketing: true } })); put(1, "Confirmed");
    await expect(say("gap", { id: "ev1" })).rejects.toMatchObject({ code: "two_jobs" });
    w.contacts[0].tags.push("stopped");
    await expect(say("gap", { id: "ev1" })).rejects.toMatchObject({ code: "no_offers" });
  });
  it("quote sent closes the request; win back needs someone GHL knows", async () => {
    await feed(quote({ consent: { sms: true, marketing: true } }));
    const { quotes } = await G.feedState(store, ENV, NOW); expect(quotes).toHaveLength(1);
    await say("winback", { phone: "5135550101", send: true }); expect(w.contacts[0].tags).toContain("win back");
    await say("quote", { id: quotes[0].id, send: true });
    expect(w.contacts[0].tags).toContain("quote sent"); expect((await G.feedState(store, ENV, NOW)).quotes).toEqual([]);
    await expect(say("winback", { phone: "5135550188" })).rejects.toMatchObject({ code: "no_contact" });
  });
});

describe("through the real booking form", () => {
  const TZ = "America/New_York", JOBS = "owner-jobs@group.calendar.google.com";
  let g: ReturnType<typeof fakeGoogle>;
  beforeEach(() => {
    vi.useRealTimers();
    for (const k of ["ALL_JOBS_CALENDAR_ID", "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_CALENDAR_ID", "GOOGLE_OWNER_AVAILABILITY_ID", "GOOGLE_BUSY_ONLY_CALENDAR_IDS", "GOOGLE_CALENDAR_SERVER_KEY", "GOOGLE_CALENDAR_API_KEY", "GOOGLE_API_KEY", "GOOGLE_MAPS_SERVER_KEY", "TURNSTILE_SECRET_KEY", "PERSONAL_CALENDAR_ICS", "DETAILERS", "FOLLOWUP_SECRET"]) vi.stubEnv(k, "");
    for (const [k, v] of Object.entries({ ...ENV, GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "s", GOOGLE_OAUTH_REFRESH_TOKEN: "r", GOOGLE_BOOKED_CALENDAR_ID: JOBS, RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com" })) vi.stubEnv(k, v as string);
    const ghl = globalThis.fetch;
    g = fakeGoogle(); g.cal(JOBS, "513 Auto Clean"); g.install();
    const google = globalThis.fetch;
    vi.stubGlobal("fetch", (url: any, init: any) => (String(url).includes("leadconnectorhq") ? ghl(url, init) : google(url, init)));
  });
  afterEach(() => g.restore());
  const book = (slot: number | null, o: any = {}, host = "513autoclean.com") => handler({ httpMethod: "POST", headers: { host }, body: JSON.stringify({
    cart: { vehicles: [{ sizeId: "small", packageIds: ["basic-interior"] }], address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" }, slot },
    contact: { name: "Pat Example", phone: "5135550101", email: "pat@example.com" }, consent: { sms: true, marketing: false }, mode: "card_only", idempotencyKey: "bk_form", ...o }) }).then((r: any) => JSON.parse(r.body));
  const slot = () => localTimeOnDay(localDayStart(Date.now() + 10 * DAY, TZ), 0, 13 * 60, TZ);

  it("a preview only ever writes to a calendar with TEST in its name", async () => {
    const preview = "deploy-preview-24--513-auto-clean.netlify.app";
    const writes = () => g.calls.filter((c) => c.calendarId && c.method !== "GET").length;
    const r = await book(slot(), {}, preview);
    expect(r.calendar).toMatchObject({ ok: false }); expect(r.calendar.reason).toContain("TEST"); expect(writes()).toBe(0); expect(w.cards).toEqual([]);
    g.cal(JOBS).summary = "513 TEST Bookings";
    vi.stubEnv("GHL_TEST_ALLOW", "5135550101, pat@example.com");
    expect(await book(slot(), { idempotencyKey: "bk_two" }, preview)).toMatchObject({ calendar: { ok: true } }); expect(writes()).toBe(1);
  });
  it("GHL down: the booking stands, nobody is asked to type anything, and it arrives later", async () => {
    w.fail = () => 500;
    expect(await book(slot())).toMatchObject({ sent: true, calendar: { ok: true } });
    expect(g.emails.some((e) => e.subject.startsWith("CHECK GOHIGHLEVEL"))).toBe(false);
    w.fail = () => 0;
    await G.drain(store, ENV, { now: Date.now() + 5 * MIN });
    expect(w.cards).toHaveLength(1); expect(field("calendar_event_id")).toBe(g.live(JOBS)[0]!.id);
    expect((await book(slot())).duplicate).toBe(true); expect(w.cards).toHaveLength(1);
  });
  it("a request with no time is a quote request, with the answers they gave", async () => {
    await book(null, { kind: "inquiry" });
    expect(w.cards).toEqual([]); expect(w.contacts[0].tags.sort()).toEqual([G.SERVICE_TAG, "quote request"].sort());
  });
  it("leaving part way is a tag; leaving after booking, or to ask a question, is not", async () => {
    const leave = (o: any = {}) => capture({ httpMethod: "POST", headers: { host: "513autoclean.com" }, live: true, body: JSON.stringify({ contact: { name: "Pat Example", phone: "5135550101" }, summary: "Full Interior", ...o }) });
    await leave({ noEmail: true }); expect(w.contacts).toEqual([]);
    await leave(); expect(w.contacts[0].tags).toEqual(["unfinished booking"]);
  });
});
