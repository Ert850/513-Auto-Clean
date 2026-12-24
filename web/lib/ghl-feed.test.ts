/**
 * The GoHighLevel feed (netlify/functions/_ghl.mjs) through the real booking
 * function, against a stand-in GHL and a stand-in Google. Nothing here
 * reaches a real account.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGoogle } from "./fake-gcal.js";
import { localDayStart, localTimeOnDay } from "./time/zone.js";
// @ts-expect-error: plain ESM Netlify function, no types
import { handler } from "../../netlify/functions/send-confirmation.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { GHL_TIMEOUT_MS, jobWords, MARKETING_TAG, SERVICE_TAG } from "../../netlify/functions/_ghl.mjs";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";

const TZ = "America/New_York";
const DAY = 86_400_000;
const JOBS = "owner-jobs@group.calendar.google.com";
const SLOT = localTimeOnDay(localDayStart(Date.now() + 10 * DAY, TZ), 0, 13 * 60, TZ);
const TOKEN = "pit-secret-token";

const CLEARED = ["ALL_JOBS_CALENDAR_ID", "GOOGLE_SERVICE_ACCOUNT_JSON", "GOOGLE_CALENDAR_ID", "GOOGLE_OWNER_AVAILABILITY_ID", "GOOGLE_BUSY_ONLY_CALENDAR_IDS",
  "GOOGLE_CALENDAR_SERVER_KEY", "GOOGLE_CALENDAR_API_KEY", "GOOGLE_API_KEY", "GOOGLE_MAPS_SERVER_KEY", "TURNSTILE_SECRET_KEY", "PERSONAL_CALENDAR_ICS", "DETAILERS", "FOLLOWUP_SECRET"];

/** GHL as its docs describe it: tags on an upsert replace, unknown versions and tokens are refused, one open job per contact unless duplicates are allowed. */
function fakeGhl({ duplicates = true, stage = "Booked", hang = false, status = 0 } = {}) {
  const contacts = new Map<string, any>();
  const jobs: any[] = [];
  const calls: { method: string; path: string; body: any }[] = [];
  const res = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });
  const handle = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: u.pathname, body });
    if (hang) await new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason)));
    if (status) return res(status, { message: "ada@example.com is not valid" });
    const h = init.headers as Record<string, string>;
    if (h.Authorization !== `Bearer ${TOKEN}` || h.Version !== "v3") return res(401, {});
    if (method === "POST" && u.pathname === "/contacts/upsert") {
      const old = [...contacts.values()].find((c) => c.phone === body.phone || (body.email && c.email === body.email));
      const c = { id: `c${contacts.size + 1}`, tags: [], ...old, ...body };
      contacts.set(c.id, c);
      return res(201, { new: !old, contact: c });
    }
    const t = /^\/contacts\/([^/]+)\/tags$/.exec(u.pathname);
    if (t) {
      const c = contacts.get(t[1]!);
      c.tags = method === "DELETE" ? c.tags.filter((x: string) => !body.tags.includes(x)) : [...new Set([...c.tags, ...body.tags])];
      return res(method === "DELETE" ? 200 : 201, { tags: c.tags });
    }
    if (method === "GET" && u.pathname === "/opportunities/pipelines" && u.searchParams.get("locationId") === "loc1") {
      return res(200, { pipelines: [{ id: "px", name: "Leads", stages: [{ id: "sx", name: "Booked" }] }, { id: "p1", name: "Website bookings", stages: [{ id: "s1", name: stage }, { id: "s4", name: "Completed" }] }] });
    }
    if (method === "POST" && u.pathname === "/opportunities/") {
      if (!duplicates && jobs.some((j) => j.contactId === body.contactId)) return res(400, { code: "OPPORTUNITY_NO_DUPLICATE" });
      jobs.push(body);
      return res(201, { opportunity: { id: `o${jobs.length}` } });
    }
    return res(404, {});
  };
  return { contacts, jobs, calls, handle };
}

const saved = { ...process.env };
let g: ReturnType<typeof fakeGoogle>;
let logs: string[];

function start(ghl: ReturnType<typeof fakeGhl>, env: Record<string, string> = {}) {
  Object.assign(process.env, { GHL_FEED: "on", GHL_PRIVATE_TOKEN: TOKEN, GHL_LOCATION_ID: "loc1", ...env });
  g = fakeGoogle();
  g.cal(JOBS, "513 Auto Clean");
  g.install();
  const google = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (String(url).startsWith("https://services.leadconnectorhq.com") ? ghl.handle(String(url), init) : google(url, init)));
}

