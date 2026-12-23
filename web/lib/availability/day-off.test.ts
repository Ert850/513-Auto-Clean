/**
 * A detailer's day off is never sold (December 22): a customer could book
 * Kris at 6pm on Christmas Eve, on the test copy, though his bookings
 * calendar said "Not working on Xmas eve" from 2pm to 11:59pm.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { busyCalendars, parseDetailers } from "./crew.js";
import { slotStillFree } from "./stillFree.js";
import { computeSlots } from "./slots.js";
import { loadWindow } from "../google/publicCalendar.js";
import { zonedToUtc } from "../time/zone.js";
// @ts-expect-error: plain ESM Netlify function, no types
import { slotStatus } from "../../../netlify/functions/_detailers.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { siteCalendars } from "../../../netlify/functions/_mastercal.mjs";

const at = (h: number, m = 0) => zonedToUtc(2026, 12, 24, h, m, 0, "America/New_York");
const iso = (ms: number) => new Date(ms).toISOString();
const LIVE = "live-jobs@x", TEST = "test-jobs@x", AVAIL = "kris-open@x", MINE = "mine@x", MYOPEN = "myopen@x";
type Ev = { summary: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string }; transparency?: string };
const timed = (summary: string, from: number, to: number, free = false): Ev =>
  ({ summary, start: { dateTime: iso(from) }, end: { dateTime: iso(to) }, ...(free ? { transparency: "transparent" } : {}) });
const allDay = (summary: string, free = true): Ev =>
  ({ summary, start: { date: "2026-12-24" }, end: { date: "2026-12-25" }, ...(free ? { transparency: "transparent" } : {}) });

const EVENINGS = [timed("OPEN", at(18), at(19, 30)), timed("OPEN +20%", at(19, 30), at(24))];
const DAY_OFF = timed("Not working on Xmas eve", at(14), at(23, 59));

/** Google: events lists by calendar, and free/busy (times only, Free events left out, as Google does). */
function google(cals: Record<string, Ev[]>, ics: "ok" | "down" = "ok") {
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, o: { method?: string; body?: string } = {}) => {
    const u = String(url);
    calls.push({ method: o.method ?? "GET", url: u });
    if (u.includes("/freeBusy")) {
      const ids = (JSON.parse(o.body ?? "{}").items as { id: string }[]).map((x) => x.id);
      return new Response(JSON.stringify({
        calendars: Object.fromEntries(ids.map((id) => [id, cals[id]
          ? { busy: cals[id]!.filter((e) => e.transparency !== "transparent").map((e) => ({ start: e.start.dateTime, end: e.end.dateTime })) }
          : { errors: [{ reason: "notFound" }] }])),
      }));
    }
    if (u.includes("feed.ics")) return ics === "ok" ? new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR") : new Response("no", { status: 500 });
    const id = Object.keys(cals).find((c) => u.includes(encodeURIComponent(c)));
    return id ? new Response(JSON.stringify({ items: cals[id] })) : new Response("no", { status: 404 });
  });
  return calls;
}
const setting = (bookings: string, more: object = {}) =>
  JSON.stringify([{ name: "Kris", does: "interior", availability: AVAIL, bookings, ...more }, { name: "Elijah", owner: true }]);
const krisOf = (raw: string) => parseDetailers(raw).crew[0]!;
const job = { slotMs: at(18), serviceMin: 200, driveMin: 20, hasExterior: false, correction: false, arrivalWindowMin: 60 };

/** Every start the form's list would hold for him that day (js/funnel.js calendarCfgFor and computeSlots). */
async function startsFor(raw: string) {
  const d = krisOf(raw);
  const win = await loadWindow({ calendarId: d.availabilityCalendarId, busyOnlyIds: busyCalendars(d), apiKey: "k" }, at(0), at(24));
  const starts = computeSlots({ openBlocks: win.open, busy: win.busy, serviceDurationMin: 120, travelBeforeMin: 0, travelAfterMin: 0,
    granularityMin: 30, notBefore: at(0), notAfter: at(24), hasExterior: false } as never);
  return { starts, still: slotStillFree(job, win).free };
}

