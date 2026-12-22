/**
 * The detailer and owner day (netlify/functions/crew.mjs, _crew.mjs). The
 * calendar, the Blobs store, Stripe and Resend are stand-ins and every person
 * is made up: nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { SESSION_COOKIE, signToken } from "../../netlify/functions/_admin.mjs";
import { cents, clockIn, csv, dayOf, dayStart, jobFromEvent, shiftMinutes, weekOf } from "../../netlify/functions/_crew.mjs";

const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
let beforeWrite: ((k: string) => void) | null = null;
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: ({ name }: { name: string }) => {
    const k = (x: string) => `${name.replace("-preview", "")}|${x}`;
    return {
      get: async (x: string) => (blob.has(k(x)) ? JSON.parse(blob.get(k(x))!.v) : null),
      getWithMetadata: async (x: string) => (blob.has(k(x)) ? { data: JSON.parse(blob.get(k(x))!.v), etag: blob.get(k(x))!.etag, metadata: {} } : null),
      setJSON: async (x: string, v: unknown, o: any = {}) => {
        const hook = beforeWrite; beforeWrite = null; hook?.(x);
        const have = blob.get(k(x));
        if (o.onlyIfNew && have) return { modified: false };
        if (o.onlyIfMatch && have?.etag !== o.onlyIfMatch) return { modified: false };
        blob.set(k(x), { v: JSON.stringify(v), etag: `e${++tick}` });
        return { modified: true };
      },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.replace("-preview", "").length + 1) })) }),
    };
  },
}));
const sessions: Record<string, any> = {};
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: {
      create: async (o: any) => { const id = `cs_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/${id}`, metadata: o.metadata, amount_total: o.line_items.reduce((n: number, l: any) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open" }; return sessions[id]; },
      retrieve: async (id: string) => sessions[id],
    } };
  },
}));

const SECRET = "x".repeat(40), OWNER = "owner@example.com", KRIS = "kris@example.com", SAM = "sam@example.com";
const CAL = { kris: "krisbook@group.calendar.google.com", sam: "sambook@group.calendar.google.com", owner: "ownerbook@group.calendar.google.com" };
const NOON = Date.parse("2027-01-12T17:00:00Z"); // a Tuesday, noon in Cincinnati

const desc = (o: any = {}) => [`WHO  ${o.name ?? "Pat Example"}  ${o.phone ?? "(513) 555-0101"}  pat@example.com`, "WHERE  1 Sample St, Cincinnati, OH, 45202", "", "VEHICLE 1  2019 Honda CR-V  [Mid-size]", "  Full Interior", "  + Pet hair, Heavy", "", "PRICE", "  Full Interior: $235", `  TOTAL: $${o.total ?? "235"}`, `  ${o.paid ? "PAID IN FULL online" : "TO COLLECT on the day"}`, "  On site: about 3 hours", "", "ON ARRIVAL", "  Outdoor tap: Yes", "", "SOURCE", "  google ad"].join("\n");
const ev = (id: string, at: string, o: any = {}) => ({ id, summary: `Full Interior, ${o.name ?? "Pat Example"}`, start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + 3 * 3600_000).toISOString() }, description: desc(o) });

let events: Record<string, any[]>, calDown = false, mails: any[] = [];
let handle: (e: unknown) => Promise<any>;
const people = (x: any) => blob.set("admin-team|people", { v: JSON.stringify(x), etag: `e${++tick}` });

beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  blob.clear(); resetRateLimits(); calDown = false; mails = []; beforeWrite = null;
  for (const k of Object.keys(sessions)) delete sessions[k];
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: "c", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: OWNER, RESEND_API_KEY: "re_x", STRIPE_SECRET_KEY: "sk_test_x", GOOGLE_BOOKED_CALENDAR_ID: CAL.owner,
    GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c",
    DETAILERS: JSON.stringify([{ name: "Kris", availability: "krisopen@group.calendar.google.com", bookings: CAL.kris }, { name: "Sam", availability: "samopen@group.calendar.google.com", bookings: CAL.sam }]),
  });
  people({ [OWNER]: { name: "Elijah", totp: "t", sv: "1" }, [KRIS]: { name: "Kris", role: "detailer", totp: "t", sv: "2", detailerId: "kris" }, [SAM]: { name: "Sam", role: "detailer", totp: "t", sv: "3", detailerId: "sam" } });
  events = { [CAL.kris]: [ev("job1", "2027-01-12T15:00:00Z"), ev("job2", "2027-01-12T20:00:00Z", { name: "Lee Sample", phone: "(513) 555-0102" })], [CAL.sam]: [ev("samjob", "2027-01-12T15:00:00Z", { name: "Sam Customer", phone: "(513) 555-0103" })], [CAL.owner]: [] };
  vi.stubGlobal("fetch", async (url: any, init?: any) => {
    const u = new URL(String(url));
    if (u.host === "oauth2.googleapis.com") return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }));
    if (u.host === "api.resend.com") { mails.push(JSON.parse(init.body)); return new Response("{}"); }
    const m = u.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/);
    if (!m) throw new Error("unexpected fetch " + url);
    if (calDown) return new Response("{}", { status: 500 });
    const list = events[decodeURIComponent(m[1]!)] ?? [];
    if (m[2]) { const e = list.find((x) => x.id === decodeURIComponent(m[2]!)); return e ? new Response(JSON.stringify(e)) : new Response("{}", { status: 404 }); }
    const a = Date.parse(u.searchParams.get("timeMin")!), b = Date.parse(u.searchParams.get("timeMax")!);
    return new Response(JSON.stringify({ items: list.filter((x) => !x.start.dateTime || (Date.parse(x.end.dateTime) > a && Date.parse(x.start.dateTime) < b)) }));
  });
  ({ handle } = await import("../../netlify/functions/crew.mjs"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const as = (email: string, sv: string) => async (body: any) => {
  const cookie = `${SESSION_COOKIE}=${signToken({ email, sv, exp: Date.now() + 1e9 }, SECRET)}`;
  const r = await handle({ httpMethod: "POST", headers: { cookie }, body: JSON.stringify(body), live: false });
  return { status: r.statusCode, ...JSON.parse(r.body) };
};
const kris = as(KRIS, "2"), sam = as(SAM, "3"), boss = as(OWNER, "1");
const later = (min: number) => vi.setSystemTime(Date.now() + min * 60_000);
const J1 = "kris:job1", J2 = "kris:job2";
const payAll = (ref: string, tip = "0") => kris({ action: "pay", ref, method: "cash", amount: "235", tip });

describe("the day, in order", () => {
  it("runs clock in, job, break, job, clock out", async () => {
    expect((await kris({ action: "clock_in" })).shift.in).toBe(NOON);
    expect((await kris({ action: "job_start", ref: J1 })).status).toBe(200);
    later(60); await kris({ action: "break_start" });
    later(30); await kris({ action: "break_end" });
    await payAll(J1, "20");
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
    expect((await kris({ action: "job_start", ref: J2 })).status).toBe(200);
    await payAll(J2);
    later(90); await kris({ action: "job_complete", ref: J2 });
    const out = await kris({ action: "clock_out" });
    expect(out.finished.minutes).toEqual({ total: 180, breaks: 30 });
    expect((await kris({ action: "day" })).shift).toBeNull();
    expect((await kris({ action: "week" })).tipsCents).toBe(2000);
  });
  it("won't start a second job while one is open", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect((await kris({ action: "job_start", ref: J2 })).error).toBe("finish_job_first");
    expect((await kris({ action: "job_start", ref: J1 })).shift.jobs).toHaveLength(1);
  });
  it("won't clock out with a job open, on a break, or with a job left", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect((await kris({ action: "clock_out" })).error).toBe("finish_job_first");
    await payAll(J1); await kris({ action: "job_complete", ref: J1 });
    const r = await kris({ action: "clock_out" });
    expect(r.error).toBe("jobs_left"); expect(r.left.map((x: any) => x.ref)).toEqual([J2]);
    await kris({ action: "break_start" });
    expect((await kris({ action: "clock_out" })).error).toBe("end_break_first");
    expect((await kris({ action: "job_start", ref: J2 })).error).toBe("end_break_first");
  });
  it("needs a clock-in before a job, and takes only one", async () => {
    expect((await kris({ action: "job_start", ref: J1 })).error).toBe("clock_in_first");
    await kris({ action: "clock_in" });
    expect((await kris({ action: "clock_in" })).error).toBe("already_in");
  });
  it("lets someone out when a job can't be finished, with a reason and a note to the owner", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect((await kris({ action: "job_cant", ref: J1 })).error).toBe("say_why");
    await kris({ action: "job_cant", ref: J1, reason: "Customer sent me home" });
    await kris({ action: "job_cant", ref: J2, reason: "Sick" });
    expect(mails).toHaveLength(2); expect(mails[0].to).toEqual([OWNER]);
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
  it("frees them when a job is taken off the calendar, started or not", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    events[CAL.kris] = [];
    expect((await kris({ action: "day" })).jobs[0].gone).toBe(true);
    expect((await kris({ action: "job_cant", ref: J1, reason: "Cancelled" })).status).toBe(200);
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
  it("counts a job added mid-day", async () => {
    events[CAL.kris] = []; await kris({ action: "clock_in" });
    events[CAL.kris] = [ev("late", "2027-01-12T21:00:00Z")];
    expect((await kris({ action: "clock_out" })).error).toBe("jobs_left");
  });
  it("lets a day with no jobs clock out, and never traps anyone when the calendar is down", async () => {
    await kris({ action: "clock_in" }); calDown = true;
    expect((await kris({ action: "clock_out" })).finished.unchecked).toBe(true);
    calDown = false; events[CAL.kris] = [];
    await kris({ action: "clock_in" });
    expect((await kris({ action: "clock_out" })).finished.unchecked).toBeUndefined();
  });
  it("keeps a shift that runs past midnight on the day it began", async () => {
    events[CAL.kris] = [ev("job1", "2027-01-12T23:00:00Z")];
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    vi.setSystemTime(Date.parse("2027-01-13T05:30:00Z"));
    const d = await kris({ action: "day" });
    expect(d.today).toBe("2027-01-13"); expect(d.openJob).toBe(J1); expect(d.jobs.some((j: any) => j.ref === J1)).toBe(true);
    await payAll(J1); await kris({ action: "job_complete", ref: J1 });
    expect((await kris({ action: "clock_out" })).finished.day).toBe("2027-01-12");
  });
  it("doesn't lose a tap when two land at once", async () => {
    await kris({ action: "clock_in" });
    const r = await Promise.all([kris({ action: "job_start", ref: J1 }), kris({ action: "job_start", ref: J2 })]);
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    await kris({ action: "job_cant", ref: J1, reason: "x" }).catch(() => {});
  });
});

describe("who sees what", () => {
  it("shows a detailer only their own jobs, without the customer's email or where they came from", async () => {
    const d = await kris({ action: "day" });
    expect(d.jobs.map((j: any) => j.ref)).toEqual([J1, J2]);
    expect(d.jobs[0]).toMatchObject({ name: "Pat Example", phone: "5135550101", address: "1 Sample St, Cincinnati, OH, 45202", totalCents: 23500 });
    expect(JSON.stringify(d)).not.toMatch(/pat@example|google ad/);
  });
  it("refuses another detailer's job on every action that takes one", async () => {
    await kris({ action: "clock_in" });
    for (const action of ["job_start", "job_complete", "job_cant", "history", "note", "photo_add", "photo", "card_check", "report"]) {
      const r = await kris({ action, ref: "sam:samjob", reason: "x", words: "x", type: "other" });
      expect([action, r.error]).toEqual([action, "not_yours"]);
    }
    for (const ref of ["owner:job1", "kris:../../x", "", null, "kris:nope1"]) expect((await kris({ action: "job_start", ref })).status).toBe(409 - (ref === "owner:job1" ? 6 : 0));
  });
  it("shows the same customer's earlier jobs, whoever did them, and nobody else's", async () => {
    events[CAL.sam]!.push(ev("old1", "2026-10-01T15:00:00Z"), ev("old2", "2026-10-02T15:00:00Z", { phone: "(513) 555-0999", name: "Not Pat" }));
    const h = await kris({ action: "history", ref: J1 });
    expect(h.jobs).toHaveLength(1); expect(h.jobs[0]).toMatchObject({ day: "2026-10-01", by: "Sam" });
  });
  it("keeps the owner's screens and changes from a detailer", async () => {
    for (const action of ["overview", "export", "settings_save", "shift_fix", "job_close", "report_done"]) expect((await kris({ action })).status).toBe(403);
    expect((await boss({ action: "overview" })).jobs).toHaveLength(3);
  });
  it("turns away a removed person, a reset one, and no cookie", async () => {
    expect((await as(KRIS, "old")({ action: "day" })).status).toBe(401);
    people({ [OWNER]: { totp: "t", sv: "1" } });
    expect((await kris({ action: "day" })).status).toBe(401);
    expect((await handle({ httpMethod: "POST", headers: {}, body: "{}" })).statusCode).toBe(401);
  });
  it("gives a detailer with no calendar linked no jobs", async () => {
    people({ [KRIS]: { name: "Kris", role: "detailer", totp: "t", sv: "2" } });
    const d = await kris({ action: "day" });
    expect(d.linked).toBe(false); expect(d.jobs).toEqual([]);
    expect((await kris({ action: "job_start", ref: J1 })).error).toBe("not_yours");
  });
});

describe("money", () => {
  beforeEach(async () => { await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 }); });
  it("keeps the job amount and the tip apart, splits payments, and records a double tap once", async () => {
    await kris({ action: "pay", ref: J1, method: "venmo", amount: "100", tip: "20", id: "tap-00001" });
    const r = await kris({ action: "pay", ref: J1, method: "venmo", amount: "100", tip: "20", id: "tap-00001" });
    expect(r.job.money).toEqual({ total: 23500, paid: 10000, tips: 2000, due: 13500 });
    expect((await kris({ action: "job_complete", ref: J1 })).error).toBe("not_paid");
    await kris({ action: "pay", ref: J1, method: "cash", amount: "135" });
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
  });
  it("completes unpaid only with a reason, and tells the owner", async () => {
    expect((await kris({ action: "job_complete", ref: J1, unpaidReason: "Paying Elijah tonight" })).status).toBe(200);
    expect(mails).toHaveLength(1);
  });
  it("voids a mistake without erasing it, and only while the job is open", async () => {
    const id = (await payAll(J1)).job.payments[0].id;
    const r = await kris({ action: "pay_void", ref: J1, id });
    expect(r.job.money.due).toBe(23500); expect(r.job.payments[0].void.by).toBe("Kris");
    await payAll(J1); await kris({ action: "job_complete", ref: J1 });
    expect((await payAll(J1)).error).toBe("start_job_first");
    expect((await boss({ action: "pay", ref: J1, method: "cash", amount: "0", tip: "10" })).status).toBe(200);
  });
  it("takes a card only when Stripe says it's paid, once, and only for the job that started it", async () => {
    const c = await kris({ action: "card_start", ref: J1, amount: "235", tip: "15" });
    expect((await kris({ action: "card_check", ref: J1, session: c.session })).paid).toBe(false);
    sessions[c.session].payment_status = "paid";
    await kris({ action: "card_check", ref: J1, session: c.session });
    const r = await kris({ action: "card_check", ref: J1, session: c.session });
    expect(r.job.payments).toHaveLength(1);
    expect(r.job.payments[0]).toMatchObject({ amountCents: 23500, tipCents: 1500, proof: "stripe" });
    expect((await kris({ action: "card_check", ref: J2, session: c.session })).error).toBe("no_payment");
    expect((await kris({ action: "pay_void", ref: J1, id: c.session })).error).toBe("stripe_payment");
  });
  it("won't let a card be typed in as paid, or take a bad amount", async () => {
    expect((await kris({ action: "pay", ref: J1, method: "card", amount: "235" })).error).toBe("pick_method");
    for (const amount of ["-5", "abc", "1e9", "12.345", "0"]) expect((await kris({ action: "pay", ref: J1, method: "cash", amount })).error).toBe("bad_amount");
  });
  it("lets a detailer set a price only when the booking has none", async () => {
    expect((await kris({ action: "set_total", ref: J1, total: "1" })).error).toBe("owner_only");
    events[CAL.kris]![0].description = "WHO  Pat Example  (513) 555-0101";
    expect((await kris({ action: "set_total", ref: J1, total: "150" })).job.money.due).toBe(15000);
  });
  it("needs nothing collected on a job paid online", async () => {
    events[CAL.kris]![0].description = desc({ paid: true });
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
  });
  it("retries when another phone wrote first, keeping both payments", async () => {
    beforeWrite = () => { const k = `crew|job/${J1}`, x = JSON.parse(blob.get(k)!.v); x.payments.push({ id: "other", method: "cash", amountCents: 5000, tipCents: 0, at: Date.now() }); blob.set(k, { v: JSON.stringify(x), etag: "changed" }); };
    expect((await payAll(J1)).job.payments).toHaveLength(2);
  });
});

describe("photos, miles, reports, owner fixes", () => {
  it("stores a JPEG and refuses anything else", async () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300)]).toString("base64");
    const r = await kris({ action: "photo_add", ref: J1, kind: "after", data: jpg });
    expect((await kris({ action: "photo", ref: J1, id: r.job.photos[0].id })).data).toBe(jpg);
    expect((await sam({ action: "photo", ref: J1, id: r.job.photos[0].id })).error).toBe("not_yours");
    expect((await kris({ action: "photo_add", ref: J1, data: Buffer.from("<svg onload=x>".repeat(30)).toString("base64") })).error).toBe("bad_photo");
  });
  it("keeps miles to the person and the week, and exports safely", async () => {
    await kris({ action: "miles_add", from: "=HYPERLINK(1)", to: "B", purpose: "Between jobs", miles: "7.25" });
    expect((await kris({ action: "week" })).miles[0].miles).toBe(7.3);
    expect((await sam({ action: "week" })).miles).toEqual([]);
    expect((await boss({ action: "export", what: "miles" })).csv).toContain("'=HYPERLINK(1)");
    expect((await kris({ action: "miles_add", from: "A", to: "B", purpose: "x", miles: "9999" })).error).toBe("fill_all");
  });
  it("lets the owner end a forgotten shift and keeps the old times", async () => {
    const s = (await kris({ action: "clock_in" })).shift; later(600);
    const person = s.person;
    expect((await boss({ action: "shift_fix", person, id: s.id, day: s.day, in: NOON, out: NOON + 3600_000 })).error).toBe("say_why");
    await boss({ action: "shift_fix", person, id: s.id, day: s.day, in: NOON, out: NOON + 3600_000, reason: "Forgot to clock out" });
    const w = await boss({ action: "week" });
    expect(w.shifts[0].minutes.total).toBe(60); expect(w.shifts[0].edits[0]).toMatchObject({ in: NOON, out: null, why: "Forgot to clock out" });
    expect((await kris({ action: "day" })).shift).toBeNull();
  });
  it("sends a report to the owner's list until it's marked done", async () => {
    await kris({ action: "report", type: "damage", words: "Scratch on the left door before I started", ref: J1 });
    const [r] = (await boss({ action: "overview" })).reports;
    expect(r).toMatchObject({ type: "damage", by: "Kris" });
    await boss({ action: "report_done", id: r.id });
    expect((await boss({ action: "overview" })).reports).toEqual([]);
  });
  it("takes only a Google review link", async () => {
    expect((await boss({ action: "settings_save", reviewUrl: "https://evil.example/google.com" })).error).toBe("bad_review_link");
    expect((await boss({ action: "settings_save", reviewUrl: "javascript:alert(1)" })).error).toBe("bad_review_link");
    expect((await boss({ action: "settings_save", venmo: "@Some-Handle", reviewUrl: "https://g.page/r/abc/review" })).settings.venmo).toBe("Some-Handle");
  });
});

describe("the small parts", () => {
  it("knows Cincinnati's days, winter, summer and on the clock-change days", () => {
    for (const d of ["2027-01-12", "2027-07-04", "2027-03-14", "2027-11-07"]) { expect(dayOf(dayStart(d))).toBe(d); expect(dayOf(dayStart(d) - 1)).not.toBe(d); }
    expect(weekOf("2027-01-12")).toBe("2027-01-10"); expect(weekOf("2027-01-10")).toBe("2027-01-10");
  });
  it("leaves days off, OPEN blocks and all-day notes out", () => {
    const at = { start: { dateTime: "2027-01-12T15:00:00Z" }, end: { dateTime: "2027-01-12T18:00:00Z" } };
    for (const summary of ["OPEN", "Day off", "BEST"]) expect(jobFromEvent({ id: "a", summary, location: "x", ...at }, "kris")).toBeNull();
    expect(jobFromEvent({ id: "a", summary: "Note", start: { date: "2027-01-12" } }, "kris")).toBeNull();
    expect(jobFromEvent({ id: "a", summary: "Dentist", ...at }, "kris")).toBeNull();
    expect(jobFromEvent({ id: "abcd", summary: "Full, Pat", description: "<b>call</b> 513-555-0101", ...at }, "kris")).toMatchObject({ phone: "5135550101", name: "Pat", notes: "call 513-555-0101" });
  });
  it("reads vehicles, work and price lines", () => {
    const j = jobFromEvent(ev("abcd", "2027-01-12T15:00:00Z"), "kris")!;
    expect(j.vehicles).toEqual([{ label: "2019 Honda CR-V  [Mid-size]", work: ["Full Interior", "+ Pet hair, Heavy"] }]);
    expect(j.price).toEqual(["Full Interior: $235"]); expect(j.arrival).toEqual(["Outdoor tap: Yes"]);
  });
  it("reads money and writes CSV", () => {
    expect(["", "12", "$1,234.5", "x"].map(cents)).toEqual([0, 1200, 123450, null]);
    expect(csv([["a,b", 'c"d', "=1+1", -5]])).toBe('"a,b","c""d",\'=1+1,-5');
    const s = clockIn(null, { id: "1", now: 0, person: "p" }); s.breaks.push({ start: 60_000 });
    expect(shiftMinutes(s, 120_000)).toEqual({ total: 2, breaks: 1 });
  });
});