beforeEach(() => {
  for (const k of CLEARED) delete process.env[k];
  Object.assign(process.env, { GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "s", GOOGLE_OAUTH_REFRESH_TOKEN: "r", GOOGLE_BOOKED_CALENDAR_ID: JOBS, RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com" });
  logs = [];
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a) => { logs.push(a.map(String).join(" ")); });
});
afterEach(() => {
  g?.restore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

let n = 0;
async function book(over: Record<string, unknown> = {}, slot: number | null = SLOT) {
  resetRateLimits();
  const r = await handler({
    httpMethod: "POST", headers: {},
    body: JSON.stringify({
      cart: { vehicles: [{ sizeId: "small", packageIds: ["basic-interior"] }], address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" }, slot },
      contact: { name: "Ada Test Person", phone: "5135551212", email: "ada@example.com" },
      consent: { sms: true, marketing: false },
      mode: "card_only", idempotencyKey: `bk_test_${++n}`, ...over,
    }),
  });
  return { status: r.statusCode, body: JSON.parse(r.body) };
}
const ghlMails = () => g.emails.filter((e) => e.subject.startsWith("CHECK GOHIGHLEVEL"));

describe("the GoHighLevel feed", () => {
  it("is off unless GHL_FEED is exactly on and both keys are there: not one call", async () => {
    for (const env of [{ GHL_FEED: "" }, { GHL_FEED: "true" }, { GHL_PRIVATE_TOKEN: "" }, { GHL_LOCATION_ID: "" }]) {
      const ghl = fakeGhl();
      start(ghl, env as unknown as Record<string, string>);
      expect((await book()).body.calendar.ok).toBe(true);
      expect(ghl.calls).toEqual([]);
      expect(ghlMails()).toEqual([]);
      g.restore();
    }
  });

  it("one booking: one contact, the two answers as tags, one job at Booked", async () => {
    const ghl = fakeGhl();
    start(ghl);
    const r = await book();
    expect(r.body).toMatchObject({ sent: true, owner: true, customer: true });
    const [c] = [...ghl.contacts.values()];
    expect(c).toMatchObject({ firstName: "Ada", lastName: "Test Person", phone: "+15135551212", email: "ada@example.com", postalCode: "45220", tags: [SERVICE_TAG] });
    expect(ghl.jobs).toHaveLength(1);
    expect(ghl.jobs[0]).toMatchObject({ pipelineId: "p1", pipelineStageId: "s1", contactId: c.id, status: "open", name: "Basic Interior, Ada Test Person" });
    const total = /TOTAL: \$([\d.]+)/.exec(g.live(JOBS)[0]!.description!)![1];
    expect(ghl.jobs[0].monetaryValue).toBe(Number(total));
    expect(ghl.jobs[0].forecastExpectedCloseDate).toBe(new Date(SLOT).toLocaleDateString("en-CA", { timeZone: TZ }));
  });

  const fields = (job: any) => Object.fromEntries(job.customFields.map((f: any) => [f.key, f.fieldValue]));

  it("the card carries what the messages in GHL say, and the id the team app looks for", async () => {
    const ghl = fakeGhl();
    // Calendars it can read, with that day open: the time was checked, so the email said confirmed.
    const HOURS = "open-hours@group.calendar.google.com";
    start(ghl, { GOOGLE_CALENDAR_SERVER_KEY: "fake-key", GOOGLE_CALENDAR_ID: JOBS, GOOGLE_OWNER_AVAILABILITY_ID: HOURS });
    g.cal(HOURS, "Open").events.set("open1", {
      id: "open1", status: "confirmed", summary: "OPEN",
      start: { dateTime: new Date(SLOT - 5 * 3_600_000).toISOString() }, end: { dateTime: new Date(SLOT + 8 * 3_600_000).toISOString() },
    });
    await book();
    const f = fields(ghl.jobs[0]);
    expect([...ghl.contacts.values()][0].customFields.map((x: any) => x.key)).toEqual(["consent_source", "consent_date"]);
    expect(f).toMatchObject({ job_start_time: new Date(SLOT).toISOString(), package: "Basic Interior", vehicle_count: "1", booking_state: "confirmed", calendar_event_id: g.live(JOBS)[0]!.id });
    expect(f.job_day_text).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);
    expect(f.arrival_text).toMatch(/^(at 1:00 PM|between 1:00 PM and \d{1,2}:\d\d PM)$/);
  });

  it("no email reached the customer, or short notice: a person confirms it", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book({ contact: { name: "Ada Test Person", phone: "5135551212" } });
    delete process.env.RESEND_API_KEY;
    await book({}, SLOT + 2 * DAY);
    process.env.RESEND_API_KEY = "re_fake";
    const soon = localTimeOnDay(localDayStart(Date.now() + DAY, TZ), 0, 13 * 60, TZ);
    vi.setSystemTime(soon - 20 * 3_600_000);
    await book({}, soon);
    vi.useRealTimers();
    expect(ghl.jobs.map((j) => fields(j).booking_state)).toEqual(["needs confirming", "needs confirming", "needs confirming"]);
  });

  it("a time nobody could check is not called confirmed, the same as the email", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book();
    expect(fields(ghl.jobs[0]).booking_state).toBe("needs confirming");
  });

  it("the arrival wording matches the detailer's window", () => {
    const t = Date.parse("2027-01-09T14:00:00Z");
    expect(jobWords(t)).toEqual({ day: "Sat, Jan 9", arrival: "at 9:00 AM" });
    expect(jobWords(t, 60).arrival).toBe("between 9:00 AM and 10:00 AM");
  });

  it("never sends tags on the upsert (they would replace), a do-not-disturb setting, or a message", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book();
    const sent = JSON.stringify(ghl.calls);
    expect(ghl.calls.find((c) => c.path === "/contacts/upsert")!.body).not.toHaveProperty("tags");
    expect(sent).not.toMatch(/dnd|conversations|messages/i);
  });

  it("the latest answers win both ways, and other tags stay", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book({ consent: { sms: true, marketing: true } });
    const c = [...ghl.contacts.values()][0];
    c.tags.push("vip");
    expect(c.tags.sort()).toEqual([MARKETING_TAG, SERVICE_TAG, "vip"].sort());
    await book({ consent: {} }, SLOT + 2 * DAY);
    expect([...ghl.contacts.values()][0].tags).toEqual(["vip"]);
    await book({ consent: { sms: "yes", marketing: 1 } }, SLOT + 4 * DAY);
    expect([...ghl.contacts.values()][0].tags, "only a real yes counts").toEqual(["vip"]);
    expect(ghl.contacts.size).toBe(1);
    expect(ghl.jobs).toHaveLength(3);
  });

  it("a repeated submit adds nothing", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book({ idempotencyKey: "bk_same_key" });
    const before = ghl.calls.length;
    expect((await book({ idempotencyKey: "bk_same_key" })).body.duplicate).toBe(true);
    expect(ghl.calls.length).toBe(before);
  });

  it("nothing on the calendar, nothing in GHL: a request without a time, or a failed write", async () => {
    const ghl = fakeGhl();
    start(ghl);
    await book({ kind: "inquiry" }, null);
    g.cal(JOBS).failWrite = true;
    await book();
    expect(ghl.calls).toEqual([]);
  });

  it.each([
    ["GHL refuses", { status: 422 }, "contacts 422"],
    ["the stage was renamed", { stage: "New" }, "pipeline or stage not found"],
    ["GHL never answers", { hang: true }, "timed out"],
  ])("%s: the booking is untouched and Elijah gets one email", async (_name, opts, reason) => {
    const ghl = fakeGhl(opts);
    start(ghl);
    const t0 = Date.now();
    const r = await book();
    expect(Date.now() - t0).toBeLessThan(GHL_TIMEOUT_MS + 1500);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sent: true, owner: true, customer: true, calendar: { ok: true } });
    expect(g.live(JOBS)).toHaveLength(1);
    expect(ghlMails()).toHaveLength(1);
    expect(ghlMails()[0]!.html).toContain(reason);
    const line = logs.filter((l) => l.startsWith("[ghl]")).join("\n");
    expect(line).toContain('"failed"');
    expect(line).not.toMatch(/ada|5551212|pit-secret/i);
  }, 10_000);

  it("a repeat customer with duplicates switched off in GHL: Elijah is told, the old job is not rewritten", async () => {
    const ghl = fakeGhl({ duplicates: false });
    start(ghl);
    await book();
    await book({}, SLOT + 2 * DAY);
    expect(ghl.jobs).toHaveLength(1);
    expect(ghlMails()[0]!.html).toContain("OPPORTUNITY_NO_DUPLICATE");
  });
});
