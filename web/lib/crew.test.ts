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
      delete: async (x: string) => { blob.delete(k(x)); },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.replace("-preview", "").length + 1) })) }),
    };
  },
}));
const sessions: Record<string, any> = {};
let giftPi: any = null;
const giftPis: Record<string, any> = {}; // more than one card at once
let loseAnswer = false; // Stripe does it, but its answer never comes back
vi.mock("stripe", () => ({
  default: class {
    checkout = { sessions: {
      create: async (o: any) => { const id = `cs_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/${id}`, metadata: o.metadata, amount_total: o.line_items.reduce((n: number, l: any) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open" }; return sessions[id]; },
      retrieve: async (id: string) => sessions[id],
      expire: async (id: string) => { sessions[id].status = "expired"; return sessions[id]; },
    } };
    paymentIntents = {
      search: async ({ query }: any) => ({ data: Object.values(giftPis).some((x) => query.includes(x.metadata.gift_code_hash)) ? Object.values(giftPis).filter((x) => query.includes(x.metadata.gift_code_hash)) : giftPi && query.includes(giftPi.metadata.gift_code_hash) ? [giftPi] : [] }),
      retrieve: async (id: string) => structuredClone(giftPis[id] || giftPi),
      update: async (id: string, o: any) => { const pi = giftPis[id] || giftPi; Object.assign(pi.metadata, o.metadata); if (loseAnswer) { loseAnswer = false; throw new Error("timeout"); } return structuredClone(pi); },
    };
  },
}));

const SECRET = "x".repeat(40), OWNER = "owner@example.com", KRIS = "kris@example.com", SAM = "sam@example.com";
const CAL = { kris: "krisbook@group.calendar.google.com", sam: "sambook@group.calendar.google.com", owner: "ownerbook@group.calendar.google.com" };
const NOON = Date.parse("2027-01-12T17:00:00Z"); // a Tuesday, noon in Cincinnati

const desc = (o: any = {}) => [`WHO  ${o.name ?? "Pat Example"}  ${o.phone ?? "(513) 555-0101"}  pat@example.com`, "WHERE  1 Sample St, Cincinnati, OH, 45202", "", "VEHICLE 1  2019 Honda CR-V  [Mid-size]", "  Full Interior", "  + Pet hair, Heavy", "", "PRICE", "  Full Interior: $235", `  TOTAL: $${o.total ?? "235"}`, `  ${o.paid ? "PAID IN FULL online" : "TO COLLECT on the day"}`, "  On site: about 3 hours", "", "ON ARRIVAL", "  Outdoor tap: Yes", "", "SOURCE", "  google ad"].join("\n");
const ev = (id: string, at: string, o: any = {}) => ({ id, summary: `Full Interior, ${o.name ?? "Pat Example"}`, start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + 3 * 3600_000).toISOString() }, description: desc(o) });

let events: Record<string, any[]>, calDown = false, mails: any[] = [];
const STAGES = ["Booked", "Confirmed", "In Progress", "Completed", "Paid", "Cancelled"];
let ghl: any, drive: any;
let handle: (e: unknown) => Promise<any>;
const people = (x: any) => blob.set("admin-team|people", { v: JSON.stringify(x), etag: `e${++tick}` });

