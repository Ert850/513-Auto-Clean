/**
 * Sales tax in the team app (netlify/functions/_tax.mjs, docs/SALES-TAX.md):
 * the address rules, the owner's switches, each payment's share, and the
 * monthly report. Everyone here is made up and nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { SESSION_COOKIE, signToken } from "../../netlify/functions/_admin.mjs";
import { kindsOf, priced, taxIn, taxShare, within } from "../../netlify/functions/_tax.mjs";
import { SALES_TAX, SEED_TAX_TABLE, computeTax, placeFor, rateOn, taxOn } from "./pricing/tax.js";
import { quote } from "./pricing/quote.js";
import { DEFAULT_RULES } from "./pricing/rules.js";
import { SEED_CATALOG } from "./catalog/seed.js";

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
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: {
      create: async (o: any) => { const id = `cs_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/${id}`, lines: o.line_items.map((l: any) => [l.price_data.product_data.name, l.price_data.unit_amount]), metadata: o.metadata, amount_total: o.line_items.reduce((n: number, l: any) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open" }; return sessions[id]; },
      retrieve: async (id: string) => sessions[id],
      expire: async (id: string) => { sessions[id].status = "expired"; return sessions[id]; },
    } };
  },
}));

const SECRET = "x".repeat(40), OWNER = "owner@example.com", KRIS = "kris@example.com";
const NOON = Date.parse("2027-01-12T17:00:00Z");
const cal = (n: string) => `${n}book@group.calendar.google.com`;
const ev = (id: string, o: any = {}) => {
  const at = o.at ?? "2027-01-12T15:00:00Z";
  return { id, summary: `${o.work ?? "Full Interior"}, ${o.name ?? "Pat Example"}`, start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + 3 * 3600_000).toISOString() },
    description: [`WHO  ${o.name ?? "Pat Example"}  (513) 555-0101  pat@example.com`, `WHERE  ${o.where ?? "1 Sample St, Cincinnati, OH, 45202"}`, "", "VEHICLE 1  2019 Honda CR-V  [Mid-size]", `  ${o.work ?? "Full Interior"}`, "",
      ...(o.price === null ? [] : ["PRICE", ...(o.price ?? ["Full Interior: $235", "Sales tax, 7.80%: $18.33", "TOTAL: $253.33"]).map((x: string) => `  ${x}`), `  ${o.paid ? "PAID IN FULL online" : "TO COLLECT on the day"}`])].join("\n") };
};
let events: Record<string, any[]>, handle: any;
beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  blob.clear(); resetRateLimits();
  for (const k of Object.keys(sessions)) delete sessions[k];
  for (const k of ["GHL_PRIVATE_TOKEN", "GHL_LOCATION_ID", "DRIVE_CLIENT_ID", "RESEND_API_KEY", "PAYPAL_CLIENT_ID"]) delete process.env[k];
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: "c", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: OWNER, STRIPE_SECRET_KEY: "sk_test_x", GOOGLE_BOOKED_CALENDAR_ID: cal("owner"),
    GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c",
    DETAILERS: JSON.stringify([{ name: "Kris", availability: cal("krisopen"), bookings: cal("Kris") }]),
  });
  blob.set("admin-team|people", { v: JSON.stringify({ [OWNER]: { name: "Robin", totp: "t", sv: "1" }, [KRIS]: { name: "Kris", role: "detailer", totp: "t", sv: "2", detailerId: "kris" } }), etag: "e0" });
  events = { [cal("Kris")]: [ev("job1")], [cal("owner")]: [] };
  vi.stubGlobal("fetch", async (url: any) => {
    const u = new URL(String(url));
    if (u.host === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    const m = u.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/)!;
    const list = events[decodeURIComponent(m[1]!)] ?? [];
    if (m[2]) { const e = list.find((x) => x.id === m[2]); return e ? new Response(JSON.stringify(e)) : new Response("{}", { status: 404 }); }
    return new Response(JSON.stringify({ items: list.filter((x) => Date.parse(x.end.dateTime) > Date.parse(u.searchParams.get("timeMin")!) && Date.parse(x.start.dateTime) < Date.parse(u.searchParams.get("timeMax")!)) }));
  });
  handle = (await import("../../netlify/functions/crew.mjs")).handle;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const as = (email: string, sv: string) => async (body: any) => {
  const cookie = `${SESSION_COOKIE}=${signToken({ email, sv, exp: Date.now() + 1e10 }, SECRET)}`;
  const r = await handle({ httpMethod: "POST", headers: { cookie }, body: JSON.stringify(body), live: false, after: (x: Promise<unknown>) => x });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};
const kris = as(KRIS, "2"), boss = as(OWNER, "1"), J1 = "kris:job1";
const open = async (e = ev("job1")) => { events[cal("Kris")] = [e]; await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 }); };
const on = (state: string, o: any = {}) => boss({ action: "tax_save", state, on: true, registered: true, exterior: true, interior: true, ...o });
const pay = (amount: string, tip = "0", method = "cash") => kris({ action: "pay", ref: J1, method, amount, tip });

describe("the place, from the address", () => {
  const D = "2027-01-12";
  it.each([
    ["1 Sample St, Cincinnati, OH, 45202", "OH", "hamilton", 780, ""],
    ["1 Sample St, Mason, OH 45040", "OH", "warren", 725, ""],
    ["1 Sample St, Mason, Ohio 45040-1234, USA", "OH", "warren", 725, ""],
    ["12345 Long Rd, West Chester, OH 45069", "OH", "butler", 650, ""],
    ["1 Sample St, Florence, KY 41042", "KY", null, 600, ""],
    ["1 Sample St, Lawrenceburg, IN 47025", "IN", null, 700, ""],
    ["1 Sample St, Loveland, OH 45140", "OH", "hamilton", 780, "split_zip"],
    ["1 Sample St, Columbus, OH 43085", "OH", null, 0, "unknown_zip"],
    ["1 Sample St, Covington, OH 41011", "", null, 0, "state_mismatch"],
    ["1 Sample St, New York, NY 10001", "", null, 0, "outside"],
    ["12345 Long Rd, Cincinnati", "", null, 0, "no_zip"],
    ["", "", null, 0, "no_zip"],
  ])("%s", (address, state, county, rateBp, problem) => {
    expect(placeFor(address, D)).toEqual({ state, county, rateBp, problem });
  });
  it("uses the rate in force on the day of the job", () => {
    const rows = [{ state: "OH" as const, county: "x", rateBp: 700, from: "2026-10-01" }, { state: "OH" as const, county: "x", rateBp: 725, from: "2027-04-01" }];
    expect([rateOn("OH", "x", "2027-03-31", rows), rateOn("OH", "x", "2027-04-01", rows)]).toEqual([700, 725]);
  });
  it("every state says where its rate and its rule came from", () => {
    for (const s of Object.values(SALES_TAX.states)) for (const u of [s.ratesSource, s.lawSource, s.register]) expect(u).toMatch(/^https:\/\/([\w.-]+\.)?(ohio|ky|in)\.gov(\/|$)/);
    for (const r of SALES_TAX.rates) expect(r.from).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
});

describe("the booking site", () => {
  it("still charges in all three states until config/sales-tax.json says otherwise", () => {
    expect(["45202", "45040", "41011", "47025"].map((z) => computeTax(10000, z, SEED_TAX_TABLE, 2026).taxCents)).toEqual([780, 725, 600, 700]);
  });
  it("a state switched off has no tax line and the same price before tax", () => {
    const off = { ...SEED_TAX_TABLE, rates: SEED_TAX_TABLE.rates.map((r) => (r.state === "IN" ? { ...r, rateBp: 0 } : r)) };
    const pkg = SEED_CATALOG.packages[0]!;
    const cart: any = { zip: "47025", vehicles: [{ sizeUpchargeCents: 0, packages: [pkg], addons: [] }], oneWayMinutes: 0 };
    const q = quote(cart, DEFAULT_RULES, off, 2026), was = quote(cart, DEFAULT_RULES, SEED_TAX_TABLE, 2026);
    expect(q.taxCents).toBe(0); expect(q.lines.some((l) => l.kind === "tax")).toBe(false);
    expect(q.totalCents).toBe(was.totalCents - was.taxCents);
  });
});

describe("the arithmetic", () => {
  it("rounds to the nearest cent, half a cent up", () => {
    expect(taxOn(23500, 780)).toBe(1833);
    expect(taxOn(1000, 725)).toBe(73); // 72.5
    expect(priced(23500, 725)).toEqual({ totalCents: 25204, taxCents: 1704, rateBp: 725 });
  });
  it("finds the tax already inside a total, the same amount adding it gives", () => {
    for (let c = 5000; c < 60000; c += 137) for (const r of [600, 650, 780]) expect(within(priced(c, r).totalCents, r).taxCents).toBe(priced(c, r).taxCents);
  });
  it("shares of uneven payments add up to the job's tax", () => {
    const job = { totalCents: 25333, tax: { cents: 1833, rateBp: 780 }, address: "1 Sample St, Cincinnati, OH 45202", day: "2027-01-12" };
    const r: any = { payments: [] };
    for (const amountCents of [3333, 1, 7777, 14222]) r.payments.push({ amountCents, tipCents: 999, tax: { cents: taxShare(job, r, amountCents) } });
    expect(r.payments.reduce((n: number, p: any) => n + p.tax.cents, 0)).toBe(1833);
    expect(taxShare(job, r, 500)).toBe(0);
  });
  it("tells inside work from outside work, and calls anything unclear both", () => {
    const k = (...work: string[]) => kindsOf({ vehicles: [{ work }] }).sort();
    expect(k("Full Interior", "+ Pet hair, Heavy")).toEqual(["interior"]);
    expect(k("Exterior Wash")).toEqual(["exterior"]);
    expect(k("Full Detail")).toEqual(["exterior", "interior"]);
    expect(kindsOf({ vehicles: [] }).sort()).toEqual(["exterior", "interior"]);
  });
});

describe("with every switch off, as it ships", () => {
  it("shows the tax a booking already has, and never adds to it", async () => {
    await open();
    const r = await pay("253.33", "35.25");
    expect(r.job.money).toEqual({ total: 25333, paid: 25333, tips: 3525, due: 0 });
    expect(r.job.tax).toMatchObject({ kind: "booked", cents: 1833, rateBp: 780, priceCents: 23500, state: "OH", county: "hamilton", check: "" });
    expect(r.job.payments[0].tax).toEqual({ cents: 1833, rateBp: 780, state: "OH", county: "hamilton", kind: "booked" });
  });
  it("a price typed in stays exactly that", async () => {
    await open(ev("job1", { price: null }));
    const r = await kris({ action: "set_total", ref: J1, total: "150" });
    expect(r.job.money.due).toBe(15000);
    expect(r.job.tax).toMatchObject({ kind: "none", cents: 0, check: "" });
  });
});

describe("the switch", () => {
  it("needs the owner, their word that they're registered, and what's taxed", async () => {
    expect((await kris({ action: "tax_save", state: "OH", on: true, registered: true, exterior: true, interior: true })).error).toBe("owner_only");
    expect((await on("OH", { registered: false })).error).toBe("tax_not_ready");
    expect((await on("OH", { interior: undefined })).error).toBe("tax_not_ready");
    expect((await on("OH", { exterior: false, interior: false })).error).toBe("tax_not_ready");
    expect((await on("XX")).error).toBe("not_found");
    expect((await on("OH")).settings.tax.OH).toMatchObject({ on: true, by: "Robin" });
  });
  it("survives saving the payment names", async () => {
    await on("OH");
    expect((await boss({ action: "settings_save", venmo: "x" })).settings.tax.OH.on).toBe(true);
  });
  it("adds the county's tax to a price typed in, only in that state", async () => {
    await on("OH");
    await open(ev("job1", { price: null, where: "1 Sample St, Mason, OH 45040" }));
    let r = await kris({ action: "set_total", ref: J1, total: "235" });
    expect(r.job.money.due).toBe(25204);
    expect(r.job.tax).toMatchObject({ kind: "app", cents: 1704, rateBp: 725, priceCents: 23500, county: "warren" });
    r = await kris({ action: "pay", ref: J1, method: "venmo", amount: "252.04", tip: "47" });
    expect(r.job.payments[0]).toMatchObject({ tipCents: 4700, tax: { cents: 1704, rateBp: 725, county: "warren", kind: "app" } });
  });
  it("adds nothing in a state that's off", async () => {
    await on("OH");
    await open(ev("job1", { price: null, where: "1 Sample St, Florence, KY 41042" }));
    const r = await kris({ action: "set_total", ref: J1, total: "235" });
    expect(r.job.money.due).toBe(23500); expect(r.job.tax.check).toBe("");
  });
  it("never taxes a booking that has its tax line twice", async () => {
    await on("OH"); await open();
    expect((await kris({ action: "day" })).jobs[0]).toMatchObject({ money: { due: 25333 }, tax: { kind: "booked", cents: 1833, check: "" } });
    expect((await boss({ action: "tax_fix", ref: J1, how: "add" })).error).toBe("tax_booked");
  });
  it("follows what's switched on: outside only, and flags a job with both", async () => {
    await on("OH", { interior: false });
    await open(ev("job1", { price: null, work: "Full Interior" }));
    expect((await kris({ action: "set_total", ref: J1, total: "100" })).job).toMatchObject({ money: { due: 10000 }, tax: { check: "" } });
    events[cal("Kris")] = [ev("job1", { price: null, work: "Exterior Wash" })];
    expect((await boss({ action: "set_total", ref: J1, total: "100" })).job.money.due).toBe(10780);
    events[cal("Kris")] = [ev("job1", { price: null, work: "Full Detail" })];
    expect((await boss({ action: "set_total", ref: J1, total: "100" })).job).toMatchObject({ money: { due: 10000 }, tax: { check: "mixed" } });
  });
});

describe("what it isn't sure of goes to the owner", () => {
  beforeEach(() => on("OH"));
  it("a ZIP on a county line: no tax until the owner picks the county", async () => {
    await open(ev("job1", { price: null, where: "1 Sample St, Loveland, OH 45140" }));
    expect((await kris({ action: "set_total", ref: J1, total: "200" })).job).toMatchObject({ money: { due: 20000 }, tax: { cents: 0, check: "split_zip" } });
    expect((await kris({ action: "tax_fix", ref: J1, state: "OH", county: "clermont", how: "add" })).error).toBe("owner_only");
    expect((await boss({ action: "tax_fix", ref: J1, how: "add" })).error).toBe("tax_pick");
    const r = await boss({ action: "tax_fix", ref: J1, state: "OH", county: "clermont", how: "add" });
    expect(r.job).toMatchObject({ money: { due: 21350 }, tax: { kind: "app", cents: 1350, county: "clermont", check: "" } });
  });
  it("a calendar price with no tax line: added, already in it, or none, as the owner says", async () => {
    await open(ev("job1", { price: ["TOTAL: $215.60"] }));
    expect((await kris({ action: "day" })).jobs[0].tax.check).toBe("no_tax_line");
    expect((await boss({ action: "tax_fix", ref: J1, how: "included" })).job).toMatchObject({ money: { due: 21560 }, tax: { cents: 1560, priceCents: 20000 } });
    expect((await boss({ action: "tax_fix", ref: J1, how: "none" })).job).toMatchObject({ money: { due: 20000 }, tax: { cents: 0, check: "" } });
  });
  it("won't add tax to a job already being paid, but can say it was in the price", async () => {
    await open(ev("job1", { price: ["TOTAL: $215.60"] }));
    await pay("215.60");
    expect((await boss({ action: "tax_fix", ref: J1, how: "add" })).error).toBe("tax_paid");
    expect((await boss({ action: "tax_fix", ref: J1, how: "included" })).job.payments[0].tax.cents).toBe(1560);
  });
  it("won't add a state that's off", async () => {
    await open(ev("job1", { price: ["TOTAL: $100"], where: "1 Sample St, Nowhere" }));
    expect((await boss({ action: "tax_fix", ref: J1, state: "KY", how: "add" })).error).toBe("tax_off");
  });
});

describe("paying in parts", () => {
  it("a Stripe code lists price, tax and tip, and the shares add up across ways to pay", async () => {
    await open();
    await pay("100");
    const c = await kris({ action: "card_start", ref: J1, amount: "153.33", tip: "35.25" });
    expect(sessions[c.session].lines).toEqual([["513 Auto Clean detail", 14224], ["Sales tax, 7.80%", 1109], ["Tip", 3525]]);
    sessions[c.session].payment_status = "paid";
    const r = await kris({ action: "card_check", ref: J1, session: c.session });
    expect(r.job.payments.map((p: any) => p.tax.cents)).toEqual([724, 1109]);
    expect(r.job.payments[1]).toMatchObject({ amountCents: 15333, tipCents: 3525 });
  });
  it("an undone payment gives its share back to the next one", async () => {
    await open();
    const id = (await pay("100")).job.payments[0].id;
    await kris({ action: "pay_void", ref: J1, id });
    expect((await pay("253.33")).job.payments[1].tax.cents).toBe(1833);
  });
});

describe("the month", () => {
  const month = (m = "2027-01") => boss({ action: "tax_month", month: m });
  it("is the owner's only", async () => {
    expect((await kris({ action: "tax_month" })).error).toBe("owner_only");
    expect((await kris({ action: "export", what: "tax" })).error).toBe("owner_only");
  });
  it("adds up by place and way to pay, tips apart, with website payments and unmarked jobs", async () => {
    await open();
    await pay("100", "10"); await pay("153.33", "0", "venmo");
    events[cal("owner")] = [
      ev("ky", { name: "Lee Sample", where: "2 Sample St, Covington, KY 41011", at: "2027-01-05T15:00:00Z", paid: true, price: ["Full Interior: $200", "Sales tax, 6.00%: $12", "TOTAL: $212"] }),
      ev("warren", { name: "Drew Testerly", where: "3 Sample St, Mason, OH 45040", at: "2027-01-06T15:00:00Z", price: ["Full Interior: $200", "Sales tax, 7.25%: $14.50", "TOTAL: $214.50"] }),
      ev("next", { where: "3 Sample St, Mason, OH 45040", at: "2027-01-20T15:00:00Z" }),
      ev("dec", { where: "3 Sample St, Mason, OH 45040", at: "2026-12-20T15:00:00Z" }),
    ];
    const m = await month();
    expect(m).toMatchObject({ month: "2027-01", calendar: true, salesCents: 43500, taxableCents: 43500, untaxedCents: 0, taxCents: 3033, tipsCents: 1000 });
    expect(m.places.map((g: any) => [g.name, g.salesCents, g.taxCents, g.rates])).toEqual([["Hamilton County", 23500, 1833, [780]], ["Kentucky, whole state", 20000, 1200, [600]]]);
    expect(m.places[0].methods).toEqual({ cash: { salesCents: 9276, taxCents: 724 }, venmo: { salesCents: 14224, taxCents: 1109 } });
    expect(m.places[1].methods).toEqual({ online: { salesCents: 20000, taxCents: 1200 } });
    expect(m.open.map((x: any) => [x.customer, x.tax.cents, x.tax.county])).toEqual([["Drew Testerly", 1450, "warren"]]);
    const { name, csv } = await boss({ action: "export", what: "tax", month: "2027-01" });
    expect(name).toBe("sales-tax-2027-01.csv");
    expect(csv).toContain("2027-01,OH,hamilton,7.80%,235.00,235.00,0.00,18.33");
    expect(csv).toContain("2027-01-05,Lee Sample,\"Full Interior, Lee Sample\",Paid online,KY,,6.00%,200.00,12.00");
    expect((await month("2026-12")).open).toHaveLength(1);
  });
  it("lists what the ZIP can't settle, and moves it when the owner picks", async () => {
    await open(ev("job1", { where: "1 Sample St, Loveland, OH 45140" })); await pay("253.33");
    expect((await month()).look).toMatchObject([{ ref: J1, why: "split_zip" }]);
    await boss({ action: "tax_fix", ref: J1, state: "OH", county: "warren" });
    const m = await month();
    expect(m.look).toEqual([]); expect(m.places).toMatchObject([{ county: "warren", taxCents: 1833 }]);
  });
  it("counts a payment saved before this existed", async () => {
    await open(); await pay("253.33");
    const k = `crew|job/${J1}`, r = JSON.parse(blob.get(k)!.v);
    delete r.payments[0].tax; delete r.job.tax; blob.set(k, { v: JSON.stringify(r), etag: "old" });
    expect((await month()).taxCents).toBe(1833);
  });
  it("says so when a price was typed over a booking", async () => {
    await open(); await boss({ action: "set_total", ref: J1, total: "200" }); await pay("200");
    const m = await month();
    expect(m).toMatchObject({ taxCents: 0, untaxedCents: 20000, look: [{ why: "price_changed" }] });
    expect(taxIn({ totalCents: null }, null)).toMatchObject({ kind: "none", cents: 0 });
  });
});