beforeEach(() => {
  for (const [k, v] of Object.entries({ GOOGLE_CALENDAR_API_KEY: "k", GOOGLE_CALENDAR_SERVER_KEY: "", GOOGLE_CALENDAR_ID: MINE, GOOGLE_OWNER_AVAILABILITY_ID: MYOPEN,
    GOOGLE_BUSY_ONLY_CALENDAR_IDS: "", PERSONAL_CALENDAR_OFF: "", PERSONAL_CALENDAR_ICS: "", DETAILERS: "" })) vi.stubEnv(k, v);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Christmas Eve, exactly as Kris typed it", () => {
  const cals = { [AVAIL]: EVENINGS, [LIVE]: [DAY_OFF], [TEST]: [] };

  it("the live site reads his real bookings calendar: no start offered, and the server refuses it", async () => {
    google(cals);
    const r = await startsFor(setting(LIVE));
    expect(r).toEqual({ starts: [], still: false });
    expect((await slotStatus(krisOf(setting(LIVE)), job)).status).toBe("taken");
  });

  it("the cause: a test copy that knows only the TEST bookings calendar never sees the day off", async () => {
    google(cals);
    expect((await startsFor(setting(TEST))).starts.length).toBeGreaterThan(0);
    expect((await slotStatus(krisOf(setting(TEST)), job)).status).toBe("free");
  });

  it("with alsoBusy, the test copy sees it too, and only ever reads that calendar", async () => {
    const calls = google(cals);
    const raw = setting(TEST, { alsoBusy: [LIVE] });
    expect(await startsFor(raw)).toEqual({ starts: [], still: false });
    expect((await slotStatus(krisOf(raw), job)).status).toBe("taken");
    // Where his jobs are written is still the TEST calendar.
    expect(krisOf(raw).bookingsCalendarId).toBe(TEST);
    // Read through free/busy alone: no events call, so no titles and no writes.
    expect(calls.some((c) => c.url.includes(encodeURIComponent(LIVE)))).toBe(false);
  });

  it("an alsoBusy calendar that can't be read is never quietly free", async () => {
    google({ [AVAIL]: EVENINGS, [TEST]: [] });
    const raw = setting(TEST, { alsoBusy: [LIVE] });
    await expect(startsFor(raw)).rejects.toThrow(/unreadable/);
    expect((await slotStatus(krisOf(raw), job)).status).toBe("unread");
  });
});

describe("alsoBusy", () => {
  it("one id or a list; a bad one is a problem the build stops on, and the good ones still count", () => {
    expect(busyCalendars(krisOf(setting(TEST, { alsoBusy: LIVE })))).toEqual([TEST, LIVE]);
    expect(busyCalendars(krisOf(setting(TEST)))).toEqual([TEST]);
    const r = parseDetailers(setting(TEST, { alsoBusy: [LIVE, "not an id"] }));
    expect(r.problems.join()).toContain("alsoBusy");
    expect(busyCalendars(r.crew[0]!)).toEqual([TEST, LIVE]);
  });

  it("is never the jobs copy, and no code but the readers knows it", () => {
    expect(siteCalendars({ DETAILERS: setting(TEST, { alsoBusy: [LIVE] }) })).toContain(LIVE);
    const root = path.join(__dirname, "../../..");
    const dir = path.join(root, "netlify/functions");
    const users = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && f !== "_pricing.mjs" && /alsoBusy|busyCalendars/.test(fs.readFileSync(path.join(dir, f), "utf8")));
    expect(users.sort()).toEqual(["_detailers.mjs", "_mastercal.mjs"]);
    expect(fs.readFileSync(path.join(root, "js/funnel.js"), "utf8")).toContain("busyOnlyIds: P.busyCalendars(d)");
  });
});

describe("a day off typed on the calendar with the OPEN hours", () => {
  // Google makes an all-day event Free unless told otherwise.
  it.each(["Not working on Xmas eve", "Kris not working", "Off", "Day off", "Vacation", "Unavailable", "Closed", "Out of town", "DNS"])(
    "all-day %s blocks, though Google calls it Free", async (title) => {
      google({ [AVAIL]: [...EVENINGS, allDay(title)], [LIVE]: [] });
      expect(await startsFor(setting(LIVE))).toEqual({ starts: [], still: false });
    });

  it.each(["Birthday", "Career fair", "Offer letter due", "Office party", "Closing date for taxes"])("a Free %s still blocks nothing", async (title) => {
    google({ [AVAIL]: [...EVENINGS, allDay(title)], [LIVE]: [] });
    expect((await startsFor(setting(LIVE))).starts.length).toBeGreaterThan(0);
  });

  it("a Busy all-day event of any name blocks its own Cincinnati day", async () => {
    google({ [AVAIL]: [...EVENINGS, allDay("Christmas", false)], [LIVE]: [] });
    expect((await startsFor(setting(LIVE))).starts).toEqual([]);
  });
});

describe("a calendar that can't be read is a time to check, never a free one", () => {
  const cals = { [MINE]: [], [MYOPEN]: [timed("OPEN", at(6), at(24))], [AVAIL]: EVENINGS, [LIVE]: [] };
  it("the owner's personal calendar is down", async () => {
    vi.stubEnv("PERSONAL_CALENDAR_ICS", "https://x/feed.ics");
    google(cals, "down");
    expect((await slotStatus(null, job)).status).toBe("unread");
    // A detailer's own times never depended on it.
    expect((await slotStatus(krisOf(setting(LIVE)), job)).status).toBe("free");
  });
  it("switched off, or never set up, changes nothing", async () => {
    google(cals, "down");
    expect((await slotStatus(null, job)).status).toBe("free");
    vi.stubEnv("PERSONAL_CALENDAR_ICS", "https://x/feed.ics");
    vi.stubEnv("PERSONAL_CALENDAR_OFF", "1");
    expect((await slotStatus(null, job)).status).toBe("free");
  });
});