beforeEach(async () => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  blob.clear(); resetRateLimits(); calDown = false; mails = []; beforeWrite = null;
  for (const k of Object.keys(sessions)) delete sessions[k];
  giftPi = null; loseAnswer = false;
  for (const k of Object.keys(giftPis)) delete giftPis[k];
  ghl = { down: false, contact: true, tags: ["ok service texts"], calls: [], moves: [], cards: [{ id: "o1", name: "Pat Example", pipelineStageId: "s-Booked" }] };
  drive = { down: false, folders: [], files: [] };
  for (const k of ["GHL_FEED", "GHL_TEST_ALLOW", "GHL_PRIVATE_TOKEN", "GHL_LOCATION_ID", "DRIVE_CLIENT_ID", "DRIVE_CLIENT_SECRET", "DRIVE_REFRESH_TOKEN"]) delete process.env[k];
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
    if (u.host === "services.leadconnectorhq.com") {
      if (ghl.down) return new Response("{}", { status: 500 });
      ghl.calls.push([init?.method || "GET", u.pathname, init?.headers?.Version]);
      if (u.pathname === "/contacts/search/duplicate") return new Response(JSON.stringify({ contact: ghl.contact && u.searchParams.get("number") === "+15135550101" ? { id: "c1", phone: "+15135550101", firstName: "Pat", tags: ghl.tags } : null }));
      if (u.pathname === "/contacts/c1/tags") { ghl.tags.push(...JSON.parse(init.body).tags); return new Response("{}"); }
      if (u.pathname === "/opportunities/pipelines") return new Response(JSON.stringify({ pipelines: [{ id: "p1", name: "Website bookings", stages: STAGES.map((name) => ({ id: `s-${name}`, name })) }] }));
      if (init?.method === "PUT") { const b = JSON.parse(init.body); ghl.moves.push(b.pipelineStageId.slice(2)); ghl.cards.find((c: any) => u.pathname.endsWith(c.id)).pipelineStageId = b.pipelineStageId; return new Response("{}"); }
      return new Response(JSON.stringify({ opportunities: ghl.cards }));
    }
    if (u.host === "www.googleapis.com" && !u.pathname.startsWith("/calendar")) {
      if (drive.down) return new Response("{}", { status: 500 });
      if (u.pathname.startsWith("/upload")) { drive.files.push(Buffer.from(init.body).toString("latin1").match(/"name":"([^"]+)"/)![1]!); return new Response('{"id":"f"}'); }
      if (init?.method === "POST") { const b = JSON.parse(init.body); drive.folders.push(b); return new Response(JSON.stringify({ id: `d${drive.folders.length}` })); }
      const q = u.searchParams.get("q")!; const i = drive.folders.findIndex((f: any) => q.includes(`value='${f.appProperties.crew}'`));
      return new Response(JSON.stringify({ files: i >= 0 ? [{ id: `d${i + 1}` }] : [] }));
    }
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
  const r = await handle({ httpMethod: "POST", headers: { cookie }, body: JSON.stringify(body), live: false, after: (x: Promise<unknown>) => x });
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

const MIN = 60_000;
describe("taps made with no signal", () => {
  it("keep the time they were made, say they came late, and stay in order", async () => {
    await kris({ action: "clock_in", at: NOON - 45 * MIN });
    await kris({ action: "job_start", ref: J1, at: NOON - 40 * MIN });
    const { shift } = await kris({ action: "break_start", at: NOON - 50 * MIN }); // an earlier time than the job it follows
    expect(shift.in).toBe(NOON - 45 * MIN);
    expect(shift.jobs[0].start).toBe(NOON - 40 * MIN);
    expect(shift.breaks[0].start).toBe(NOON - 40 * MIN);
    expect(shift.late.map((x: any) => x.what)).toEqual(["clock_in", "job_start", "break_start"]);
  });
  it("uses the server's time for a tap sent right away, one from the future, or one from long ago", async () => {
    for (const at of [NOON - 3000, NOON + 3600_000, NOON - 8 * 24 * 3600_000]) {
      blob.delete(`crew|current/${[...blob.keys()].find((k) => k.startsWith("crew|current/"))?.slice(13)}`);
      const { shift } = await kris({ action: "clock_in", at });
      expect(shift.in).toBe(NOON); expect(shift.late).toBeUndefined();
    }
  });
  it("can't start a second shift before the first one ended", async () => {
    await kris({ action: "clock_in" });
    events[CAL.kris] = [];
    later(60); await kris({ action: "clock_out" });
    later(30);
    expect((await kris({ action: "clock_in", at: NOON + 10 * MIN })).shift.in).toBe(NOON + 60 * MIN);
  });
  it("records a photo, a drive and a report once when they're sent twice", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    const id = "ab".repeat(8), data = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(400)]).toString("base64");
    for (let i = 0; i < 2; i++) {
      expect((await kris({ action: "photo_add", ref: J1, kind: "after", data, id })).job.photos).toHaveLength(1);
      await kris({ action: "miles_add", from: "A", to: "B", purpose: "Next job", miles: 4, id });
      await kris({ action: "report", type: "other", words: "Low on towels", id });
    }
    expect((await kris({ action: "week" })).miles).toHaveLength(1);
    expect((await boss({ action: "overview" })).reports).toHaveLength(1);
  });
});

describe("what a phone sends again", () => {
  const id = (c: string) => c.repeat(16);
  it("doesn't start or end a second shift, even after the first one is over", async () => {
    events[CAL.kris] = [];
    const taps = [{ action: "clock_in", id: id("a"), at: NOON - 60 * MIN }, { action: "break_start", id: id("b"), at: NOON - 50 * MIN }, { action: "break_end", id: id("c"), at: NOON - 40 * MIN }, { action: "clock_out", id: id("d"), at: NOON - 30 * MIN }];
    for (const t of taps) expect((await kris(t)).status).toBe(200);
    for (const t of taps) expect((await kris(t)).shift).toBeNull();
    await kris({ action: "clock_in", id: id("e") });
    for (const t of taps) expect((await kris(t)).shift.in).toBe(NOON);
    expect((await kris({ action: "day" })).finished).toHaveLength(1);
  });
  it("counts the real hours the next morning, marked late", async () => {
    events[CAL.kris] = [];
    later(20 * 60);
    await kris({ action: "clock_in", id: id("a"), at: NOON });
    const { finished } = await kris({ action: "clock_out", id: id("b"), at: NOON + 120 * MIN });
    expect(finished).toMatchObject({ in: NOON, out: NOON + 120 * MIN, day: "2027-01-12" });
    expect(finished.late).toHaveLength(2);
  });
  it("is refused when someone else is signed in on that phone", async () => {
    expect(await sam({ action: "clock_in", who: "kris@example.com" })).toMatchObject({ status: 409, error: "wrong_person" });
  });
});

