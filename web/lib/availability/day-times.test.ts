/** The time step's day and two-times picker (owner, December 22), and who the server gives the job to. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { moreTimes, nextOpening, pickerDays, starTimes, topTimes } from "./dayTimes.js";
import { assignStarts } from "./crew.js";
import { computeSlots } from "./slots.js";
import { checkScheduling } from "./scheduling.js";
import raw from "../../../config/scheduling.json" with { type: "json" };
import { localDayStart } from "../time/zone.js";
import { surchargeCharge, isWeekendStart } from "../pricing/surcharge.js";
import { DEFAULT_RULES } from "../pricing/rules.js";
// @ts-expect-error the functions are plain .mjs
import { handler } from "../../../netlify/functions/send-confirmation.mjs";
// @ts-expect-error the functions are plain .mjs
import { resetRateLimits } from "../../../netlify/functions/_ratelimit.mjs";

const H = 3_600_000, DAY = 24 * H;
/** Monday to Sunday, January 11 to 17, 2027, by Cincinnati clock (EST). */
const day = (d: number) => Date.parse(`2027-01-${d}T05:00:00Z`);
const MON = 11, TUE = 12, FRI = 15, SAT = 16;
const starts = (d: number, from: number, to: number) => {
  const out: number[] = [];
  for (let h = from; h <= to; h += 0.5) out.push(day(d) + h * H);
  return out;
};
/** Kris's week as his calendar has it: all Monday, Tuesday evening. Elijah is open every day. */
const kris = { id: "kris", starts: [...starts(MON, 8, 21), ...starts(TUE, 18, 21)] };
const elijah = { id: "owner", starts: [MON, TUE, 13, 14, FRI, SAT, 17].flatMap((d) => starts(d, 6, 21)) };
const clock = (ms: number) => { const h = (ms - localDayStart(ms, "America/New_York")) / H; return h < 10 || h >= 18 ? 20 : 0; };

describe("the two times a day shows", () => {
  const at = (d: number, ...h: number[]) => h.map((x) => day(d) + x * H);
  it("the calendar's BEST time first, then one that keeps the day packed", () => {
    expect(topTimes(starts(MON, 8, 21), clock, { best: at(MON, 10) })).toEqual(at(MON, 10, 16));
  });
  it("6pm on an evening the calendar opens at the standard price carries no fee, and leads (owner, December 22)", () => {
    const open = (ms: number) => ((ms - day(TUE)) / H < 19.5 ? 0 : 20);
    expect(topTimes(starts(TUE, 18, 21), open, { best: at(TUE, 18) })).toEqual(at(TUE, 18, 19));
  });
  it("a time with a fee shows only when nothing at the standard price is left", () => {
    expect(topTimes(starts(TUE, 8, 21), clock, { best: at(TUE, 10, 16, 18) })).toEqual(at(TUE, 10, 16));
    expect(topTimes(at(TUE, 13, 18), clock)).toEqual(at(TUE, 13, 18));
    expect(topTimes(at(TUE, 18, 20), clock)).toEqual(at(TUE, 18, 20));
  });
  it("one when that is all there is, and never two half an hour apart", () => {
    expect(topTimes(at(TUE, 18, 18.5), clock)).toEqual(at(TUE, 18));
    expect(topTimes([], clock)).toEqual([]);
  });
  it("the rest of the day: one start an hour, without the two already showing", () => {
    expect(moreTimes(starts(TUE, 18, 21), at(TUE, 18, 19))).toEqual(at(TUE, 18.5, 19.5, 20, 21));
  });
});

