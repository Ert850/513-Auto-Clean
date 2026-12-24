/**
 * PayPal and Venmo on a job (netlify/functions/_crewpay.mjs, crew-pay.mjs):
 * what must never happen to anyone's money. PayPal, Stripe, the calendar and
 * the store are stand-ins and every person is made up.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { SESSION_COOKIE, signToken } from "../../netlify/functions/_admin.mjs";

const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: ({ name }: { name: string }) => {
    const n = name.replace("-preview", ""), k = (x: string) => `${n}|${x}`;
    return {
      get: async (x: string) => (blob.has(k(x)) ? JSON.parse(blob.get(k(x))!.v) : null),
      getWithMetadata: async (x: string) => (blob.has(k(x)) ? { data: JSON.parse(blob.get(k(x))!.v), etag: blob.get(k(x))!.etag, metadata: {} } : null),
      setJSON: async (x: string, v: unknown, o: any = {}) => {
        const have = blob.get(k(x));
        if ((o.onlyIfNew && have) || (o.onlyIfMatch && have?.etag !== o.onlyIfMatch)) return { modified: false };
        blob.set(k(x), { v: JSON.stringify(v), etag: `e${++tick}` });
        return { modified: true };
      },
      delete: async (x: string) => { blob.delete(k(x)); },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(n.length + 1) })) }),
    };
  },
}));
const sessions: Record<string, any> = {};
let onSession: (() => Promise<void>) | null = null;
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: {
      create: async (o: any) => { const id = `cs_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/${id}`, metadata: o.metadata, amount_total: 0, payment_status: "unpaid", status: "open" }; const f = onSession; onSession = null; await f?.(); return sessions[id]; },
      retrieve: async (id: string) => sessions[id],
      expire: async (id: string) => { sessions[id].status = "expired"; return sessions[id]; },
    } };
  },
}));

/** PayPal, as its docs describe it: orders, one capture each, and a request id that repeats the first answer. */
const pp = {
  orders: {} as Record<string, any>, seen: new Map<string, any>(), calls: [] as [string, string, any, string][], taken: 0,
  capture: "COMPLETED", decline: false, stays: false, inProgress: false, drop: 0, down: false, before: null as null | (() => Promise<void>), wrong: "",
};
const approve = (id: string) => { pp.orders[id].status = "APPROVED"; };
async function paypal(u: URL, init: any) {
  const res = (b: any, status = 200) => new Response(JSON.stringify(b), { status });
  if (u.pathname === "/v1/oauth2/token") return res({ access_token: "t" });
  const body = init.body ? JSON.parse(init.body) : null, key = init.headers["PayPal-Request-Id"];
  pp.calls.push([init.method, u.pathname, body, key]);
  if (pp.down) return res({}, 503);
  if (u.pathname === "/v2/checkout/orders") {
    if (!pp.seen.has(key)) { const id = `ORDER${String(pp.seen.size).padStart(6, "0")}`; pp.orders[id] = { id, status: "PAYER_ACTION_REQUIRED", purchase_units: structuredClone(body.purchase_units) }; pp.seen.set(key, id); }
    return res(pp.orders[pp.seen.get(key)], 201);
  }
  const c = u.pathname.match(/^\/v2\/payments\/captures\/(\w+)$/);
  if (c) return res({ ...Object.values(pp.orders).flatMap((o: any) => o.purchase_units[0].payments?.captures || []).find((x: any) => x.id === c[1]) });
  const m = u.pathname.match(/^\/v2\/checkout\/orders\/(\w+)(\/capture)?$/)!, o = pp.orders[m[1]!];
  if (!o) return res({ name: "RESOURCE_NOT_FOUND" }, 404);
  if (!m[2]) return res(o);
  const f = pp.before; pp.before = null; await f?.();
  if (pp.drop === 2) { pp.drop = 0; throw new Error("timeout"); } // never reached PayPal
  if (pp.inProgress) { pp.inProgress = false; return res({ name: "INVALID_REQUEST", details: [{ issue: "PREVIOUS_REQUEST_IN_PROGRESS" }] }, 422); }
  if (!pp.seen.has(key)) {
    if (o.status === "COMPLETED") return res({ details: [{ issue: "ORDER_ALREADY_CAPTURED" }] }, 422);
    if (o.status !== "APPROVED") return res({ details: [{ issue: "ORDER_NOT_APPROVED" }] }, 422);
    if (pp.decline) { if (!pp.stays) o.status = "PAYER_ACTION_REQUIRED"; return res({ details: [{ issue: "INSTRUMENT_DECLINED" }] }, 422); }
    const unit = o.purchase_units[0];
    unit.payments = { captures: [{ id: `CAP${o.id}`, status: pp.capture, amount: { ...unit.amount, ...(pp.wrong ? { value: pp.wrong } : {}) }, custom_id: unit.custom_id }] };
    o.status = "COMPLETED";
    if (pp.capture !== "DECLINED") pp.taken++;
    pp.seen.set(key, o);
  }
  if (pp.drop === 1) { pp.drop = 0; throw new Error("timeout"); } // the money moved, the answer was lost
  return res(o, 201);
}

