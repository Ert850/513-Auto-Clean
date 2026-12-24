/**
 * The owner's books (netlify/functions/_books.mjs and books.mjs,
 * docs/BOOKS.md): the maths, matching the app with the sheet, who may see it,
 * and what happens when Google is down or a row is half filled in. Every name
 * and number here is made up and nothing leaves the machine.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { SESSION_COOKIE, signToken } from "../../netlify/functions/_admin.mjs";
import * as booksModule from "../../netlify/functions/_books.mjs";

const B = booksModule as any;
const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: ({ name }: { name: string }) => {
    const k = (x: string) => `${name}|${x}`;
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
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.length + 1) })) }),
    };
  },
}));
let stripeAsked: string[] = [], stripeRefunds: any[] = [];
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: { retrieve: async (id: string) => { stripeAsked.push(id); return { id, payment_intent: { latest_charge: { balance_transaction: { fee: 777 }, refunds: { data: stripeRefunds } } } }; } } };
    paymentIntents = { search: async () => ({ data: [] }) };
  },
}));

// ---- the maths ------------------------------------------------------------------
const TOPS: Record<string, string> = { business: "Category", type: "Type", day: "Date", cost: "Cost", why: "Purpose", price: "Job Cost", miles: "Distance", tip: "Tip", tax: "Sales Tax", who: "Who", taxed: "Sales Tax", cat: "Type", received: "Math Check", discount: "Discount calc", tipTeam: "Employee non-cash tip", tipCash: "Employee cash tip", tipOwner: "Owner tip", comp: "Card fee comp", fee: "Card fee" };
type Row = Record<string, unknown>;
const row = (type: string, day: string, o: Row = {}): Row => ({ business: "513 Auto Clean", type, day, who: "Owner", ...o });
const readAll = (rows: Row[], top: Row = TOPS) => B.readRows({ rows: rows.length + 1, cell: (i: number, k: string) => (i ? rows[i - 1]![k] : top[k]), business: "513 Auto Clean" });
const year = (entries: any[], y = "2026", rates = B.START_RATES) => B.yearView(entries, y, rates);

describe("the maths", () => {
  it("keeps sales tax out of money in, and counts a helper's tip in because payroll pays it out", () => {
    const { entries } = readAll([
      row("Income", "3/4/2026", { price: 200, tax: 14, tip: 30, tipOwner: 30, comp: 6, fee: 5 }),
      row("Income", "3/5/2026", { price: 100, tax: 7, tip: 20, tipTeam: 20, who: "Employee" }),
      row("Income", "3/6/2026", { price: 100, tax: 7, tip: 15, tipCash: 15, who: "Employee" }),
      row("Expense", "3/9/2026", { cost: 80, cat: "Payroll/Benefits" }),
      row("Expense", "3/9/2026", { cost: 50, cat: "COGS" }),
      row("Mileage", "3/9/2026", { miles: 10 }), row("Mileage", "3/9/2026", { miles: 40, who: "Employee" }),
    ]);
    const t = year(entries).months[2];
    expect(t).toMatchObject({ salesCents: 40000, tipsCents: 3000, passCents: 2000, teamCashCents: 1500, compCents: 600, inCents: 45600, taxCents: 2800, jobs: 3, miles: 10, teamMiles: 40, marginBp: 8750 });
    expect(t.costs).toEqual({ payroll: 8000, cogs: 5000, fees: 500, miles: 725 });
    expect(t.profitCents).toBe(45600 - 14225);
  });
  it("carries the running balance over from the year before", () => {
    const { entries } = readAll([row("Income", "12/30/2026", { price: 100 }), row("Expense", "1/2/2027", { cost: 30, cat: "COGS" })]);
    const y = year(entries, "2027");
    expect([y.before, y.total.profitCents, y.months[0].runCents, y.months[11].runCents, y.entries[0].runCents]).toEqual([10000, -3000, 7000, 7000, 7000]);
    expect(y.months[5].marginBp).toBeNull();
  });
  it("uses the mileage rate in force that day", () => {
    const rates = [{ from: "2026-01-01", milli: 725 }, { from: "2026-07-01", milli: 760 }];
    expect([B.milesCost(10, "2026-06-30", rates), B.milesCost(10, "2026-07-01", rates), B.milesCost(10, "2027-02-01", rates)]).toEqual([725, 760, 760]);
  });
  it("gives a refund back from the price, tax and tip, to the cent, in parts or at once", () => {
    const e = { priceCents: 20000, taxCents: 1560, tipOwnerCents: 3000 };
    const sum = (r: any) => Object.values(r).reduce((n: number, c: any) => n + c, 0);
    for (const c of [1, 999, 12345, 24560]) expect(sum(B.splitRefund(e, c))).toBe(-c);
    expect(sum(B.splitRefund(e, 99999))).toBe(-24560);
  });
});

describe("reading the sheet", () => {
  it("takes the discount off before the 7%, keeps a figure someone typed, and none when exempt", () => {
    const { entries } = readAll([
      row("Income", "5/1/2026", { price: 200, discount: 20, tax: 14 }), row("Income", "5/2/2026", { price: 200, tax: 15.6 }),
      row("Income", "5/3/2026", { price: 200, tax: 14, taxed: "Exempt/Non-Profit/Other" }), row("Income", "5/4/2026", { price: 0, tax: 0, tip: 25, tipOwner: 25 }),
    ]);
    expect(entries.map((e: any) => [e.priceCents, e.taxCents])).toEqual([[18000, 1260], [20000, 1560], [20000, 0], [0, 0]]);
    expect(year(entries).total.jobs).toBe(3); // a tip on its own isn't a job
  });
  it("gives the same tax whether or not the sheet's own formula takes the discount off", () => {
    const tax = (v: number, taxed = "Yes") => readAll([row("Income", "5/1/2026", { price: 200, discount: 20, tax: v, taxed })]).entries[0].taxCents;
    expect([tax(14), tax(12.6), tax(14, "No"), tax(0, "No")]).toEqual([1260, 1260, 0, 0]);
  });
  it("puts a card fee typed as its own cost under fees, and never keeps who it was for", () => {
    const got = readAll([row("Expense", "5/1/2026", { cost: "$1,250.50", cat: "General/Administrative", why: "Venmo fee Pat Private" }), row("Expense", "5/2/2026", { cost: 9, cat: "Snacks", why: "Pat Private" })]);
    expect(got.entries.map((e: any) => [e.cat, e.costCents])).toEqual([["fees", 125050], ["none", 900]]);
    expect(JSON.stringify(got)).not.toContain("Private");
  });
  it("lists half-filled and odd rows instead of guessing, and leaves other businesses out", () => {
    const { entries, odd } = readAll([
      row("Income", "", { price: 10 }), row("Expense", "2/30/2026", { cost: 5 }), row("Expense", "2/3/2026", { cost: "ask" }), row("Income", "2/3/2026", {}), row("Gift", "2/3/2026", { cost: 5 }),
      row("Income", "2/3/2026", { business: "Another One", price: 10 }), row("Income", "2/3/2026", { business: "", price: 10 }), {},
      row("Income", "2/4/2026", { price: 100, tax: 7, received: 120 }), row("Income", "2/5/2026", { price: 100, tax: 7, tip: 80, tipOwner: 80 }),
      row("Income", "2/6/2026", { business: " 513 auto clean ", price: 100, tax: 7, tip: 10, tipCash: 10, who: "Employee", received: 107 }),
    ]);
    expect(odd.map((o: any) => [o.row, o.why])).toEqual([[2, "day"], [3, "day"], [4, "amount"], [5, "amount"], [6, "type"], [8, "business"], [10, "total"], [11, "tip"]]);
    expect(entries.map((e: any) => e.row)).toEqual([10, 11, 12]);
  });
  it("says so when it's another tab or the columns moved", () => {
    expect(readAll([row("Income", "1/1/2026", { price: 5 })], { ...TOPS, price: "Notes" })).toEqual({ error: "wrong_tab" });
  });
  it("reads a CSV with commas, quotes and line breaks in a cell", () => {
    expect(B.csvTable('\ufeffa,"b, ""c""\nd",e\r\n1,,3')).toEqual([["a", 'b, "c"\nd', "e"], ["1", "", "3"]]);
  });
  it.each([["$1,234.50", 123450], ["($3.20)", -320], ["-$3.20", -320], [12.345, 1235], ["", 0], ["ask", null], ["=1+1", null]])("%s is %s cents", (v, c) => { expect(B.moneyIn(v)).toBe(c); });
});

describe("once, not twice", () => {
  const app = (o: Row = {}) => ({ id: "pay:kris:j1:p1", src: "app", kind: "income", day: "2026-11-10", ref: "kris:j1", customer: "Pat", priceCents: 20000, taxCents: 1560, tipOwnerCents: 2000, tipTeamCents: 0, feeCents: 0, ...o });
  const sheet = (rows: Row[]) => readAll(rows).entries;
  const total = (r: any) => year(r.entries).total;
  it("a sure pair counts once, as the app has it, with the sheet's card fee", () => {
    const r = B.combine({ app: [app()], sheet: sheet([row("Income", "11/11/2026", { price: 200, tax: 14, tip: 20, tipOwner: 20, fee: 5 })]) });
    expect([total(r).salesCents, total(r).jobs, total(r).costs.fees, r.look.length, r.aside.length]).toEqual([20000, 1, 500, 0, 1]);
  });
  it("a maybe counts once and is asked about, and the owner's answer sticks", () => {
    const rows = sheet([row("Income", "11/12/2026", { price: 200, tax: 14, tip: 5, tipOwner: 5 })]);
    const r = B.combine({ app: [app()], sheet: rows }), key = r.look[0].key;
    expect([r.look[0].what, total(r).jobs]).toEqual(["same", 1]);
    const two = B.combine({ app: [app()], sheet: rows, choices: { [key]: "different" } }), one = B.combine({ app: [app()], sheet: rows, choices: { [key]: "same" } });
    expect([total(two).jobs, two.look.length, total(one).jobs, one.look.length]).toEqual([2, 0, 1, 0]);
  });
  it("two jobs that both fit one row are never dropped without asking", () => {
    const r = B.combine({ app: [app(), app({ id: "pay:kris:j2:p2", ref: "kris:j2" })], sheet: sheet([row("Income", "11/10/2026", { price: 200, tip: 20, tipOwner: 20 })]) });
    expect([total(r).jobs, r.look.map((l: any) => l.what)]).toEqual([2, ["same"]]);
  });
  it("two rows alike on the sheet both count until the owner says otherwise", () => {
    const rows = sheet([row("Expense", "11/1/2026", { cost: 20, cat: "COGS" }), row("Expense", "11/1/2026", { cost: 20, cat: "COGS" })]);
    const r = B.combine({ app: [], sheet: rows });
    expect([total(r).costCents, r.look[0].what]).toEqual([4000, "twin"]);
    expect(total(B.combine({ app: [], sheet: rows, choices: { [r.look[0].key]: "drop" } })).costCents).toBe(2000);
  });
  it("a cost with no kind is asked about, and a choice survives the sheet being sorted", () => {
    const a = row("Expense", "11/1/2026", { cost: 20 }), b = row("Expense", "11/2/2026", { cost: 30, cat: "COGS" });
    const key = B.combine({ app: [], sheet: sheet([a, b]) }).look[0].key;
    const r = B.combine({ app: [], sheet: sheet([b, a]), choices: { [key]: "office" } });
    expect([total(r).costs, r.look.length]).toEqual([{ office: 2000, cogs: 3000 }, 0]);
  });
  it("notices a monthly cost with a month missing, and only that", () => {
    const m = (d: string, cost = 34) => row("Expense", d, { cost, cat: "General/Administrative" });
    const rows = sheet([m("6/5/2026"), m("7/5/2026"), m("8/5/2026"), m("10/5/2026"), m("1/9/2026", 50), m("9/9/2026", 50)]);
    expect(B.gaps(rows).map((l: any) => l.day)).toEqual(["2026-09-05"]);
    expect(B.gaps(rows, { [B.gaps(rows)[0].key]: "no" })).toEqual([]);
  });
});

describe("the ledger and the bills", () => {
  const e = { id: "hand:1", src: "hand", kind: "cost", day: "2026-11-01", costCents: 500, cat: "cogs" };
  it("adding the same again changes nothing, a correction keeps what it was", () => {
    const one = B.merge({}, [e], 1, "Robin");
    expect(B.merge(one, [e], 2)).toBeNull();
    const two = B.merge(one, [{ ...e, costCents: 600 }], 3, "Robin");
    expect(two["hand:1"].log).toEqual([{ at: 3, by: "Robin", was: { costCents: 500 } }]);
    expect(B.merge({}, [{ ...e, void: true }], 1)).toBeNull(); // never written, so nothing to take out
  });
  it("a bill for the 31st lands on the last day, and a paused one adds nothing", () => {
    const bill = { id: "b", costCents: 100, cat: "office", note: "Phone", dayOfMonth: 31, next: "2027-01" };
    const r = B.billsDue([bill], "2027-03-01");
    expect([r.entries.map((x: any) => x.day), r.bills[0].next]).toEqual([["2027-01-31", "2027-02-28"], "2027-03"]);
    expect(B.billsDue([{ ...bill, paused: true }], "2027-03-01").entries).toEqual([]);
    expect([B.startMonth(bill, "2027-03-02"), B.startMonth({ ...bill, dayOfMonth: 1 }, "2027-12-02")]).toEqual(["2027-03", "2028-01"]);
  });
});

// ---- the endpoint ---------------------------------------------------------------
const SECRET = "x".repeat(40), OWNER = "owner@example.com", KRIS = "kris@example.com";
const cal = (n: string) => `${n}book@group.calendar.google.com`;
const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const ev = (id: string, day: string, o: any = {}) => ({ id, summary: `Full Interior, ${o.name ?? "Pat Example"}`, start: { dateTime: `${day}T15:00:00Z` }, end: { dateTime: `${day}T18:00:00Z` },
  description: [`WHO  ${o.name ?? "Pat Example"}  (513) 555-0101  pat@example.com`, "WHERE  1 Sample St, Cincinnati, OH, 45202", "", "VEHICLE 1  2019 Honda CR-V  [Mid-size]", "  Full Interior", "", "PRICE", "  Full Interior: $235", "  Sales tax, 7.80%: $18.33", "  TOTAL: $253.33", `  ${o.paid ? "PAID IN FULL online" : "TO COLLECT on the day"}`].join("\n") });
let events: any[], sheetRows: Row[], google: () => Response | null, asked: { url: URL; init: any }[], books: any;
beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2027-01-12T17:00:00Z"), toFake: ["Date"] });
  blob.clear(); resetRateLimits(); asked = []; stripeAsked = []; stripeRefunds = []; google = () => null;
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const k of ["GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_MAPS_SERVER_KEY", "PAYPAL_CLIENT_ID", "BOOKS_SHEET_ID"]) delete process.env[k];
  Object.assign(process.env, { GOOGLE_CLIENT_ID: "c", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: OWNER, STRIPE_SECRET_KEY: "sk_test_x", GOOGLE_BOOKED_CALENDAR_ID: cal("owner"), GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c",
    BOOKS_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "books@example.com", private_key: privateKey }), DETAILERS: JSON.stringify([{ name: "Kris", availability: cal("krisopen"), bookings: cal("Kris") }]) });
  const people = { v: JSON.stringify({ [OWNER]: { name: "Robin", totp: "t", sv: "1" }, [KRIS]: { name: "Kris", role: "detailer", totp: "t", sv: "2", detailerId: "kris" } }), etag: "e0" };
  blob.set("admin-team|people", people); blob.set("admin-team-preview|people", people);
  events = [ev("job1", "2027-01-08"), ev("job2", "2027-01-09", { name: "Lee Sample" })];
  sheetRows = [row("Expense", "12/3/2026", { cost: 40, cat: "COGS", why: "Sponges from Pat Private" })];
  vi.stubGlobal("fetch", async (url: any, init: any = {}) => {
    const u = new URL(String(url));
    asked.push({ url: u, init });
    if (u.host === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    if (u.host === "sheets.googleapis.com") return google() || new Response(JSON.stringify({ valueRanges: u.searchParams.getAll("ranges").map((r) => { const k = Object.keys(B.COLS).find((x) => r === `'Form Responses 1'!${B.COLS[x][0]}:${B.COLS[x][0]}`)!; return { values: [[TOPS[k], ...sheetRows.map((x) => x[k] ?? "")]] }; }) }));
    const list = u.pathname.includes(encodeURIComponent(cal("Kris"))) ? events : [];
    return new Response(JSON.stringify({ items: list.filter((x) => Date.parse(x.end.dateTime) > Date.parse(u.searchParams.get("timeMin")!) && Date.parse(x.start.dateTime) < Date.parse(u.searchParams.get("timeMax")!)) }));
  });
  books = await import("../../netlify/functions/books.mjs");
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });
const as = (email: string, sv: string, live = true) => async (body: any) => {
  const cookie = `${SESSION_COOKIE}=${signToken({ email, sv, exp: Date.now() + 1e10 }, SECRET)}`;
  const r = await books.handle({ httpMethod: "POST", headers: { cookie }, body: typeof body === "string" ? body : JSON.stringify(body), live });
  return { status: r.statusCode, raw: r.body as string, ...JSON.parse(r.body) };
};
const boss = as(OWNER, "1"), kris = as(KRIS, "2");
const has = (key: string) => (blob.has(key) ? JSON.parse(blob.get(key)!.v) : null);
const paidJob = (id: string, o: any = {}) => blob.set(`crew|job/kris:${id}`, { v: JSON.stringify({ ref: `kris:${id}`, job: { cal: "kris", name: "Pat Example", title: "Full Interior" }, workers: { someone: {} }, outcome: "done", payments: [{ id: `p-${id}`, method: "card", proof: "stripe", amountCents: 25333, tipCents: 2000, tax: { cents: 1833 }, at: Date.parse("2027-01-08T18:00:00Z"), ...o }] }), etag: `j${++tick}` });
const withSheet = () => { process.env.BOOKS_SHEET_ID = "made-up-sheet-id-for-tests"; };

describe("owners only", () => {
  it("tells a detailer nothing, whatever they ask, and reads nothing for them", async () => {
    await boss({ action: "refresh" });
    for (const body of ["{not json", ...["view", "refresh", "answer", "cost_save", "cost_remove", "receipt", "bill_save", "settings_save", "sheet_csv", "export", "nope"].map((action) => ({ action, id: "hand:1" }))]) {
      const r = await kris(body);
      expect([r.status, r.raw]).toEqual([403, '{"error":"owner_only"}']);
    }
    const out = await books.handle({ httpMethod: "POST", headers: {}, body: "{}", live: true });
    expect([out.statusCode, out.body]).toEqual([401, '{"error":"signed_out"}']);
  });
  it("a preview has its own books", async () => {
    await as(OWNER, "1", false)({ action: "cost_save", amount: "5", cat: "cogs", day: "2027-01-10" });
    expect([has("books|ledger"), Object.keys(has("books-preview|ledger")).length]).toEqual([null, 1]);
  });
});

describe("entries by themselves", () => {
  it("a paid job is one entry with its tax held, tip apart and fee, however often it runs", async () => {
    paidJob("job1");
    const a = await boss({ action: "refresh", force: true }), was = blob.get("books|ledger")!.etag, b = await boss({ action: "refresh", force: true });
    expect(a.total).toMatchObject({ salesCents: 23500, taxCents: 1833, tipsCents: 0, passCents: 2000, jobs: 1, inCents: 25500, profitCents: 25500 - 777 });
    expect([b.total, blob.get("books|ledger")!.etag, stripeAsked]).toEqual([a.total, was, ["p-job1"]]);
  });
  it("a job nobody paid for isn't counted, and is asked about", async () => {
    const r = await boss({ action: "refresh" });
    expect([r.total.inCents, r.look.map((l: any) => l.key).sort()]).toEqual([0, ["rate:2026-07-01", "skip:kris:job1", "skip:kris:job2"]]);
    const s = await boss({ action: "answer", key: "skip:kris:job1", value: "yes", label: "x" });
    expect(s.look.some((l: any) => l.key === "skip:kris:job1")).toBe(false);
    expect((await boss({ action: "answer", key: "skip:kris:job1", value: "" })).look.some((l: any) => l.key === "skip:kris:job1")).toBe(true);
  });
  it("paid on the website counts on the day of the job, and a refund comes off once", async () => {
    events = [ev("job1", "2027-01-08", { paid: true }), ev("soon", "2027-01-20", { paid: true })];
    paidJob("job9");
    stripeRefunds = [{ id: "re_1", status: "succeeded", amount: 2500, created: Date.parse("2027-01-10T15:00:00Z") / 1000 }, { id: "re_2", status: "failed", amount: 9999, created: 1 }];
    for (let i = 0; i < 2; i++) await boss({ action: "refresh", force: true });
    const r = await boss({ action: "view" });
    expect([r.total.jobs, r.total.refundCents, r.entries.filter((e: any) => e.kind === "refund").length]).toEqual([2, 2500 - Math.round(1833 * 2500 / 27333), 1]);
  });
  it("undoing a payment in the app takes it out and keeps the note of it", async () => {
    paidJob("job1"); await boss({ action: "refresh", force: true });
    paidJob("job1", { void: true });
    expect((await boss({ action: "refresh", force: true })).total.inCents).toBe(0);
    expect(has("books|ledger")["pay:kris:job1:p-job1"].log).toHaveLength(1);
  });
  it("goes on into 2027 with nothing new on the sheet", async () => {
    withSheet(); paidJob("job1");
    const r = await boss({ action: "refresh" });
    expect([r.year, r.years, r.months[0].inCents, r.before, r.sheet.through.cost]).toEqual(["2027", ["2026", "2027"], 25500, -4000, "2026-12-03"]);
  });
});

describe("the sheet", () => {
  it("is asked for only the columns it needs, to read only, and Purpose never leaves the server", async () => {
    withSheet();
    const r = await boss({ action: "refresh", year: "2026" });
    const calls = asked.filter((x) => x.url.host === "sheets.googleapis.com");
    expect([calls.length, calls[0]!.init.method ?? "GET", calls[0]!.url.searchParams.getAll("ranges").length, r.total.costCents]).toEqual([1, "GET", Object.keys(B.COLS).length, 4000]);
    const jwt = asked.map((x) => new URLSearchParams(x.init.body).get("assertion")).find(Boolean);
    if (jwt) expect(JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()).scope).toBe("https://www.googleapis.com/auth/spreadsheets.readonly");
    expect(r.raw + JSON.stringify([...blob])).not.toContain("Private");
  });
  it.each([
    [403, '{"error":{"message":"The caller does not have permission"}}', "sheet_share"], [403, '{"error":{"message":"Google Sheets API has not been used in project"}}', "sheet_api"],
    [400, "{}", "wrong_tab"], [404, "{}", "sheet_share"], [500, "{}", "sheet_down"],
  ])("%s from Google keeps the last good rows and says why", async (status, body, code) => {
    withSheet(); await boss({ action: "refresh" });
    google = () => new Response(body, { status });
    const r = await boss({ action: "refresh", force: true, year: "2026" });
    expect([r.status, r.sheet.error, r.sheet.rows, r.total.costCents]).toEqual([200, code, 1, 4000]);
  });
  it("is off without its ID, and says so with no account to read it", async () => {
    expect((await boss({ action: "refresh" })).sheet).toMatchObject({ on: false, error: "" });
    withSheet(); delete process.env.BOOKS_SERVICE_ACCOUNT_JSON;
    expect((await boss({ action: "refresh", force: true })).sheet.error).toBe("sheet_key");
  });
  it("its own account never becomes the calendar's", async () => {
    const { gcalAuthMode } = await import("../../netlify/functions/_gcal.mjs");
    expect(gcalAuthMode()).toBe("oauth");
  });
  it("can come in as its CSV download, and a wrong file changes nothing", async () => {
    const width = Math.max(...Object.values(B.COLS).map(([l]: any) => B.colIndex(l))) + 1;
    const line = (x: Row) => { const cells = Array(width).fill(""); for (const k in B.COLS) cells[B.colIndex(B.COLS[k][0])] = `"${x[k] ?? ""}"`; return cells.join(","); };
    const r = await boss({ action: "sheet_csv", year: "2026", csv: [TOPS, ...sheetRows].map(line).join("\r\n") });
    expect([r.sheet.from, r.total.costCents]).toEqual(["csv", 4000]);
    expect(await boss({ action: "sheet_csv", csv: "a,b\n1,2" })).toMatchObject({ status: 409, error: "wrong_tab" });
    expect((await boss({ action: "view", year: "2026" })).total.costCents).toBe(4000);
  });
  it("a calendar that's down still shows the books", async () => {
    withSheet();
    const f = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: any, i: any) => (String(u).includes("/calendar/") ? new Response("{}", { status: 500 }) : f(u, i)));
    expect(await boss({ action: "refresh", year: "2026" })).toMatchObject({ status: 200, calendar: false, total: { costCents: 4000 } });
  });
});

describe("costs, bills and files", () => {
  const cost = { action: "cost_save", tap: "a".repeat(16), amount: "12.50", cat: "cogs", day: "2027-01-10", note: "=HYPERLINK(1)" };
  it("a double tap saves one, and a change and a removal are kept in its history", async () => {
    await boss(cost); const r = await boss(cost), id = r.entries[0].id;
    expect(r.total.costCents).toBe(1250);
    expect((await boss({ ...cost, id, amount: "20" })).total.costCents).toBe(2000);
    expect((await boss({ action: "cost_remove", id })).total.costCents).toBe(0);
    expect(has("books|ledger")[id].log).toHaveLength(2);
  });
  it.each([[{ amount: "" }, "bad_amount"], [{ cat: "miles" }, "pick_category"], [{ day: "2027-02-30" }, "bad_day"], [{ day: "2027-06-01" }, "bad_day"], [{ id: "pay:kris:job1:p1" }, "not_found"], [{ id: "__proto__" }, "not_found"], [{ photo: "aGk=" }, "bad_photo"]])("refuses %j", async (o, error) => {
    expect(await boss({ ...cost, ...o })).toMatchObject({ status: 409, error });
  });
  it("a receipt photo is kept privately and only an owner gets it", async () => {
    const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(400)]).toString("base64"), r = await boss({ ...cost, photo }), id = r.entries[0].id;
    expect(r.raw).not.toContain(photo);
    expect((await boss({ action: "receipt", id })).data).toBe(photo);
    expect((await kris({ action: "receipt", id })).raw).toBe('{"error":"owner_only"}');
  });
  it("a bill adds itself once, and none for the months it was paused", async () => {
    const r = await boss({ action: "bill_save", tap: "b".repeat(16), note: "Phone", amount: "30", cat: "office", dayOfMonth: 12 }), id = r.bills[0].id;
    expect(r.total.costCents).toBe(3000);
    await boss({ action: "refresh", force: true });
    const bill = { action: "bill_save", id, note: "Phone", amount: "30", cat: "office", dayOfMonth: 12 };
    await boss({ ...bill, paused: true });
    vi.setSystemTime(Date.parse("2027-04-02T17:00:00Z"));
    const back = await boss({ ...bill, paused: false });
    expect([back.total.costCents, back.bills[0].next]).toEqual([3000, "2027-04"]);
  });
  it("a new mileage rate counts from its day", async () => {
    const r = await boss({ action: "settings_save", rate: 76, from: "2026-07-01" });
    expect([r.rates.length, r.look.some((l: any) => l.key === "rate:2026-07-01")]).toEqual([2, false]);
    expect(await boss({ action: "settings_save", rate: 7600, from: "2026-07-01" })).toMatchObject({ error: "bad_rate" });
  });
  it("the CSV can't run a formula", async () => {
    await boss(cost);
    const { csv, name } = await boss({ action: "export", month: "2027-01" });
    expect(name).toBe("books-2027-01.csv");
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });
});