describe("an early and a late time, so a day can hold two jobs (Elijah, December 24)", () => {
  const at = (...h: number[]) => h.map((x) => day(MON) + x * H);
  const two = (durationMin: number, more = {}) => topTimes(starts(MON, 8, 24 - durationMin / 60), clock, { best: at(10), travelGapMin: 60, durationMin, ...more });
  it("Monday is 10am and 4pm for a job of up to 5 hours", () => {
    for (const min of [75, 120, 240, 300]) expect(two(min)).toEqual(at(10, 16));
  });
  it("a longer job moves the later time so it starts after the first one is done", () => {
    expect(two(330)).toEqual(at(10, 16.5));
    expect(two(360)).toEqual(at(10, 17));
  });
  it("too long for two in a day: the usual two, either of which can be booked", () => {
    expect(two(420)).toEqual(at(10, 16));
  });
  it("one job already there: the two left still leave room for each other when they can", () => {
    const free = starts(MON, 15, 22), busy = [{ start: at(10)[0]!, end: at(14)[0]! }];
    expect(topTimes(free, clock, { busy, travelGapMin: 60, durationMin: 75 })).toEqual(at(15, 17.5));
    expect(topTimes(free, clock, { busy, travelGapMin: 60, durationMin: 240 })).toEqual(at(15, 16));
  });
  it("the full calendar stars the later time too, not only the calendar's one BEST", () => {
    const o = { extra: clock, travelGapMin: 60 };
    expect(starTimes({ id: "kris", starts: starts(MON, 8, 20), best: at(10) }, { ...o, durationMin: 240 })).toEqual(at(10, 16));
    // Two BEST times that day: theirs, as set. A short evening: only its BEST.
    expect(starTimes({ id: "owner", starts: starts(MON, 8, 20), best: at(10, 16, 18) }, { ...o, durationMin: 240 })).toEqual(at(10, 16, 18));
    expect(starTimes({ id: "kris", starts: starts(TUE, 18, 20), best: [day(TUE) + 18 * H] }, { ...o, durationMin: 240 })).toEqual([day(TUE) + 18 * H]);
  });
});

describe("Kris first", () => {
  it("shows only Kris's days, though Elijah is free", () => {
    const { who, days } = pickerDays({ members: [kris, elijah], extra: clock });
    expect(who).toBe("kris");
    expect(days.map((d) => d.dayStart)).toEqual([day(MON), day(TUE)]);
    expect(days[1]!.times.every((ms) => kris.starts.includes(ms))).toBe(true);
  });

  it("both free at one time: the job is Kris's", () => {
    expect(assignStarts([kris, elijah]).who.get(day(TUE) + 18 * H)).toBe("kris");
    expect(assignStarts([kris, elijah]).who.get(day(TUE) + 10 * H)).toBe("owner");
  });

  it("a job only Elijah can do, or a fortnight Kris has none of: Elijah's days, Friday to Sunday held back", () => {
    for (const members of [[elijah], [{ id: "kris", starts: [] }, elijah]]) {
      const { who, days } = pickerDays({ members, extra: clock });
      expect(who).toBe("owner");
      expect(days.map((d) => d.dayStart)).toEqual([MON, TUE, 13, 14].map(day));
    }
  });

  it("a Friday Kris opens on the calendar shows, and weekend-only work keeps its weekends", () => {
    expect(pickerDays({ members: [{ id: "kris", starts: starts(FRI, 18, 19) }, elijah], extra: clock }).days.map((d) => d.dayStart)).toEqual([day(FRI)]);
    expect(pickerDays({ members: [{ id: "owner", starts: starts(SAT, 8, 10) }], extra: clock }).days).toHaveLength(1);
  });

  it("neither free: no days", () => {
    expect(pickerDays({ members: [{ id: "kris", starts: [] }, { id: "owner", starts: [] }], extra: clock })).toEqual({ who: null, days: [] });
  });
});

describe("the next opening after a taken one", () => {
  const without = (gone: number[]) => pickerDays({ members: [{ id: "kris", starts: kris.starts.filter((s) => !gone.includes(s)) }, elijah], extra: clock }).days;
  it("is the closest time that day, then the next one along, then the first", () => {
    expect(nextOpening(without([day(TUE) + 18 * H]), day(TUE) + 18 * H)).toBe(day(TUE) + 18.5 * H);
    expect(nextOpening(without(starts(MON, 8, 21)), day(MON) + 18 * H)).toBe(day(TUE) + 18 * H);
    expect(nextOpening(without(starts(TUE, 18, 21)), day(TUE) + 18 * H)).toBe(day(MON) + 10 * H);
    expect(nextOpening([], day(TUE))).toBeNull();
  });
});