const SECRET = "x".repeat(40), OWNER = "owner@example.com", KRIS = "kris@example.com", SAM = "sam@example.com";
const cal = (n: string) => `${n}book@group.calendar.google.com`;
const NOON = Date.parse("2027-01-12T17:00:00Z");
const ev = (id: string, at: string, name = "Pat Example") => ({ id, summary: `Full Interior, ${name}`, start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + 3 * 3600_000).toISOString() }, description: [`WHO  ${name}  (513) 555-0101  pat@example.com`, "WHERE  1 Sample St, Cincinnati, OH, 45202", "", "VEHICLE 1  2019 Honda CR-V  [Mid-size]", "  Full Interior", "", "PRICE", "  Full Interior: $235", "  TOTAL: $235", "  TO COLLECT on the day"].join("\n") });
let events: Record<string, any[]>, crew: any, payFn: any, saved: NodeJS.ProcessEnv;

beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  saved = { ...process.env };
  blob.clear(); resetRateLimits(); onSession = null;
  for (const k of Object.keys(sessions)) delete sessions[k];
  Object.assign(pp, { orders: {}, seen: new Map(), calls: [], taken: 0, capture: "COMPLETED", decline: false, stays: false, inProgress: false, drop: 0, down: false, before: null, wrong: "" });
  for (const k of ["GHL_PRIVATE_TOKEN", "GHL_LOCATION_ID", "DRIVE_CLIENT_ID", "RESEND_API_KEY", "URL", "DEPLOY_PRIME_URL"]) delete process.env[k];
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: "c", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: OWNER, STRIPE_SECRET_KEY: "sk_test_x", GOOGLE_BOOKED_CALENDAR_ID: cal("owner"),
    PAYPAL_CLIENT_ID: "pp-id", PAYPAL_CLIENT_SECRET: "pp-secret", PAYPAL_ENV: "sandbox",
    GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c",
    DETAILERS: JSON.stringify(["Kris", "Sam"].map((name) => ({ name, availability: cal(name + "open"), bookings: cal(name) }))),
  });
  blob.set("admin-team|people", { v: JSON.stringify({ [OWNER]: { name: "Elijah", totp: "t", sv: "1" }, [KRIS]: { name: "Kris", role: "detailer", totp: "t", sv: "2", detailerId: "kris" }, [SAM]: { name: "Sam", role: "detailer", totp: "t", sv: "3", detailerId: "sam" } }), etag: "e0" });
  events = { [cal("Kris")]: [ev("job1", "2027-01-12T15:00:00Z"), ev("job2", "2027-01-12T20:00:00Z", "Lee Sample")], [cal("Sam")]: [ev("samjob", "2027-01-12T15:00:00Z", "Sam Customer")] };
  vi.stubGlobal("fetch", async (url: any, init: any = {}) => {
    const u = new URL(String(url));
    if (u.host.endsWith("paypal.com")) return paypal(u, init);
    if (u.host === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    const m = u.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/);
    if (!m) throw new Error("unexpected fetch " + url);
    const list = events[decodeURIComponent(m[1]!)] ?? [];
    if (m[2]) { const e = list.find((x) => x.id === m[2]); return e ? new Response(JSON.stringify(e)) : new Response("{}", { status: 404 }); }
    return new Response(JSON.stringify({ items: list.filter((x) => Date.parse(x.end.dateTime) > Date.parse(u.searchParams.get("timeMin")!) && Date.parse(x.start.dateTime) < Date.parse(u.searchParams.get("timeMax")!)) }));
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  crew = (await import("../../netlify/functions/crew.mjs")).handle;
  payFn = (await import("../../netlify/functions/crew-pay.mjs")).handle;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); process.env = saved; });