describe("a card code whose screen was closed", () => {
  beforeEach(async () => { await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 }); });
  const code = () => kris({ action: "card_start", ref: J1, amount: "235", tip: "20" });
  it("still counts when the customer pays, the next time the day is read", async () => {
    const { session } = await code();
    Object.assign(sessions[session], { payment_status: "paid", status: "complete" });
    for (let i = 0; i < 2; i++) {
      const j = (await kris({ action: "day" })).jobs.find((x: any) => x.ref === J1);
      expect(j.money).toMatchObject({ paid: 23500, tips: 2000, due: 0 }); expect(j.payments).toHaveLength(1);
    }
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
  });
  it("is closed when a new one goes up, or answers paid if it was", async () => {
    const a = await code(), b = await code();
    expect(sessions[a.session].status).toBe("expired");
    Object.assign(sessions[b.session], { payment_status: "paid", status: "complete" });
    expect(await code()).toMatchObject({ paid: true });
    expect(Object.keys(sessions)).toHaveLength(2);
  });
});

describe("a shift left open overnight", () => {
  it("still shows that day's unfinished job, so it can be closed", async () => {
    await kris({ action: "clock_in" });
    later(20 * 60);
    const d = await kris({ action: "day" });
    expect(d.today).toBe("2027-01-13");
    expect(d.jobs.map((j: any) => j.ref)).toEqual(expect.arrayContaining([J1, J2]));
  });
});