describe("daylight saving", () => {
  it.each([["starts", "2027-03-14T05:00:00Z", 4], ["ends", "2027-11-07T04:00:00Z", 5]])("the day it %s, 10am and 1pm are still 10am and 1pm in Cincinnati", (_n, midnight, utc) => {
    const d0 = Date.parse(midnight as string);
    const at = (h: number) => Date.parse((midnight as string).slice(0, 11) + String(h + (utc as number)).padStart(2, "0") + ":00:00Z");
    const slots = computeSlots({
      openBlocks: [{ start: at(8), end: d0 + DAY }], busy: [], serviceDurationMin: 120,
      travelBeforeMin: 0, travelAfterMin: 0, granularityMin: 30, notBefore: d0, notAfter: d0 + DAY,
    });
    const { days } = pickerDays({ members: [{ id: "kris", starts: slots }], extra: () => 0 });
    expect(days).toHaveLength(1);
    expect(days[0]!.dayStart).toBe(d0);
    expect(days[0]!.times).toEqual([at(10), at(13)]);
  });
});

describe("the Friday to Sunday fee", () => {
  const on = DEFAULT_RULES.surcharge;
  const ctx = (o: object) => ({ startMinutesLocal: 12 * 60, priorityBooking: false, weekend: true, ...o });
  it("is $20 (owner, December 22), 0 turns it off, and the config refuses nonsense", () => {
    expect(on.weekendCents).toBe(2000);
    expect(surchargeCharge(20000, ctx({}), { ...on, weekendCents: 0 }).cents).toBe(0);
    expect(() => checkScheduling({ ...raw, weekendFeeDollars: -1 })).toThrow(/weekendFeeDollars/);
    expect(() => checkScheduling({ ...raw, weekendDays: [7] })).toThrow(/weekendDays/);
  });
  it("never stacks with the early or late fee: the larger of the two", () => {
    expect(surchargeCharge(20000, ctx({}), on)).toMatchObject({ cents: 2000, weekend: true });
    // 20% of $200 is $40, more than $20: only the late fee.
    expect(surchargeCharge(20000, ctx({ startMinutesLocal: 18 * 60 }), on)).toMatchObject({ cents: 4000, weekend: false });
    // 20% of $80 is $16, less than $20: only the weekend fee.
    expect(surchargeCharge(8000, ctx({ startMinutesLocal: 18 * 60 }), on)).toMatchObject({ cents: 2000, weekend: true });
  });
  it("sits beside the rush fee, and leaves weekdays and paint correction alone", () => {
    expect(surchargeCharge(20000, ctx({ priorityBooking: true }), on).cents).toBe(6000);
    expect([day(MON), day(TUE) + 20 * H, day(FRI) + H, day(SAT)].map((ms) => isWeekendStart(ms, false))).toEqual([false, false, true, true]);
    expect(isWeekendStart(day(SAT), true)).toBe(false);
  });
});

/* ---------------- the server ---------------- */

const SLOT = () => {
  // 6pm in Cincinnati, a week and more away: past the rush days, inside the booking year.
  const d0 = localDayStart(localDayStart(Date.now(), "America/New_York") + 9 * DAY + DAY / 2, "America/New_York");
  return { d0, ms: d0 + 18 * H };
};
const ENV = {
  GOOGLE_CALENDAR_API_KEY: "k", GOOGLE_CALENDAR_ID: "jobs@x", GOOGLE_OWNER_AVAILABILITY_ID: "avail@x",
  GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh",
  RESEND_API_KEY: "re_test", PERSONAL_CALENDAR_OFF: "1",
  DETAILERS: JSON.stringify([{ name: "Kris", does: "interior", availability: "ka@x", bookings: "kb@x" }, { name: "Elijah", owner: true }]),
};