const as = (email: string, sv: string) => async (body: any, live = false) => {
  const cookie = `${SESSION_COOKIE}=${signToken({ email, sv, exp: Date.now() + 1e10 }, SECRET)}`;
  const r = await crew({ httpMethod: "POST", headers: { cookie }, body: JSON.stringify(body), live, after: (x: Promise<unknown>) => x });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};
const kris = as(KRIS, "2"), sam = as(SAM, "3"), boss = as(OWNER, "1");
const J1 = "kris:job1", J2 = "kris:job2";
const later = (sec: number) => vi.setSystemTime(Date.now() + sec * 1000);
const open = async (ref = J1) => { await kris({ action: "clock_in" }); await kris({ action: "job_start", ref }); };
const start = async (amount = "235", tip = "20", ref = J1) => { const r = await kris({ action: "paypal_start", ref, amount, tip }); return { ...r, t: new URL(r.url || "https://x/").searchParams.get("t")! }; };
const customer = async (t: unknown, body: any = { action: "look" }, live = false) => { const r = await payFn({ httpMethod: "POST", headers: {}, body: JSON.stringify({ t, ...body }), live }); return { status: r.statusCode, ...JSON.parse(r.body) }; };
const order = async (t: string, source = "paypal") => (await customer(t, { action: "order", source })).id as string;
const job = (ref = J1) => JSON.parse(blob.get(`crew|job/${ref}`)!.v);
const check = (session: string, ref = J1) => kris({ action: "paypal_check", ref, session });
const reports = () => [...blob.entries()].filter(([k]) => k.startsWith("crew|report/")).map(([, x]) => JSON.parse(x.v).words as string);
const sync = async () => (await import("../../netlify/functions/crew-sync.mjs")).run(process.env, Date.now());
const captures = () => pp.calls.filter((c) => c[1].endsWith("/capture"));

describe("a PayPal or Venmo code, start to finish", () => {
  beforeEach(() => open());
  it("charges the exact total, turns the job paid, and shows the tip in the week", async () => {
    const c = await start();
    expect(c.url).toMatch(/^https:\/\/513autoclean\.com\/pay\?t=[\w-]{22}$/);
    expect(await customer(c.t)).toMatchObject({ state: "open", amountCents: 23500, tipCents: 2000 });
    const id = await order(c.t, "venmo");
    expect(pp.orders[id].purchase_units[0].amount).toEqual({ currency_code: "USD", value: "255.00" });
    expect((await check(c.session)).paid).toBe(false);
    approve(id);
    expect((await customer(c.t)).state).toBe("paid");
    const r = await check(c.session);
    expect(r).toMatchObject({ paid: true, job: { money: { paid: 23500, tips: 2000, due: 0 } } });
    expect(r.job.payments[0]).toMatchObject({ method: "venmo", proof: "paypal" });
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
    const w = await boss({ action: "week" });
    expect(w.tipsCents).toBe(2000);
    expect(w.payments).toHaveLength(1);
    expect((await boss({ action: "export", what: "payments" })).csv).toContain("Venmo,235.00,20.00");
    expect(blob.has(`crew|cards/${J1}`)).toBe(false);
  });
  it("can't be undone by hand", async () => {
    const c = await start(); approve(await order(c.t)); await customer(c.t);
    expect((await boss({ action: "pay_void", ref: J1, id: job().payments[0].id })).error).toBe("paypal_payment");
  });
  it("takes a tip on its own once the job is paid", async () => {
    await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    const c = await start("0", "15"); approve(await order(c.t)); await customer(c.t);
    expect(job().payments[1]).toMatchObject({ amountCents: 0, tipCents: 1500 });
    expect(reports()).toEqual([]);
  });
});