describe("GoHighLevel", () => {
  const on = () => Object.assign(process.env, { GHL_FEED: "on", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "loc" });
  it("is never called while it isn't set up", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect(ghl.calls).toHaveLength(0);
    expect([...blob.keys()].some((k) => k.includes("sync/"))).toBe(false);
  });
  it("moves the card to In Progress, then Completed and Paid, in that order", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect(ghl.moves).toEqual(["In Progress"]);
    await payAll(J1);
    expect(ghl.moves).toEqual(["In Progress"]); // paid isn't done
    await kris({ action: "job_complete", ref: J1 });
    expect(ghl.moves).toEqual(["In Progress", "Completed", "Paid"]);
    expect(ghl.calls.every((c: any) => c[2] === "v3")).toBe(true);
    expect((await boss({ action: "overview" })).links.ghl).toMatchObject({ waiting: 0, error: "" });
  });
  it("stops at Completed when it isn't paid, and goes to Paid when the owner takes the money later", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_complete", ref: J1, unpaidReason: "Paying Friday" });
    expect(ghl.moves.at(-1)).toBe("Completed");
    await boss({ action: "pay", ref: J1, method: "venmo", amount: "235" });
    expect(ghl.moves.at(-1)).toBe("Paid");
  });
  it("leaves the card alone for a job that couldn't be finished", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_cant", ref: J1, reason: "Nobody home" });
    expect(ghl.moves).toEqual(["In Progress"]);
  });
  it("a job that couldn't be finished gets one tag, tried again until it works", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    ghl.down = true;
    await kris({ action: "job_cant", ref: J1, reason: "Nobody home" });
    expect((await boss({ action: "overview" })).links.ghl).toMatchObject({ waiting: 1 });
    ghl.down = false;
    const { run } = await import("../../netlify/functions/crew-sync.mjs");
    await run(process.env, Date.now() + 10 * MIN); await run(process.env, Date.now() + 60 * MIN);
    expect(ghl.tags).toEqual(["ok service texts", "job not done"]);
    expect((await boss({ action: "overview" })).links.ghl).toMatchObject({ waiting: 0 });
  });
  it("the reason picked says what the customer hears: nobody home, our fault, or nothing", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_cant", ref: J1, reason: "Nobody home", kind: "not_home" });
    expect(ghl.tags).toEqual(["ok service texts", "missed, not home"]);
    ghl.tags = ["ok service texts"]; blob.delete(`crew|job/${J1}`);
    await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_cant", ref: J1, reason: "Nobody home", kind: "not_home", at: Date.now() - 13 * 60 * MIN });
    expect(ghl.tags, "13 hours late: the owner decides").toEqual(["ok service texts", "job not done"]);
  });
  it("we didn't make it: nothing goes until the owner reads the text and sends it, once", async () => {
    on();
    const mine = async () => (await boss({ action: "overview" })).links.ghl.sorry;
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_cant", ref: J1, reason: "We didn't make it", kind: "our_fault" });
    const { run } = await import("../../netlify/functions/crew-sync.mjs");
    await run(process.env, Date.now() + 10 * MIN);
    expect(ghl.tags, "the detailer's tap tags nobody").toEqual(["ok service texts"]);
    const [x] = await mine();
    expect(x).toMatchObject({ name: "Pat Example", by: "Kris" });
    for (const action of ["owner_text", "sorry_close"]) expect((await kris({ action, what: "sorry", id: x.id, send: true })).status).toBe(403);
    const seen = await boss({ action: "owner_text", what: "sorry", id: x.id });
    expect(seen).toMatchObject({ by: "text" }); expect(seen.text).toContain("Hi Pat,"); expect(seen.text).toContain("something off the price");
    expect(ghl.tags, "reading it sends nothing").toEqual(["ok service texts"]);
    expect(await boss({ action: "owner_text", what: "sorry", id: x.id, send: true })).toMatchObject({ sent: true });
    expect(ghl.tags).toEqual(["ok service texts", "missed, our fault"]);
    ghl.tags = ["ok service texts"]; // the workflow takes its tag off
    expect((await boss({ action: "owner_text", what: "sorry", id: x.id, send: true })).error).toBe("already_sent");
    expect(ghl.tags).toEqual(["ok service texts"]); expect(await mine()).toEqual([]);
  });
  it("we didn't make it, closed by the owner: the same question, and Don't send it ends it", async () => {
    on();
    await boss({ action: "job_close", ref: J1, reason: "We didn't make it", kind: "our_fault" });
    const [x] = (await boss({ action: "overview" })).links.ghl.sorry;
    expect(await boss({ action: "sorry_close", id: x.id })).toMatchObject({ ok: true });
    expect((await boss({ action: "overview" })).links.ghl.sorry).toEqual([]);
    expect((await boss({ action: "owner_text", what: "sorry", id: x.id, send: true })).error).toBe("already_sent");
    expect(ghl.tags).toEqual(["ok service texts"]);
  });
  it("customer cancelled moves the card to Cancelled and tags nobody, from the detailer or the owner", async () => {
    on();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_cant", ref: J1, reason: "Customer cancelled", kind: "cancelled" });
    expect(ghl.moves).toEqual(["In Progress", "Cancelled"]); expect(ghl.tags).toEqual(["ok service texts"]);
    ghl.cards = [{ id: "o1", name: "Pat Example", pipelineStageId: "s-Confirmed" }]; ghl.moves = []; blob.delete(`crew|job/${J1}`);
    await boss({ action: "job_close", ref: J1, reason: "Customer cancelled", kind: "cancelled" });
    expect(ghl.moves).toEqual(["Cancelled"]);
    await boss({ action: "job_close", ref: J1, reason: "Nobody home", kind: "not_home" });
    expect(ghl.tags, "already closed: a second tap says nothing").toEqual(["ok service texts"]);
  });
  it("a customer off the test list is never touched, and the app doesn't promise a text", async () => {
    on(); Object.assign(process.env, { GHL_FEED: "test", GHL_TEST_ALLOW: "5135550102" });
    const d = await kris({ action: "day" });
    expect(d.jobs.map((j: any) => j.texts)).toEqual([false, true]);
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("not on the test list");
    await kris({ action: "job_cant", ref: J1, reason: "Nobody home", kind: "not_home" });
    await boss({ action: "job_close", ref: J1, reason: "We didn't make it", kind: "our_fault" });
    expect(ghl.calls).toHaveLength(0); expect([...blob.keys()].some((k) => k.includes("sorry/"))).toBe(false);
  });
  it("owner texts are the owner's only", async () => {
    on();
    for (const action of ["owner_text", "quote_close"]) expect((await kris({ action, what: "winback", phone: "5135550101" })).status).toBe(403);
    expect((await boss({ action: "owner_text", what: "winback", phone: "555" })).error).toBe("bad_phone");
    expect((await boss({ action: "owner_text", what: "winback", phone: "5135550101", send: true })).error).toBe("no_offers");
    ghl.tags.push("ok marketing"); ghl.cards = [];
    expect((await boss({ action: "owner_text", what: "winback", phone: "5135550101" })).text).toContain("been a while");
    expect(ghl.tags).not.toContain("win back");
  });
  it("on my way: one text, only with a yes, never kept for later", async () => {
    expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("off");
    on();
    expect((await kris({ action: "day" })).texts).toBe(true);
    expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("sent");
    expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("sent");
    expect(ghl.tags).toEqual(["ok service texts", "on the way"]);
    for (const tags of [[], ["ok service texts", "stopped"], ["ok service texts", "no messages"]]) { ghl.tags = tags; expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("no texts"); }
    expect((await kris({ action: "on_way", ref: J2 })).onWay).toBe("no contact");
    ghl.down = true;
    expect((await kris({ action: "on_way", ref: J1 })).onWay).toBe("failed");
    expect([...blob.keys()].some((k) => k.includes("sync/"))).toBe(false);
    expect((await sam({ action: "on_way", ref: J1 })).status).toBe(403);
  });
  it("never moves a card back, and never picks between two", async () => {
    on();
    ghl.cards = [{ id: "o1", pipelineStageId: "s-Completed" }];
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect(ghl.moves).toEqual([]);
    const { pickCard } = await import("../../netlify/functions/_sync.mjs");
    const name = (id: string) => id.slice(2);
    expect(pickCard([{ id: "a", pipelineStageId: "s-Booked" }, { id: "b", pipelineStageId: "s-Confirmed" }], name, { id: "job1" })).toBeNull();
    expect(pickCard([{ id: "a", pipelineStageId: "s-Paid" }, { id: "b", pipelineStageId: "s-Confirmed" }], name, { id: "job1" }).id).toBe("b");
    expect(pickCard([{ id: "a", pipelineStageId: "s-Booked", customFields: [{ fieldValue: "job1" }] }, { id: "b", pipelineStageId: "s-Booked" }], name, { id: "job1" }).id).toBe("a");
  });
  it("doesn't hold anyone up when it's down, and catches up later", async () => {
    on(); ghl.down = true;
    await kris({ action: "clock_in" });
    expect((await kris({ action: "job_start", ref: J1 })).status).toBe(200);
    expect((await boss({ action: "overview" })).links.ghl).toMatchObject({ on: true, waiting: 1 });
    ghl.down = false;
    const { run } = await import("../../netlify/functions/crew-sync.mjs");
    expect(await run(process.env, Date.now())).toBe(1); expect(ghl.moves).toEqual([]); // too soon after the last try
    await run(process.env, Date.now() + 10 * MIN);
    expect(ghl.moves).toEqual(["In Progress"]);
    await run(process.env, Date.now() + 10 * MIN);
    await run(process.env, Date.now() + 48 * 60 * MIN);
    expect([...blob.keys()].some((k) => k.includes("sync/"))).toBe(false); // the empty note goes a day later
  });
});

