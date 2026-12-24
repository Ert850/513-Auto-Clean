/**
 * The customer's code on a job: Stripe, PayPal and Venmo (_crewpay.mjs, _cards.mjs, crew-pay.mjs):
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
let onSession: (() => Promise<void>) | null = null, onExpire: ((id: string) => void) | null = null, stripeDown = false;
const mails: any[] = [];
let mailFails = false;
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: {
      create: async (o: any) => { const id = `cs_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/${id}`, asked: o, metadata: o.metadata, amount_total: o.line_items.reduce((n: number, l: any) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open" }; const f = onSession; onSession = null; await f?.(); return sessions[id]; },
      retrieve: async (id: string, o?: any) => { if (stripeDown) throw new Error("down"); return { ...sessions[id], ...(o?.expand && sessions[id].payment_status === "paid" ? { payment_intent: { latest_charge: { balance_transaction: { fee: 712 } } } } : {}) }; },
      expire: async (id: string) => { const f = onExpire; onExpire = null; f?.(id); if (sessions[id].status !== "open") throw new Error("not open"); sessions[id].status = "expired"; return { ...sessions[id] }; },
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
  blob.clear(); resetRateLimits(); onSession = null; onExpire = null; stripeDown = false; mails.length = 0; mailFails = false;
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
    if (u.host === "api.resend.com") { if (mailFails) return new Response("{}", { status: 422 }); mails.push(JSON.parse(init.body)); return new Response("{}"); }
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
  it("tells the customer's page the work and the money, and nobody's details", async () => {
    const c = await start(), r = await customer(c.t), text = JSON.stringify(r);
    expect(Object.keys(r).sort()).toEqual(["amountCents", "clientId", "declined", "methods", "state", "status", "test", "tipCents", "tipMax", "tipSet", "tips", "what"]);
    expect(r.what).toEqual(["Full Interior"]);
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
    delete process.env.STRIPE_SECRET_KEY; // PayPal on its own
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
    delete process.env.STRIPE_SECRET_KEY;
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

// ---- one code for everything: tip, then Stripe, PayPal or Venmo ---------------
const code = async (o: any = {}, ref = J1) => { const r = await kris({ action: "checkout_start", ref, amount: "235", tip: "0", ...o }); return { ...r, t: new URL(r.url || "https://x/").searchParams.get("t")! }; };
const card = async (t: string) => { const r = await customer(t, { action: "card" }); return { ...r, cs: (r.url || "").split("/").pop() as string }; };
const pays = (cs: string) => Object.assign(sessions[cs], { status: "complete", payment_status: "paid" });
const see = (session: string, ref = J1) => kris({ action: "checkout_check", ref, session });
const tip = (t: string, x: any) => customer(t, { action: "tip", ...x });
const TAXED = () => { events[cal("Kris")]![0].description = events[cal("Kris")]![0].description.replace("  TOTAL: $235", "  Sales tax, 7.80%: $18.33\n  TOTAL: $253.33"); };

describe("the customer's code: tip and total", () => {
  it("works the tips out on the price before tax, picks none for them, and never taxes one", async () => {
    TAXED(); await open();
    const c = await code({ amount: "253.33" }), r = await customer(c.t);
    expect(r).toMatchObject({ tipSet: false, tipCents: 0, amountCents: 25333, tax: { cents: 1833 } });
    expect(r.tips).toEqual([{ pct: 0, cents: 0 }, { pct: 15, cents: 3525 }, { pct: 20, cents: 4700 }, { pct: 25, cents: 5875 }]);
    expect(await tip(c.t, { pct: 20 })).toMatchObject({ state: "open", tipCents: 4700, tipSet: true, tax: { cents: 1833 } });
    const { cs } = await card(c.t);
    expect(sessions[cs].asked.line_items.map((l: any) => [l.price_data.product_data.name, l.price_data.unit_amount])).toEqual([["513 Auto Clean detail", 23500], ["Sales tax, 7.80%", 1833], ["Tip", 4700]]);
    pays(cs); await customer(c.t);
    expect(job().payments).toMatchObject([{ id: cs, method: "card", proof: "stripe", amountCents: 25333, tipCents: 4700, feeCents: 712, tax: { cents: 1833 } }]);
  });
  it("takes their own tip, and refuses one that can't be right", async () => {
    await open(); const c = await code();
    expect(await tip(c.t, { tip: "12.50" })).toMatchObject({ tipCents: 1250, tipSet: true });
    for (const x of [{ tip: "-5" }, { tip: "2350" }, { tip: "12.345" }, { tip: 12 }, { pct: 18 }, { pct: "20" }, {}]) expect((await tip(c.t, x)).error).toBe("bad_tip");
    expect(job().links[0].tipCents).toBe(1250);
    expect(await tip(c.t, { pct: 0 })).toMatchObject({ tipCents: 0, tipSet: true });
  });
  it("keeps the tip the detailer already picked, and lets them change it", async () => {
    await open(); const c = await code({ tip: "35.25", tipSet: true });
    expect(await customer(c.t)).toMatchObject({ tipCents: 3525, tipSet: true });
    expect((await tip(c.t, { pct: 0 })).tipCents).toBe(0);
  });
  it("closes a payment page that has the old tip on it, and drops the old PayPal order", async () => {
    await open(); const c = await code(), a = await card(c.t), old = await order(c.t);
    expect((await tip(c.t, { pct: 15 })).tipCents).toBe(3525);
    expect(sessions[a.cs].status).toBe("expired");
    approve(old); await customer(c.t, { action: "look", approved: true });
    expect(pp.taken).toBe(0);
    const b = await card(c.t); expect(sessions[b.cs].amount_total).toBe(27025);
  });
  it("counts the old total if they paid it in the same moment they changed the tip", async () => {
    await open(); const c = await code(), a = await card(c.t);
    onExpire = pays;
    expect((await tip(c.t, { pct: 15 })).state).toBe("paid");
    expect(job().payments).toMatchObject([{ amountCents: 23500, tipCents: 0 }]); expect(a.url).toBeTruthy();
  });
  it("asks for part of a job without letting it go over, and works the tip out on the whole price", async () => {
    await open();
    expect((await code({ amount: "300" })).error).toBe("bad_amount");
    const c = await code({ amount: "100" });
    expect(await customer(c.t)).toMatchObject({ amountCents: 10000, ofCents: 23500, tips: [{}, { cents: 3525 }, {}, {}] });
    pays((await card(c.t)).cs);
    expect((await see(c.session)).job.money.due).toBe(13500);
  });
  it("takes only a tip once the job is paid, and never a payment too small for a card", async () => {
    await open(); await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    const c = await code({ amount: "0" });
    expect((await card(c.t)).error).toBe("too_small");
    await tip(c.t, { pct: 15 }); pays((await card(c.t)).cs); await customer(c.t);
    expect(job().payments[1]).toMatchObject({ amountCents: 0, tipCents: 3525 });
    expect(reports()).toEqual([]);
  });
});

describe("the customer's code: which ways to pay", () => {
  beforeEach(() => open());
  it("puts Stripe first, PayPal after, and hides what isn't set up", async () => {
    const c = await code();
    expect((await customer(c.t)).methods).toEqual(["card", "paypal", "venmo"]);
    delete process.env.STRIPE_SECRET_KEY;
    expect((await customer(c.t)).methods).toEqual(["paypal", "venmo"]);
    expect((await card(c.t)).error).toBe("unknown_action");
    process.env.STRIPE_SECRET_KEY = "sk_test_x"; process.env.PAYPAL_CLIENT_ID = "";
    const r = await customer(c.t);
    expect(r.methods).toEqual(["card"]); expect(r).not.toHaveProperty("clientId");
  });
  it("makes no code when nothing is set up", async () => {
    delete process.env.STRIPE_SECRET_KEY; process.env.PAYPAL_ENV = "";
    expect((await code()).error).toBe("no_online");
    expect((await kris({ action: "day" })).pay).toMatchObject({ card: false, paypalOn: false });
  });
  it("never lets test money pay a real job, or a test copy take real money", async () => {
    const c = await code();
    expect((await kris({ action: "checkout_start", ref: J1, amount: "235", tip: "0" }, true)).error).toBe("no_online");
    expect((await customer(c.t, { action: "look" }, true)).status).toBe(503);
    process.env.STRIPE_SECRET_KEY = "sk_live_x"; process.env.PAYPAL_ENV = "live";
    expect((await code()).error).toBe("no_online");
    expect((await customer(c.t)).status).toBe(503);
    expect((await boss({ action: "overview" }, true)).links).toMatchObject({ card: true, cardMode: "live", paypal: true, paypalMode: "live", site: "live" });
  });
  it("tells the owner what's connected, in test, or not set up", async () => {
    expect((await boss({ action: "overview" })).links).toMatchObject({ card: true, cardMode: "test", paypal: true, paypalMode: "test", site: "test" });
    expect((await boss({ action: "overview" }, true)).links).toMatchObject({ card: false, cardMode: "test", paypal: false });
    delete process.env.STRIPE_SECRET_KEY;
    expect((await boss({ action: "overview" })).links).toMatchObject({ card: false, cardMode: "" });
  });
  it("offers cards and their wallets only, and comes back to the same code", async () => {
    const c = await code(), { cs } = await card(c.t);
    expect(sessions[cs].asked).toMatchObject({ payment_method_types: ["card"], success_url: `https://513autoclean.com/pay?t=${c.t}&r=ok`, cancel_url: `https://513autoclean.com/pay?t=${c.t}&r=back` });
  });
  it("shows the detailer what the customer is doing", async () => {
    const c = await code(), step = async () => (await see(c.session)).step;
    expect(await step()).toBe("scan");
    await customer(c.t); expect(await step()).toBe("tip");
    await tip(c.t, { pct: 0 }); expect(await step()).toBe("choose");
    const { cs } = await card(c.t); expect(await step()).toBe("card");
    await customer(c.t, { action: "look", back: true }); expect(await step()).toBe("choose");
    pays(cs);
    expect(await see(c.session)).toMatchObject({ paid: true, got: { method: "card", amountCents: 23500, tipCents: 0 } });
  });
});

describe("the customer's code: never paid twice, never lost", () => {
  beforeEach(() => open());
  it("doesn't take the return page's word for it", async () => {
    const c = await code(); await card(c.t);
    expect((await customer(c.t, { action: "look", approved: true })).state).toBe("open");
    expect(job().payments).toEqual([]);
  });
  it("gives a double tap, a second tab and the back button the same payment page", async () => {
    const c = await code(), all = await Promise.all([card(c.t), card(c.t)]);
    expect(new Set(all.map((x) => x.url)).size).toBe(1);
    expect((await card(c.t)).url).toBe(all[0]!.url);
    expect(Object.values(sessions).filter((x) => x.status === "open")).toHaveLength(1);
  });
  it("closes Stripe's page before PayPal takes the money", async () => {
    const c = await code(), id = await order(c.t), { cs } = await card(c.t);
    approve(id);
    expect((await customer(c.t, { action: "look", approved: true })).state).toBe("paid");
    expect(sessions[cs].status).toBe("expired");
    expect(job().payments).toHaveLength(1); expect(pp.taken).toBe(1);
  });
  it("leaves PayPal alone when the card went through first", async () => {
    const c = await code(), id = await order(c.t), { cs } = await card(c.t);
    approve(id); onExpire = pays;
    expect((await customer(c.t, { action: "look", approved: true })).state).toBe("paid");
    expect(job().payments).toMatchObject([{ id: cs, method: "card" }]);
    expect(captures()).toHaveLength(0); expect(reports()).toEqual([]);
  });
  it("won't take PayPal while Stripe can't say whether the card was paid", async () => {
    const c = await code(), id = await order(c.t); await card(c.t);
    approve(id); stripeDown = true;
    await customer(c.t, { action: "look", approved: true });
    expect(captures()).toHaveLength(0);
    stripeDown = false;
    expect((await customer(c.t, { action: "look", approved: true })).state).toBe("paid");
    expect(job().payments).toHaveLength(1);
  });
  it("won't open Stripe's page while PayPal is taking the money", async () => {
    const c = await code(), id = await order(c.t); approve(id);
    let r: any; pp.before = async () => { r = await customer(c.t, { action: "card" }); };
    await customer(c.t, { action: "look", approved: true });
    expect(r).toMatchObject({ status: 409, state: "working" });
    expect(Object.keys(sessions)).toHaveLength(0);
  });
  it("drops a payment page made while the code was being turned off", async () => {
    const c = await code();
    onSession = async () => { await kris({ action: "checkout_close", ref: J1, session: c.session }); };
    expect(await card(c.t)).toMatchObject({ status: 409, state: "closed" });
    expect(sessions.cs_1.status).toBe("expired");
  });
  it("turns everything off when the detailer goes back, or says paid if it was", async () => {
    const c = await code(), { cs } = await card(c.t);
    expect(await kris({ action: "checkout_close", ref: J1, session: c.session })).toMatchObject({ paid: false, state: "closed" });
    expect(sessions[cs].status).toBe("expired");
    expect((await card(c.t)).state).toBe("closed");
    const d = await code(); pays((await card(d.t)).cs);
    expect(await kris({ action: "checkout_close", ref: J1, session: d.session })).toMatchObject({ paid: true, got: { amountCents: 23500 } });
    expect(await code()).toMatchObject({ error: "bad_amount" }); // nothing is due now
  });
  it("turns off the code when the price changes or cash is taken, even part of it", async () => {
    const c = await code(), a = await card(c.t);
    await boss({ action: "set_total", ref: J1, total: "300" });
    expect(sessions[a.cs].status).toBe("expired"); expect((await customer(c.t)).state).toBe("closed");
    const d = await code({ amount: "300" }), b = await card(d.t);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "50" });
    expect(sessions[b.cs].status).toBe("expired"); expect((await customer(d.t)).state).toBe("closed");
  });
  it("stops offering after half an hour, but counts a card paid late and tells the owner", async () => {
    const c = await code(), { cs } = await card(c.t);
    later(31 * 60); expect((await customer(c.t)).state).toBe("expired");
    expect((await card(c.t)).url).toBeUndefined();
    stripeDown = true; later(20 * 60); await see(c.session); // the code ends while Stripe can't be asked
    stripeDown = false; pays(cs);
    expect((await customer(c.t)).state).toBe("paid");
    expect(job().payments).toHaveLength(1);
    expect(reports().join()).toContain("after its code was closed");
  });
  it("records a card that lands after cash, and tells the owner to refund it", async () => {
    const c = await code(), { cs } = await card(c.t);
    stripeDown = true; await kris({ action: "pay", ref: J1, method: "cash", amount: "235" });
    stripeDown = false; pays(cs);
    await see(c.session);
    expect(job().payments).toHaveLength(2);
    expect(reports()).toHaveLength(1); expect(reports()[0]).toMatch(/Paid twice.*Refund it in Stripe/);
  });
  it("hears about it on its own when both screens were closed", async () => {
    const c = await code(), { cs } = await card(c.t); pays(cs);
    for (let i = 0; i < 2; i++) await sync();
    expect(job().payments).toHaveLength(1); expect(job().links[0]).toMatchObject({ end: "paid", pay: cs });
    expect(blob.has(`crew|cards/${J1}`)).toBe(false); expect(c.url).toBeTruthy();
  });
});

describe("the receipt", () => {
  const paid = async () => { process.env.RESEND_API_KEY = "re_x"; await open(); const c = await code(); await tip(c.t, { pct: 20 }); pays((await card(c.t)).cs); return { ...c, r: await customer(c.t) }; };
  it("offers the booking's address behind stars only, and nothing before it's paid", async () => {
    process.env.RESEND_API_KEY = "re_x"; await open(); const c = await code();
    expect(await customer(c.t)).not.toHaveProperty("receipt");
    expect((await customer(c.t, { action: "receipt", booking: true })).error).toBe("no_receipt");
    pays((await card(c.t)).cs); const r = await customer(c.t);
    expect(r).toMatchObject({ state: "paid", method: "card", receipt: { to: "p***@...", left: 3 } });
    expect(JSON.stringify(r)).not.toMatch(/pat@|Pat|kris/i);
    const { masked } = await import("../../netlify/functions/_payafter.mjs");
    expect(masked("made-up-person@gmail.com")).toBe("m***@gmail.com"); expect(masked("")).toBe("");
  });
  it("sends one plain receipt, and never keeps or logs the address", async () => {
    const c = await paid();
    expect((await customer(c.t, { action: "receipt", email: "Typed@Example.org" })).ok).toBe(true);
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toEqual(["typed@example.org"]);
    expect(mails[0].html).toContain("Full Interior"); expect(mails[0].html).toContain("$282.00"); expect(mails[0].html).toContain("$47.00");
    expect(mails[0].html).not.toMatch(/Pat|Sample St|review|\u2014/);
    expect(JSON.stringify([...blob.values()])).not.toMatch(/typed@example/i);
    expect(JSON.stringify((console.error as any).mock.calls)).not.toMatch(/typed@/i);
    later(20); await customer(c.t, { action: "receipt", booking: true });
    expect(mails[1].to).toEqual(["pat@example.com"]);
  });
  it("can't be used to send mail to a crowd", async () => {
    const c = await paid(), send = (email: string) => customer(c.t, { action: "receipt", email });
    const two = await Promise.all([send("a@example.com"), send("b@example.com")]);
    expect(two.filter((x) => x.ok)).toHaveLength(1);
    for (let i = 0; i < 6; i++) { later(20); resetRateLimits(); await send(`c${i}@example.com`); }
    expect(mails).toHaveLength(3);
    for (const bad of ["", "nope", "a@b", "a@example.com,b@example.com"]) expect((await send(bad)).ok).toBeUndefined();
  });
  it("says so when it didn't send, and doesn't count that try", async () => {
    const c = await paid(); mailFails = true;
    expect((await customer(c.t, { action: "receipt", email: "a@example.com" })).error).toBe("not_sent");
    mailFails = false;
    expect((await customer(c.t, { action: "receipt", email: "a@example.com" })).ok).toBe(true);
  });
  it("isn't offered without email set up, or a day later", async () => {
    const c = await paid(); expect(c.r.receipt).toBeTruthy();
    delete process.env.RESEND_API_KEY; expect(await customer(c.t)).not.toHaveProperty("receipt");
    process.env.RESEND_API_KEY = "re_x"; later(25 * 3600);
    expect(await customer(c.t)).not.toHaveProperty("receipt");
    expect((await customer(c.t, { action: "receipt", booking: true })).error).toBe("no_receipt");
  });
});

describe("the review question", () => {
  const URL_ = "https://g.page/r/demo/review", DAY = 86400;
  const pay = async (ref: string, pct = 0) => { const c = await code({}, ref); await tip(c.t, { pct }); pays((await card(c.t)).cs); return { ...c, r: await customer(c.t) }; };
  beforeEach(async () => { blob.set("crew|settings", { v: JSON.stringify({ reviewUrl: URL_ }), etag: "s" }); await open(); });
  it("is the same for everyone, tip or not, and only after paying", async () => {
    const c = await code(); expect(await customer(c.t)).not.toHaveProperty("review");
    await tip(c.t, { pct: 0 }); pays((await card(c.t)).cs);
    expect((await customer(c.t)).review).toBe(URL_);
    expect((await customer(c.t)).review).toBe(URL_); // the same page again
    expect((await kris({ action: "day" })).jobs.find((x: any) => x.ref === J1).asked).toBe("page");
  });
  it("comes at most once in six months, and never after they opened it", async () => {
    await pay(J1); // both jobs have the same phone number
    await kris({ action: "job_complete", ref: J1 }); await kris({ action: "job_start", ref: J2 });
    expect((await kris({ action: "day" })).jobs.find((x: any) => x.ref === J2).asked).toBe("before");
    const b = await pay(J2); expect(b.r).not.toHaveProperty("review");
    const { mayAsk, reviewOpened } = await import("../../netlify/functions/_payafter.mjs");
    const { openStore } = await import("../../netlify/functions/_store.mjs");
    const store = openStore("crew", { live: false });
    expect(await mayAsk(store, job(J2), Date.now() + 182 * DAY * 1000)).toBe(false);
    expect(await mayAsk(store, job(J2), Date.now() + 184 * DAY * 1000)).toBe(true);
    await reviewOpened(store, job(J1));
    expect(await mayAsk(store, job(J2), Date.now() + 900 * DAY * 1000)).toBe(false);
  });
  it("isn't asked again on their phone once the detailer showed the code", async () => {
    expect((await kris({ action: "review_asked", ref: J1 })).job.asked).toBe("crew");
    expect((await pay(J1)).r).not.toHaveProperty("review");
  });
  it("stops once they've opened it, and needs the owner's link", async () => {
    const c = await pay(J1); expect((await customer(c.t, { action: "review" })).ok).toBe(true);
    expect(await customer(c.t)).not.toHaveProperty("review");
    blob.set("crew|settings", { v: "{}", etag: "s2" });
    expect((await customer(c.t)).state).toBe("paid");
  });
  it("never asks how it went first, or ties it to anything", () => {
    const js = fs.readFileSync(path.resolve(__dirname, "../../js/pay.js"), "utf8");
    expect(js).not.toMatch(/happy|enjoy|star rating|discount|reward|how did we do/i);
    expect(js).toContain("One last thing: leave us a review?");
  });
  it("is the first thing under Paid, with one popup after a no and nothing after that", () => {
    const html = fs.readFileSync(path.resolve(__dirname, "../../pay.html"), "utf8"), js = fs.readFileSync(path.resolve(__dirname, "../../js/pay.js"), "utf8");
    expect(html.indexOf('id="payReview"')).toBeLessThan(html.indexOf('id="payReceipt"'));
    expect(html).toContain('<dialog class="askagain" id="reviewAsk"');
    expect(js.match(/showModal\(\)/g)).toHaveLength(1);
    for (const id of ["askX", "askNo"]) expect(js).toContain(`$('${id}').addEventListener('click', clear)`);
    expect(js).toContain("more.addEventListener('cancel', clear)");
  });
});