describe("who can see or change what", () => {
  beforeEach(() => open());
  it("tells the customer's page nothing but the amount", async () => {
    const c = await start(), r = await customer(c.t), text = JSON.stringify(r);
    expect(Object.keys(r).sort()).toEqual(["amountCents", "clientId", "declined", "state", "status", "tipCents"]);
    expect(text).not.toMatch(/Pat|kris|job1|Sample|secret/i);
    await order(c.t);
    expect(JSON.stringify(pp.calls)).not.toMatch(/Pat|kris|job1|Sample St|555/i);
    expect([...blob.entries()].flat().some((x) => JSON.stringify(x).includes(c.t))).toBe(false); // only its hash is kept
  });
  it("ignores an amount, a job or an order id sent by the browser", async () => {
    const c = await start();
    const { id } = await customer(c.t, { action: "order", source: "paypal", amount: "1", amountCents: 1, ref: J2, orderID: "EVIL000000" });
    expect(pp.orders[id].purchase_units[0].amount.value).toBe("255.00");
    expect((await kris({ action: "paypal_start", ref: J1, amount: "236" })).error).toBe("bad_amount");
    expect((await kris({ action: "paypal_start", ref: J1, amount: "0", tip: "0" })).error).toBe("bad_amount");
  });
  it("refuses a made-up link, a wrong button and another detailer", async () => {
    const c = await start();
    for (const t of ["", "x", null, "A".repeat(22), J1]) expect((await customer(t)).state).toBe("gone");
    expect((await customer(c.t, { action: "order", source: "card" })).status).toBe(400);
    expect((await sam({ action: "paypal_start", ref: J1, amount: "1" })).status).not.toBe(200);
    for (const action of ["paypal_check", "paypal_close"]) expect((await sam({ action, ref: J1, session: c.session, amount: "1" })).error).toBe("not_yours");
    expect((await check(c.session, J2)).error).toBe("no_payment");
    expect((await kris({ action: "pay", ref: J1, method: "pp", amount: "235" })).error).toBe("pick_method");
  });
  it("counts only an order made for this code at this price", async () => {
    const c = await start(), id = await order(c.t);
    approve(id); pp.orders[id].purchase_units[0].amount.value = "1.00";
    expect((await customer(c.t)).state).toBe("open");
    pp.orders[id].purchase_units[0].amount.value = "255.00"; pp.orders[id].purchase_units[0].custom_id = "someoneelse";
    expect((await customer(c.t)).state).toBe("open");
    expect(captures()).toHaveLength(0);
  });
  it("doesn't count a capture of another amount, and tells the owner", async () => {
    const c = await start(); approve(await order(c.t)); pp.wrong = "25.50";
    expect((await customer(c.t)).state).toBe("problem");
    expect(job().payments).toEqual([]);
    expect(reports().join()).toContain("doesn't match");
  });
});