describe("photo copies in Google Drive", () => {
  const data = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(400)]).toString("base64");
  const on = () => Object.assign(process.env, { DRIVE_CLIENT_ID: "a", DRIVE_CLIENT_SECRET: "b", DRIVE_REFRESH_TOKEN: "c" });
  it("go in one folder per job, named by date and vehicle, never the customer", async () => {
    on();
    for (const kind of ["before", "after", "damage"]) await kris({ action: "photo_add", ref: J1, kind, data });
    expect(drive.folders.map((f: any) => f.name)).toEqual(["513 job photos", "2027-01-12 Honda CR-V"]);
    expect(drive.files.map((f: string) => f.split("-")[0])).toEqual(["before", "after"]); // damage stays in the app
    expect(JSON.stringify([drive.folders, drive.files])).not.toMatch(/Pat|555/);
  });
  it("keep the photo in the app when Drive is down", async () => {
    on(); drive.down = true;
    expect((await kris({ action: "photo_add", ref: J1, kind: "before", data })).job.photos).toHaveLength(1);
    expect((await boss({ action: "overview" })).links.photos).toMatchObject({ waiting: 1 });
  });
});

describe("a gift card on the job", () => {
  beforeEach(async () => {
    process.env.GIFT_CODE_SECRET = "g".repeat(40);
    const { codeHash } = await import("../../netlify/functions/_giftcards.mjs");
    const G = await import("../../netlify/functions/_giftcards.mjs");
    const code = G.codeFor("cs_gift", G.giftSecret()!);
    giftPi = { id: "pi_gift1234", code, metadata: { kind: "giftcard", gift_code_hash: codeHash(code, G.giftSecret()!), gift_status: "active", gift_value_cents: "10000", gift_balance_cents: "10000", gift_last4: code.slice(-4), gift_expires: "" } };
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
  });
  it("shows what's left, takes it off once, and leaves the rest due", async () => {
    expect((await kris({ action: "gift_check", ref: J1, code: giftPi.code })).card.balanceCents).toBe(10000);
    const use = { action: "gift_use", ref: J1, code: giftPi.code, amount: "100", id: "cd".repeat(8) };
    expect((await kris(use)).job.money).toMatchObject({ paid: 10000, due: 13500 });
    expect((await kris(use)).job.payments).toHaveLength(1); // the same tap sent again
    expect(giftPi.metadata).toMatchObject({ gift_balance_cents: "0", gift_status: "used" });
    expect((await kris({ ...use, id: "ef".repeat(8) })).error).toBe("card_not_active");
  });
  it("is never charged under an id another payment already has", async () => {
    const id = "cd".repeat(8);
    await kris({ action: "pay", ref: J1, method: "cash", amount: "135", id });
    expect((await kris({ action: "gift_use", ref: J1, code: giftPi.code, amount: "100", id })).status).toBe(409);
    expect(giftPi.metadata.gift_balance_cents).toBe("10000");
  });
  it("won't take more than the card has or the job costs, or a Stripe id, or someone else's job", async () => {
    expect((await kris({ action: "gift_use", ref: J1, code: giftPi.code, amount: "150" })).error).toBe("card_too_low");
    expect((await kris({ action: "gift_use", ref: J1, code: giftPi.code, amount: "300" })).error).toBe("bad_amount");
    expect((await kris({ action: "gift_check", ref: J1, code: "pi_gift1234" })).error).toBe("bad_code");
    expect((await sam({ action: "gift_check", ref: J1, code: giftPi.code })).status).not.toBe(200);
  });
});