/** Google stubbed. Each calendar's own events; a job on one is busy time there. */
function google(o: { krisBusy?: boolean; elijahBusy?: boolean; first?: string; krisFirst?: boolean } = {}) {
  const { d0, ms } = SLOT();
  const block = (summary: string, from: number, to: number) => ({ summary, start: { dateTime: new Date(from).toISOString() }, end: { dateTime: new Date(to).toISOString() } });
  const job = [block("Job", ms, ms + 3 * H)];
  const writes: string[] = [];
  const mail: { subject: string; html: string }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { method?: string; body?: string } = {}) => {
    const u = decodeURIComponent(String(url));
    const ok = (b: unknown) => new Response(JSON.stringify(b));
    if (u.includes("oauth2.googleapis.com/token")) return ok({ access_token: "t", expires_in: 3600 });
    if (u.includes("api.resend.com")) { mail.push(JSON.parse(init.body ?? "{}")); return ok({}); }
    if (init.method === "POST" && u.includes("/freeBusy")) {
      const busy = job.map((j) => ({ start: j.start.dateTime, end: j.end.dateTime }));
      const ids = (JSON.parse(init.body ?? "{}").items ?? []).map((x: { id: string }) => x.id);
      return ok({ calendars: Object.fromEntries(ids.map((id: string) => [id, { busy: id === "kb@x" && o.krisBusy ? busy : [] }])) });
    }
    if (init.method === "POST" && u.includes("/events")) { writes.push(/calendars\/([^/]+)\/events/.exec(u)![1]!); return ok({ id: "new1" }); }
    if (u.includes("privateExtendedProperty")) return ok({ items: o.first && u.includes(`/${o.first}/`) ? [{ id: "old1", status: "confirmed" }] : [] });
    if (u.includes("/ka@x/")) return ok({ description: `Priority: ${o.krisFirst === false ? 3 : 1}`, items: [block("OPEN", ms, ms + 1.5 * H), block("OPEN +20%", ms + 1.5 * H, d0 + DAY)] });
    if (u.includes("/avail@x/")) return ok({ description: "Priority: 2", items: [block("OPEN", d0 + 6 * H, d0 + DAY), block("OPEN +20%", ms, d0 + DAY)] });
    if (u.includes("/jobs@x/")) return ok({ items: o.elijahBusy ? job : [] });
    return new Response("no", { status: 500 });
  });
  return { writes, mail };
}

const book = (extra: Record<string, unknown> = {}, pkg = "basic-interior") => handler({
  httpMethod: "POST", headers: {},
  body: JSON.stringify({
    ...extra,
    cart: {
      vehicles: [{ sizeId: "small", packageIds: [pkg], addons: [] }],
      address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" }, zip: "45220", slot: SLOT().ms,
    },
    contact: { name: "Test Customer", phone: "5135550100", email: "test@example.com" },
    idempotencyKey: "bk_test_first_choice",
  }),
});

describe("the server gives the job to the first detailer who is free", () => {
  beforeEach(() => { resetRateLimits(); for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("both free, the request names nobody: Kris, at Kris's lower price", async () => {
    const g = google();
    const r = await book();
    expect(r.statusCode).toBe(200);
    expect(g.writes).toEqual(["kb@x"]);
    expect(JSON.parse(r.body).detailer).toBe("kris");
    expect(g.mail.map((m) => m.html).join("")).not.toContain("Late start fee");
  });

  it("Kris has a job then: Elijah keeps it, with the late fee the calendar sets", async () => {
    const g = google({ krisBusy: true });
    const r = await book();
    expect(g.writes).toEqual(["jobs@x"]);
    expect(JSON.parse(r.body).detailer).toBe("owner");
    expect(g.mail.map((m) => m.html).join("")).toContain("Late start fee");
  });

  it("the order is the calendars' Priority lines, not the names", async () => {
    const g = google({ krisFirst: false });
    await book();
    expect(g.writes).toEqual(["jobs@x"]);
  });

  it("work Kris doesn't do stays with Elijah", async () => {
    const g = google();
    await book({}, "basic-exterior");
    expect(g.writes.filter((w) => w === "kb@x")).toEqual([]);
  });

  it("neither free: refused, so the form offers the next opening; nothing written or sent", async () => {
    const g = google({ krisBusy: true, elijahBusy: true });
    const r = await book({ detailer: "kris" });
    expect(r.statusCode).toBe(409);
    expect(g.writes).toEqual([]);
    expect(g.mail).toEqual([]);
  });

  it("a retry finds its first try and is not booked again with Kris", async () => {
    const g = google({ first: "jobs@x" });
    const r = await book();
    expect(JSON.parse(r.body).duplicate).toBe(true);
    expect(g.writes).toEqual([]);
  });
});