describe("never twice", () => {
  beforeEach(() => open());
  const paidOnce = async () => { expect(pp.taken).toBe(1); expect(job().payments).toHaveLength(1); };
  it("a double tap on the button makes one order", async () => {
    const c = await start();
    const ids = await Promise.all([order(c.t), order(c.t), order(c.t)]);
    expect(new Set(ids).size).toBe(1);
  });
  it("two tabs, the detailer's screen and the 10-minute run all looking at once", async () => {
    const c = await start(), ids = [await order(c.t), await order(c.t, "venmo")]; ids.forEach(approve);
    await Promise.all([customer(c.t), customer(c.t), check(c.session), customer(c.t), kris({ action: "day" })]);
    later(15); await customer(c.t); await check(c.session);
    await paidOnce();
    expect((await customer(c.t)).state).toBe("paid");
  });
  it("an answer lost after the money moved", async () => {
    const c = await start(); approve(await order(c.t)); pp.drop = 1;
    expect((await customer(c.t)).state).toBe("working");
    expect((await customer(c.t, { action: "order", source: "venmo" })).status).toBe(409);
    expect((await start()).error).toBe("busy"); // no second code meanwhile
    expect((await kris({ action: "card_start", ref: J1, amount: "235" })).error).toBe("busy");
    later(15);
    expect((await customer(c.t)).state).toBe("paid");
    await paidOnce();
  });
  it("a capture that never reached PayPal is sent again under the same id", async () => {
    const c = await start(); approve(await order(c.t)); pp.drop = 2;
    await customer(c.t); later(15);
    expect((await customer(c.t)).state).toBe("paid");
    expect(new Set(captures().map((x) => x[3])).size).toBe(1);
    await paidOnce();
  });
  it("a signal lost while PayPal is down", async () => {
    const c = await start(); approve(await order(c.t)); pp.down = true;
    expect((await customer(c.t)).state).toBe("open");
    pp.down = false;
    expect((await customer(c.t)).state).toBe("paid");
    await paidOnce();
  });
  it("cash taken first: the late approval isn't captured", async () => {
    const c = await start(), id = await order(c.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "235", tip: "0" });
    approve(id);
    expect((await customer(c.t)).state).toBe("closed");
    await sync();
    expect(pp.taken).toBe(0);
    expect(job().payments.map((p: any) => p.method)).toEqual(["cash"]);
  });
  it("part of it paid in cash: the old code for the full amount is off", async () => {
    const c = await start(), id = await order(c.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "100" }); approve(id);
    expect((await customer(c.t)).state).toBe("closed");
    const d = await start("135", "0"); approve(await order(d.t)); await customer(d.t);
    expect(pp.taken).toBe(1);
    expect((await kris({ action: "day" })).jobs[0].money.due).toBe(0);
  });
  it("cash recorded in the same second PayPal takes it: both are kept and the owner is told", async () => {
    const c = await start(); approve(await order(c.t));
    pp.before = async () => { await kris({ action: "pay", ref: J1, method: "cash", amount: "235" }); };
    await customer(c.t);
    expect(job().payments).toHaveLength(2);
    expect(reports().join()).toContain("Paid twice");
  });
  it("lost before PayPal, then paid in cash: it's dropped, not sent again", async () => {
    const c = await start(); approve(await order(c.t)); pp.drop = 2; await customer(c.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    later(90); await sync2();
    expect(pp.taken).toBe(0);
    expect((await customer(c.t)).state).toBe("closed");
  });
  const sync2 = () => kris({ action: "day" });
  it("lost before PayPal, then paid in cash seconds later: never sent again", async () => {
    const c = await start(); approve(await order(c.t)); pp.drop = 2; await customer(c.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    later(15); await customer(c.t); later(20); await sync2(); later(60); await sync2();
    expect(pp.taken).toBe(0);
    expect((await customer(c.t)).state).toBe("closed");
  });
  it("lost before PayPal, then a tip in cash or a job that can't be finished: never sent again", async () => {
    await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    const c = await start("0", "20"); approve(await order(c.t)); pp.drop = 2; await customer(c.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "0", tip: "20" });
    later(15); await customer(c.t); later(60); await customer(c.t);
    expect(pp.taken).toBe(0);
    later(60); const d = await start("0", "10"); approve(await order(d.t)); pp.drop = 2; await customer(d.t);
    await kris({ action: "job_cant", ref: J1, reason: "Weather" });
    later(15); await customer(d.t); later(60); await customer(d.t);
    expect(pp.taken).toBe(0);
  });
  it("PayPal still working on the first try is not a no", async () => {
    const c = await start(), id = await order(c.t); approve(id); pp.inProgress = true;
    expect((await customer(c.t)).state).toBe("working");
    expect((await start()).error).toBe("busy");
    later(15); await customer(c.t);
    await paidOnce();
  });
  it("an order PayPal shows as captured counts, whoever captured it", async () => {
    const c = await start(), id = await order(c.t), unit = pp.orders[id].purchase_units[0];
    unit.payments = { captures: [{ id: "CAPX", status: "COMPLETED", amount: unit.amount, custom_id: unit.custom_id }] };
    pp.orders[id].status = "COMPLETED";
    expect((await customer(c.t)).state).toBe("paid");
    expect(job().payments).toHaveLength(1);
    expect(captures()).toHaveLength(0);
  });
  it("cash that reaches us after PayPal's payment is kept, and the owner is told once", async () => {
    const c = await start(); approve(await order(c.t)); await customer(c.t);
    const tap = { action: "pay", ref: J1, method: "cash", amount: "235", id: "abcdef0123456789" };
    await kris(tap); await kris(tap);
    expect(job().payments).toHaveLength(2);
    expect(reports().filter((x) => x.includes("Paid twice"))).toHaveLength(1);
  });
  it("a new tip makes a new code, and the old one can't be paid", async () => {
    const a = await start("235", "20"), id = await order(a.t);
    const b = await start("235", "40"); approve(id);
    expect((await customer(a.t)).state).toBe("closed");
    expect((await customer(a.t, { action: "order", source: "venmo" })).status).toBe(409);
    approve(await order(b.t)); await customer(b.t);
    await paidOnce();
    expect(job().payments[0].tipCents).toBe(4000);
  });
  it("closing the code turns it off, unless the money is already moving", async () => {
    const a = await start(), id = await order(a.t);
    expect(await kris({ action: "paypal_close", ref: J1, session: a.session })).toMatchObject({ paid: false, state: "closed" });
    approve(id); await customer(a.t);
    expect(pp.taken).toBe(0);
    const b = await start(); approve(await order(b.t)); pp.drop = 1; await customer(b.t); later(15);
    expect((await kris({ action: "paypal_close", ref: J1, session: b.session })).paid).toBe(true);
    await paidOnce();
  });
  it("a Stripe code and a PayPal code are never both live", async () => {
    const c = await kris({ action: "card_start", ref: J1, amount: "235" });
    const a = await start(), id = await order(a.t);
    expect(sessions[c.session].status).toBe("expired");
    await kris({ action: "card_start", ref: J1, amount: "235" }); approve(id);
    expect((await customer(a.t)).state).toBe("closed");
    expect(pp.taken).toBe(0);
  });
  it("a Stripe code made while PayPal is taking the money is thrown away", async () => {
    pp.drop = 1;
    onSession = async () => { const b = await start(); approve(await order(b.t)); await customer(b.t); };
    expect((await kris({ action: "card_start", ref: J1, amount: "235" })).error).toBe("busy");
    expect(Object.values(sessions).every((x) => x.status === "expired")).toBe(true);
  });
  it("the job can't be finished: its code is off", async () => {
    const c = await start(), id = await order(c.t);
    await kris({ action: "job_cant", ref: J1, reason: "Weather" }); approve(id);
    expect((await customer(c.t)).state).toBe("closed");
  });
});