describe("the owner marks a job complete", () => {
  it("without a clock, and it counts as done", async () => {
    await boss({ action: "pay", ref: J1, method: "cash", amount: "235" });
    expect((await boss({ action: "job_close", ref: J1, done: true })).job).toMatchObject({ status: "closed", outcome: "owner-done" });
    expect((await kris({ action: "job_close", ref: J1, done: true })).error).toBe("owner_only");
  });
});

describe("a booking over two days", () => {
  const D2 = "kris:evtday2x";
  const open2 = async () => {
    const one: any = events[CAL.kris]!.find((e: any) => `kris:${e.id}` === J1);
    one.extendedProperties = { private: { bookingKey: "bk1" } };
    one.description += "\n\nDAYS\n  Day 1 of 2. This job runs over 2 days in a row; each day is its own event, and only this one carries the total.";
    const next = (x: any) => ({ dateTime: new Date(Date.parse(x.dateTime) + 24 * 3600_000).toISOString() });
    events[CAL.kris] = [one, { id: "evtday2x", status: "confirmed", summary: "Day 2 of 2, Full Interior, Pat Example", description: "Day 2 of 2 of Pat Example's booking. The total, the contact details and the notes are on day 1.", location: one.location, start: next(one.start), end: next(one.end), extendedProperties: { private: { bookingKey: "bk1:day2" } } }];
  };
  it("is one bill: day 1 ends unpaid, day 2 knows the customer and the price, and the card moves once", async () => {
    Object.assign(process.env, { GHL_FEED: "on", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "loc" });
    await open2();
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
    expect(ghl.moves).toEqual(["In Progress"]); // not done until day 2 is
    await kris({ action: "clock_out" });
    later(24 * 60);
    const j = (await kris({ action: "day" })).jobs.find((x: any) => x.ref === D2);
    expect(j).toMatchObject({ status: "open", phone: "5135550101", part: [2, 2], root: J1, money: { due: 23500 } });
    await kris({ action: "clock_in" });
    expect((await kris({ action: "job_start", ref: D2 })).status).toBe(200);
    expect((await kris({ action: "job_complete", ref: D2 })).error).toBe("not_paid");
    await kris({ action: "pay", ref: D2, method: "cash", amount: "235" });
    expect((await kris({ action: "job_complete", ref: D2 })).status).toBe(200);
    expect(ghl.moves).toEqual(["In Progress", "Completed", "Paid"]);
    expect((await boss({ action: "week" })).payments).toHaveLength(1);
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
});

describe("money that arrives late", () => {
  it("counts when the owner ended the shift first", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    later(120);
    const { shift } = await kris({ action: "day" });
    expect((await boss({ action: "shift_fix", person: shift.person, id: shift.id, in: NOON, out: NOON + 120 * MIN, reason: "Forgot" })).status).toBe(200);
    later(30);
    const pay = { action: "pay", ref: J1, method: "cash", amount: "235", tip: "10", id: "ab".repeat(8) };
    expect((await kris(pay)).error).toBe("start_job_first"); // made now, with no job open
    expect((await kris({ ...pay, at: NOON + 90 * MIN })).job.money).toMatchObject({ paid: 23500, tips: 1000 });
  });
  it("shows a tip to whoever did the job, in the week it was paid", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    await kris({ action: "job_complete", ref: J1, unpaidReason: "Later" });
    later(7 * 24 * 60);
    await boss({ action: "pay", ref: J1, method: "venmo", amount: "235", tip: "40" });
    expect((await kris({ action: "week" })).tips).toMatchObject([{ tipCents: 4000 }]);
    expect((await sam({ action: "week" })).tips).toHaveLength(0);
  });
  it("tells the owner about a clock-in sent well after it was made", async () => {
    await kris({ action: "clock_in", at: NOON - 180 * MIN });
    expect((await boss({ action: "overview" })).reports).toMatchObject([{ type: "time" }]);
  });
  it("hears about a card payment on its own when nobody opens the app", async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    const { session } = await kris({ action: "card_start", ref: J1, amount: "235", tip: "0" });
    Object.assign(sessions[session], { payment_status: "paid", status: "complete" });
    for (const k of [...blob.keys()]) if (/^crew(-preview)?\|/.test(k)) blob.set(k.replace(/^crew(-preview)?\|/, "crew|"), blob.get(k)!);
    const { run } = await import("../../netlify/functions/crew-sync.mjs");
    await run(process.env, Date.now());
    expect([...blob.entries()].find(([k]) => k.includes(`job/${J1}`))![1].v).toMatch(/"amountCents":23500/);
    expect([...blob.keys()].some((k) => k.includes("cards/"))).toBe(false);
  });
});

describe("one gift card, two phones", () => {
  it("is never spent twice", async () => {
    process.env.GIFT_CODE_SECRET = "g".repeat(40);
    const G = await import("../../netlify/functions/_giftcards.mjs");
    const code = G.codeFor("cs_gift", G.giftSecret()!);
    giftPi = { id: "pi_gift1234", metadata: { kind: "giftcard", gift_code_hash: G.codeHash(code, G.giftSecret()!), gift_status: "active", gift_value_cents: "10000", gift_balance_cents: "10000", gift_last4: code.slice(-4), gift_expires: "" } };
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    const use = (id: string) => kris({ action: "gift_use", ref: J1, code, amount: "100", id: id.repeat(16) });
    const both = await Promise.all([use("a"), use("b")]);
    expect(both.map((r: any) => r.status).sort()).toEqual([200, 409]);
    expect((await boss({ action: "week" })).payments.length).toBeLessThanOrEqual(1);
    giftPi.metadata.gift_last_req = "something else since"; // another change to the card, then the first try sent again
    const again = await Promise.all([use("a"), use("b")]);
    expect(again.filter((r: any) => r.status === 200)).toHaveLength(1);
    expect(giftPi.metadata.gift_balance_cents).toBe("0");
  });
});

describe("what the second review found (December 22)", () => {
  const D2 = "kris:evtday2x", D3 = "kris:evtday3x", DAY = 24 * 60;
  const run = async () => (await import("../../netlify/functions/crew-sync.mjs")).run(process.env, Date.now());
  const over = (n: number, gap = 1) => {
    const one: any = ev("job1", "2027-01-12T15:00:00Z");
    one.extendedProperties = { private: { bookingKey: "bk1" } };
    one.description += `\n\nDAYS\n  Day 1 of ${n}. This job runs over ${n} days in a row; each day is its own event, and only this one carries the total.`;
    const at = (x: any, i: number) => ({ dateTime: new Date(Date.parse(x.dateTime) + i * gap * DAY * MIN).toISOString() });
    events[CAL.kris] = [one, ...Array.from({ length: n - 1 }, (_, k) => ({ id: `evtday${k + 2}x`, status: "confirmed", summary: `Day ${k + 2} of ${n}, Full Interior, Pat Example`, description: `Day ${k + 2} of ${n}`, location: one.location, start: at(one.start, k + 1), end: at(one.end, k + 1), extendedProperties: { private: { bookingKey: `bk1:day${k + 2}` } } }))];
  };
  const dayOne = async () => { await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 }); await kris({ action: "job_complete", ref: J1 }); expect((await kris({ action: "clock_out" })).status).toBe(200); };
  const gift = async (id: string, balance: number) => {
    process.env.GIFT_CODE_SECRET = "g".repeat(40);
    const G = await import("../../netlify/functions/_giftcards.mjs");
    const code = G.codeFor(id, G.giftSecret()!);
    giftPis[id] = { id, metadata: { kind: "giftcard", gift_code_hash: G.codeHash(code, G.giftSecret()!), gift_status: "active", gift_value_cents: String(balance), gift_balance_cents: String(balance), gift_last4: code.slice(-4), gift_expires: "" } };
    return { code, left: () => giftPis[id].metadata.gift_balance_cents };
  };
  const working = async () => { await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 }); };
  const use = (code: string, amount: string, id = "a".repeat(16)) => kris({ action: "gift_use", ref: J1, code, amount, id });
  const paid = (session: string) => Object.assign(sessions[session], { payment_status: "paid", status: "complete" });

  it("finishes a later day whose first day was deleted", async () => {
    over(2); await dayOne();
    later(DAY); await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: D2 });
    events[CAL.kris]!.shift();
    expect((await kris({ action: "day" })).jobs.find((j: any) => j.ref === D2)).toMatchObject({ name: "Pat Example", money: { due: 23500 } });
    expect((await boss({ action: "overview" })).status).toBe(200);
    expect((await kris({ action: "pay", ref: D2, method: "cash", amount: "235" })).status).toBe(200);
    expect((await kris({ action: "job_complete", ref: D2 })).status).toBe(200);
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
  it("knows the price when the later day was moved more than a week on", async () => {
    over(2, 9); await dayOne();
    later(9 * DAY); await kris({ action: "clock_in" });
    expect((await kris({ action: "day" })).jobs[0]).toMatchObject({ ref: D2, root: J1, money: { due: 23500 } });
    await kris({ action: "job_start", ref: D2 }); await kris({ action: "pay", ref: D2, method: "cash", amount: "235" });
    expect((await kris({ action: "job_complete", ref: D2 })).status).toBe(200);
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
  it("lets them clock out when the earlier days can't be read", async () => {
    over(2); await dayOne();
    later(DAY); await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: D2 }); await kris({ action: "pay", ref: D2, method: "cash", amount: "235" }); await kris({ action: "job_complete", ref: D2 });
    const real = fetch;
    vi.stubGlobal("fetch", async (u: any, i?: any) => (Date.parse(new URL(String(u)).searchParams.get("timeMin") || "2099-01-01") < dayStart(dayOf(Date.now())) ? new Response("{}", { status: 500 }) : real(u, i)));
    expect((await kris({ action: "clock_out" })).status).toBe(200);
  });
  it("moves a three-day job to Completed and Paid only after day 3", async () => {
    Object.assign(process.env, { GHL_FEED: "on", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "loc" });
    over(3); await dayOne();
    later(DAY); await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: D2 });
    paid((await kris({ action: "card_start", ref: D2, amount: "235" })).session);
    await kris({ action: "job_complete", ref: D2 }); await run(); await boss({ action: "overview" }); await kris({ action: "clock_out" });
    expect(ghl.moves).not.toContain("Completed"); expect(ghl.moves).not.toContain("Paid");
    later(DAY); await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: D3 });
    expect((await kris({ action: "job_complete", ref: D3 })).status).toBe(200);
    expect(ghl.moves.at(-1)).toBe("Paid");
  });
  it("closes a card code still up when a gift card covers the job", async () => {
    const g = await gift("pi_giftA", 50000); await working();
    const { session } = await kris({ action: "card_start", ref: J1, amount: "235" });
    expect((await use(g.code, "235")).job.money.due).toBe(0);
    expect(sessions[session].status).toBe("expired");
  });
  it("keeps the first gift card's money when a second card is tried after a lost answer", async () => {
    const a = await gift("pi_giftA", 5000), b = await gift("pi_giftB", 50000); await working();
    loseAnswer = true;
    expect((await use(a.code, "50")).status).toBe(502);
    expect((await use(b.code, "235")).error).toBe("bad_amount"); // only $185 is due by now
    expect((await use(b.code, "185")).job.money).toMatchObject({ paid: 23500, due: 0 });
    expect((await use(a.code, "50")).status).toBe(200); // sent again: nothing more is taken
    expect([a.left(), b.left()]).toEqual(["0", "31500"]);
    expect((await kris({ action: "day" })).jobs[0].payments).toHaveLength(2);
  });
  it("counts a gift card whose answer was lost before making a card code", async () => {
    const g = await gift("pi_giftA", 50000); await working();
    loseAnswer = true; await use(g.code, "235");
    const r = await kris({ action: "card_start", ref: J1, amount: "235" });
    expect(r).toMatchObject({ paid: true, job: { money: { paid: 23500, due: 0 } } });
    expect(Object.keys(sessions)).toHaveLength(0);
  });
  it("makes no card code while a gift card try is still unknown", async () => {
    const g = await gift("pi_giftA", 50000); await working();
    const pi = giftPis.pi_giftA, before = structuredClone(pi.metadata);
    loseAnswer = true; await use(g.code, "235");
    pi.metadata = before; // Stripe hasn't got to it yet
    expect((await kris({ action: "card_start", ref: J1, amount: "235" })).error).toBe("busy");
    later(2); // it never went through
    expect((await kris({ action: "card_start", ref: J1, amount: "235" })).url).toBeTruthy();
  });
  it("never takes twice on the owner's gift card page when another change came in between", async () => {
    const g = await gift("pi_giftA", 20000); await working();
    process.env.GIFT_ADMIN_KEY = "k".repeat(20);
    const ga: any = (await import("../../netlify/functions/gift-admin.mjs")).handle;
    const redeem = () => ga({ httpMethod: "POST", headers: {}, body: JSON.stringify({ key: "k".repeat(20), action: "redeem", code: g.code, amountCents: 5000, requestId: "req-12345678" }) });
    expect((await redeem()).statusCode).toBe(200);
    await use(g.code, "30");
    expect(JSON.parse((await redeem()).body)).toMatchObject({ repeated: true });
    expect(g.left()).toBe("12000");
  });
  it("takes an undo made offline as well as the payment", async () => {
    const { shift } = await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    later(60); const at = Date.now(); later(60);
    await boss({ action: "shift_fix", person: shift.person, id: shift.id, in: shift.in, out: Date.now(), reason: "x" });
    expect((await kris({ action: "pay", ref: J1, method: "cash", amount: "235", id: "b".repeat(16), at })).status).toBe(200);
    expect((await kris({ action: "pay_void", ref: J1, id: "b".repeat(16), at: at + 5000 })).job.money.due).toBe(23500);
  });
  it("doesn't call a clock-in late when only its answer was lost", async () => {
    const t = { action: "clock_in", id: "c".repeat(16), at: Date.now() };
    await kris(t); later(20); expect((await kris(t)).shift.in).toBe(t.at);
    expect((await boss({ action: "overview" })).reports).toHaveLength(0);
  });
});

// The after-job photos and care guide (_aftercare.mjs): queued by marking the job done, and only when switched on.
describe("after-job email queue", () => {
  const done = async () => {
    await kris({ action: "clock_in" }); await kris({ action: "job_start", ref: J1 });
    expect([...blob.keys()].filter((k) => k.includes("|aftercare/"))).toEqual([]);
    await payAll(J1); expect((await kris({ action: "job_complete", ref: J1 })).status).toBe(200);
    return [...blob.keys()].filter((k) => k.includes("|aftercare/"));
  };
  afterEach(() => { delete process.env.AFTERCARE; delete process.env.AFTERCARE_SECRET; });
  it("off by default", async () => { expect(await done()).toEqual([]); });
  it("on: one entry once the job is marked done, not before", async () => {
    Object.assign(process.env, { AFTERCARE: "on", AFTERCARE_SECRET: "a".repeat(40) });
    expect(await done()).toHaveLength(1);
  });
});