describe("late, declined and pending", () => {
  beforeEach(() => open());
  it("the 10-minute run finishes a payment nobody watched, and leaves nothing behind", async () => {
    for (const k of [...blob.keys()]) if (k.startsWith("crew-preview|")) blob.delete(k);
    const c = await start(); approve(await order(c.t)); later(600);
    process.env.PAYPAL_ENV = "live"; delete process.env.STRIPE_SECRET_KEY;
    await sync();
    expect(job().payments).toHaveLength(1);
    expect(blob.has(`crew|cards/${J1}`)).toBe(false);
    await sync(); expect(pp.taken).toBe(1);
  });
  it("expires: no new payment after 30 minutes, one approved in time still counts for 15 more", async () => {
    const c = await start(), id = await order(c.t); later(31 * 60);
    expect((await customer(c.t)).state).toBe("expired");
    expect((await customer(c.t, { action: "order", source: "venmo" })).status).toBe(409);
    expect((await check(c.session)).state).toBe("expired");
    approve(id);
    expect((await customer(c.t)).state).toBe("paid");
    const d = await start("0", "10"), late = await order(d.t); later(46 * 60); approve(late);
    expect((await customer(d.t)).state).toBe("expired");
    expect(pp.taken).toBe(1);
  });
  it("declined: nothing recorded, and they can try again or another way", async () => {
    const c = await start(), id = await order(c.t); approve(id); pp.decline = true;
    expect(await customer(c.t)).toMatchObject({ state: "open", declined: true });
    expect(job().payments).toEqual([]);
    pp.decline = false; approve(id);
    expect((await customer(c.t)).state).toBe("paid");
    const ids = captures().map((x) => x[3]);
    expect(new Set(ids).size).toBe(2); // a new try, so PayPal doesn't repeat its first no
  });
  it("a declined order PayPal leaves approved isn't tried again until the customer says yes again", async () => {
    const c = await start(); approve(await order(c.t)); pp.decline = pp.stays = true;
    expect(await customer(c.t, { action: "look", approved: true })).toMatchObject({ state: "open", declined: true });
    pp.decline = false;
    for (let i = 0; i < 3; i++) { later(10); await customer(c.t); await check(c.session); }
    expect(captures()).toHaveLength(1);
    expect((await customer(c.t, { action: "look", approved: true })).state).toBe("paid");
    expect(pp.taken).toBe(1);
  });
  it("a capture that comes back declined gets a fresh order", async () => {
    const c = await start(), id = await order(c.t); approve(id); pp.capture = "DECLINED";
    expect(await customer(c.t)).toMatchObject({ state: "open", declined: true });
    pp.capture = "COMPLETED"; const again = await order(c.t);
    expect(again).not.toBe(id);
    approve(again); expect((await customer(c.t)).state).toBe("paid");
    expect(job().payments).toHaveLength(1);
  });
  it("pending isn't paid until PayPal has the money", async () => {
    pp.capture = "PENDING";
    const c = await start(), id = await order(c.t); approve(id);
    expect((await customer(c.t)).state).toBe("pending");
    const j = (await kris({ action: "day" })).jobs[0];
    expect(j).toMatchObject({ money: { paid: 0, due: 23500 }, pendingCents: 25500 });
    expect((await kris({ action: "job_complete", ref: J1 })).error).toBe("not_paid");
    expect((await start()).error).toBe("paypal_pending");
    pp.orders[id].purchase_units[0].payments.captures[0].status = "COMPLETED"; later(86400 * 3);
    await sync();
    expect(job().payments).toHaveLength(1);
    expect(pp.taken).toBe(1);
  });
  it("pending that never clears goes to the owner", async () => {
    pp.capture = "PENDING";
    const c = await start(), id = await order(c.t); approve(id); await customer(c.t);
    pp.orders[id].purchase_units[0].payments.captures[0].status = "DECLINED"; later(86400);
    expect((await customer(c.t)).state).toBe("problem");
    expect(job().payments).toEqual([]);
    expect(reports().join()).toContain("didn't clear");
  });
});

describe("switched off", () => {
  it("does nothing until every setting is in, and never counts sandbox money on the live site", async () => {
    await open();
    const c = await start();
    expect((await kris({ action: "day" })).pay.paypalOn).toBe(true);
    for (const [k, v] of [["PAYPAL_ENV", ""], ["PAYPAL_ENV", "production"], ["PAYPAL_CLIENT_ID", ""], ["PAYPAL_CLIENT_SECRET", ""]] as const) {
      const was = process.env[k]; process.env[k] = v;
      expect((await kris({ action: "day" })).pay.paypalOn).toBe(false);
      expect((await start()).error).toBe("no_paypal");
      expect((await customer(c.t)).status).toBe(503);
      process.env[k] = was;
    }
    expect((await kris({ action: "day" }, true)).pay.paypalOn).toBe(false);
    expect((await customer(c.t, { action: "look" }, true)).status).toBe(503);
  });
  it("answers off when its switch is off, whatever keys are set", async () => {
    const P = await import("../../netlify/functions/_pricing.mjs") as any;
    const cap = P.CAPABILITIES.find((x: any) => x.id === "onsitePaypal");
    cap.live = false;
    try { expect((await customer("A".repeat(22))).status).toBe(503); } finally { cap.live = true; }
  });
});

describe("the page", () => {
  const read = (f: string) => fs.readFileSync(path.resolve(__dirname, "../..", f), "utf8");
  it("is out of search, has no analytics, and never asks for a card", () => {
    const html = read("pay.html").replace(/<!--[\s\S]*?-->/g, ""), js = read("js/pay.js");
    expect(html).toContain('name="robots" content="noindex, nofollow"');
    expect(html).not.toMatch(/analytics|config\.js|<input|canonical/);
    expect(js).toContain("disable-funding=card,credit,paylater");
    expect(js).toContain("components=buttons&");
    expect(js).not.toMatch(/CardFields|card-fields/);
    expect(read("sitemap.xml")).not.toContain("/pay");
  });
  it("tells the server when they've said yes, and never calls a problem payment uncharged", () => {
    expect(read("js/pay.js")).toMatch(/async function finish[\s\S]*?ask\(\{ action: 'look', approved: true \}\)/);
    expect(read("js/crew.js")).toContain("c.state === 'problem' ? 'paypal_problem'");
  });
  it("has its own policy, for PayPal and nothing else", () => {
    const block = read("netlify.toml").split("[[headers]]").find((x) => x.includes('for = "/pay"'))!;
    expect(block).toContain("X-Robots-Tag");
    const hosts = new Set(block.match(/Content-Security-Policy = .*/)![0].match(/https:\/\/[^\s;"]+/g));
    expect([...hosts].sort()).toEqual(["https://*.paypal.com", "https://*.paypalobjects.com", "https://*.venmo.com"]);
  });
});

describe("sales tax on the customer's page", () => {
  it("shows the tax a booking already has, charges the same total, and keeps it on the payment", async () => {
    events[cal("Kris")]![0].description = events[cal("Kris")]![0].description.replace("  TOTAL: $235", "  Sales tax, 7.80%: $18.33\n  TOTAL: $253.33");
    await open();
    const c = await start("253.33", "35.25");
    expect(await customer(c.t)).toMatchObject({ amountCents: 25333, tipCents: 3525, tax: { cents: 1833, rateBp: 780 } });
    const id = await order(c.t);
    expect(pp.orders[id].purchase_units[0].amount.value).toBe("288.58");
    approve(id); await customer(c.t);
    expect(job().payments[0].tax).toEqual({ cents: 1833, rateBp: 780, state: "OH", county: "hamilton", kind: "booked" });
  });
});
