import type { Interval } from "../availability/slots.js";
import { localDayStart, localTimeOnDay, localWeekday, zonedToUtc } from "../time/zone.js";

/**
 * Reads a PUBLIC Google Calendar straight from the browser.
 *
 * A public calendar can be read with a plain API key, no OAuth, and the
 * Calendar API sends CORS headers, so the funnel can compute availability with
 * no backend at all. The service-account path in ./calendar.ts stays for the
 * server side, where writing booked jobs needs real credentials.
 *
 * TWO MODES, detected automatically:
 *
 *   whitelist  Events titled "OPEN..." exist in the window. Those events ARE
 *              the availability, and everything else on the calendar blocks.
 *   noOpen     No OPEN events: nothing is bookable (owner, November 11: "if it
 *              doesn't say open, you can't book"). This used to fall back to
 *              business hours (5am to 1am, every day) minus the calendar's
 *              events, so a detailer who deleted their OPEN events for a
 *              holiday was offered every hour of it. To block time, a detailer
 *              deletes the OPEN window or puts a Busy event ("DNS", do not
 *              schedule) over it.
 *
 * Business hours remain only for the `unconfigured` fallback (no calendar key,
 * as in a local preview), which the form labels as times still to confirm.
 */

const API = "https://www.googleapis.com/calendar/v3/calendars";

export const AVAILABILITY_PREFIX = "OPEN";

/**
 * Best start times, set in Google Calendar rather than in code (owner,
 * November 10): an event titled "BEST..." on an availability calendar marks
 * an ideal start (Kris at 6pm; Elijah at 10am, 4pm and 6pm, no 6pm at
 * weekends). Only its START matters. It never blocks time, whatever its
 * Busy/Free setting. docs/CALENDAR-SETUP.md is the owner's guide.
 */
export const BEST_PREFIX = "BEST";

/**
 * "DNS" (do not schedule) blocks time even when Google has it as Free, which
 * is Google's default for an all-day event: an all-day DNS used to be dropped
 * with the other Free events and the day stayed bookable (review, November 13).
 */
export const BLOCK_PREFIX = "DNS";

/**
 * A day off in plain words does what DNS does. People type "Not working" or
 * "Vacation" as an all-day event, Google makes it Free, and the OPEN hours
 * under it stayed for sale (December 22). Any other Free event still blocks
 * nothing.
 */
const DAY_OFF = /\b(?:not (?:working|available)|unavailable|(?:day|days|time) off|off work|out of (?:town|office|the office)|no (?:work|jobs|bookings))\b|^(?:off|closed|vacation|pto)(?: today| all day)?$/i;
function blocksAlways(summary: string): boolean {
  return titleIs(summary, BLOCK_PREFIX) || DAY_OFF.test(summary.trim());
}

/**
 * An event's start or end. An all-day event gives a bare date, which
 * new Date() reads as midnight UTC: 7pm the evening before in Cincinnati,
 * so an all-day "Vacation" left its own evening bookable and blocked the
 * evening before (engine check, November 10). It means local midnight.
 */
export function eventTime(s: string): number {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return d ? zonedToUtc(Number(d[1]), Number(d[2]), Number(d[3]), 0, 0, 0, "America/New_York") : new Date(s).getTime();
}

/**
 * Is this title the keyword? "OPEN", "Open hours" and "BEST evening" are;
 * "Opening night" and "Bestie's wedding" are not. Whole word only: a plain
 * startsWith read them as working hours and best times (engine check,
 * November 10).
 */
export function titleIs(summary: string, word: string): boolean {
  return new RegExp("^" + word + "\\b", "i").test(summary.trim());
}

/**
 * Who is offered first, also set in Google Calendar: a line "Priority: 1" in
 * the calendar's own Description (Settings and sharing). Lower goes first.
 */
export function parsePriority(description: string | null | undefined): number | null {
  const m = /priority\s*[:=]?\s*(\d+)/i.exec(String(description ?? ""));
  return m ? Number(m[1]) : null;
}

export interface PublicCalendarConfig {
  /** The calendar carrying OPEN blocks, and usually the jobs too. */
  calendarId: string;
  /**
   * Anything else to read: a separate jobs calendar, a second van, whatever.
   * Every calendar is read the same way and the results are pooled, so it
   * makes no difference which one an OPEN block or a job lives on.
   */
  extraCalendarIds?: string[];
  /**
   * Calendars that hold JOBS, read through Google's free/busy endpoint: start
   * and end only, never a title, a name or an address. Such a calendar is
   * shared publicly as "See only free/busy (hide details)", so customer
   * details on it stay private. Never list a calendar with OPEN blocks here:
   * free/busy reports an OPEN block as busy. (Found November 10: the jobs
   * calendar was public with full details.)
   */
  busyOnlyIds?: string[];
  apiKey: string;
  timeZone?: string;
}

/** Every calendar id to read, primary first, blanks and duplicates dropped. */
export function calendarIds(cfg: Partial<PublicCalendarConfig>): string[] {
  const busyOnly = new Set(busyOnlyIds(cfg));
  const all = [cfg.calendarId ?? "", ...(cfg.extraCalendarIds ?? [])]
    .map((s) => String(s ?? "").trim())
    .filter((id) => id && !busyOnly.has(id));
  return all.filter((id, i) => all.indexOf(id) === i);
}

/** The calendars read for busy time only, deduplicated. */
export function busyOnlyIds(cfg: Partial<PublicCalendarConfig>): string[] {
  const all = (cfg.busyOnlyIds ?? []).map((s) => String(s ?? "").trim()).filter(Boolean);
  return all.filter((id, i) => all.indexOf(id) === i);
}

/**
 * Busy time from calendars shared as free/busy only, as plain busy events.
 *
 * A failure THROWS rather than returning nothing: these are the jobs, and
 * offering a time on top of a job nobody could see is the double booking
 * this whole module exists to prevent.
 */
export async function fetchBusyOnly(
  apiKey: string,
  ids: string[],
  fromMs: number,
  toMs: number,
): Promise<RawEvent[]> {
  if (!ids.length) return [];
  const res = await fetch(`https://www.googleapis.com/calendar/v3/freeBusy?key=${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({
      timeMin: new Date(fromMs).toISOString(),
      timeMax: new Date(toMs).toISOString(),
      items: ids.map((id) => ({ id })),
    }),
  });
  if (!res.ok) throw new Error(`Google free/busy ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as {
    calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  };
  const out: RawEvent[] = [];
  for (const id of ids) {
    const c = json.calendars?.[id];
    if (!c || (c.errors && c.errors.length)) throw new Error(`Google free/busy: ${id} unreadable`);
    for (const b of c.busy ?? []) {
      out.push({ summary: "Busy", start: Date.parse(b.start), end: Date.parse(b.end), allDay: false, transparent: false });
    }
  }
  return out;
}

export interface RawEvent {
  summary: string;
  start: number;
  end: number;
  allDay: boolean;
  transparent: boolean;
}

export type AvailabilityMode = "whitelist" | "noOpen" | "unconfigured";

export interface CalendarWindow {
  mode: AvailabilityMode;
  /** Bookable time, already resolved for whichever mode applied. */
  open: Interval[];
  /** Everything treated as unavailable, in either mode. */
  busy: Interval[];
  events: RawEvent[];
  /** Starts of BEST events in the window, sorted. Empty when none are set. */
  best?: number[];
  /** "Priority: N" from a calendar's description; null when none says. */
  priority?: number | null;
  /**
   * Each OPEN block and the fee its title sets ("OPEN" 0, "OPEN +20%" 2000
   * basis points). Only when OPEN blocks exist; otherwise the clock rule.
   */
  fees?: { start: number; end: number; bp: number }[];
}

/**
 * "OPEN" is standard price; "OPEN +20%" adds 20% (2000 basis points). "OPEN
 * 20%" and "OPEN (+20%)" mean the same and used to charge nothing (review,
 * November 13).
 */
export function openFeeBp(summary: string): number {
  const m = /^OPEN\b\s*\(?\s*\+?\s*(\d{1,3}(?:\.\d{1,2})?)\s*%/i.exec(summary.trim());
  return m ? Math.round(Number(m[1]) * 100) : 0;
}

/**
 * The fee the calendar sets for a start: the OPEN block it starts in. Null
 * when the calendar has no OPEN blocks, or none holds this start: then the
 * clock rule applies. Where blocks overlap, the HIGHER fee, so a fee block
 * can sit on top of a plain OPEN day ("OPEN" 6am to midnight, with
 * "OPEN +20%" 6 to 10am over it, set to Free so the live site ignores it).
 */
export function blockFeeAt(win: Pick<CalendarWindow, "fees"> | null | undefined, startMs: number): number | null {
  const hits = (win?.fees ?? []).filter((f) => startMs >= f.start && startMs < f.end);
  return hits.length ? Math.max(...hits.map((f) => f.bp)) : null;
}

export function isConfigured(cfg: Partial<PublicCalendarConfig> | null | undefined): boolean {
  return Boolean(cfg && cfg.calendarId && cfg.apiKey);
}

/** A detailer's calendars read together: the events, and the best Priority line. */
export interface CalendarRead {
  events: RawEvent[];
  priority: number | null;
}

export async function readCalendars(
  cfg: PublicCalendarConfig,
  fromMs: number,
  toMs: number,
): Promise<CalendarRead> {
  const ids = calendarIds(cfg);
  if (ids.length <= 1) return fetchOne(cfg.apiKey, ids[0] ?? "", fromMs, toMs);

  /*
   * All of them, in parallel, pooled. One that fails fails the whole read,
   * exactly as a single calendar's failure does (review, November 13). It
   * used to be swallowed: when the one that failed held the jobs, those
   * hours were offered again, which is the double booking fetchBusyOnly
   * already refuses to risk. Callers already fall back on a failed read.
   */
  const settled = await Promise.all(ids.map((id) => fetchOne(cfg.apiKey, id, fromMs, toMs)));
  const ranks = settled.map((r) => r.priority).filter((n): n is number => n !== null);
  return { events: settled.flatMap((r) => r.events), priority: ranks.length ? Math.min(...ranks) : null };
}

async function fetchOne(
  apiKey: string,
  calendarId: string,
  fromMs: number,
  toMs: number,
): Promise<CalendarRead> {
  const cfg = { calendarId, apiKey };
  const base =
    `${API}/${encodeURIComponent(cfg.calendarId)}/events` +
    `?key=${encodeURIComponent(cfg.apiKey)}` +
    `&timeMin=${new Date(fromMs).toISOString()}` +
    `&timeMax=${new Date(toMs).toISOString()}` +
    // Expands recurrence server side, so we never implement RRULE ourselves.
    `&singleEvents=true&orderBy=startTime&maxResults=2500`;

  // Every page: Google can split a list however it likes, and a job on a
  // page never read is a job the site would sell again (review, November 13).
  const items: GoogleEvent[] = [];
  let description: string | undefined;
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    // NEVER from the browser cache. Availability is the one thing on this site
    // where a thirty second old answer is a double booking, and the customer
    // reloading the step has to be asking Google again, not asking memory.
    const res = await fetch(base + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""), { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Google Calendar ${res.status}: ${await res.text()}`);
    }
    // The calendar's own Description rides along on every events list.
    const json = (await res.json()) as { items?: GoogleEvent[]; description?: string; nextPageToken?: string };
    items.push(...(json.items ?? []));
    description ??= json.description;
    pageToken = json.nextPageToken ?? "";
    if (!pageToken) break;
  }
  if (pageToken) throw new Error(`Google Calendar: ${calendarId} has more than 20 pages in this range`);

  const events = items
    .map((e): RawEvent | null => {
      const s = e.start?.dateTime ?? e.start?.date;
      const t = e.end?.dateTime ?? e.end?.date;
      if (!s || !t) return null;
      return {
        summary: (e.summary ?? "").trim(),
        start: eventTime(s),
        end: eventTime(t),
        allDay: Boolean(e.start?.date && !e.start?.dateTime),
        // "Free" events are things like reminders that should not block work.
        transparent: e.transparency === "transparent",
      };
    })
    .filter((e): e is RawEvent => e !== null);
  return { events, priority: parsePriority(description) };
}

interface GoogleEvent {
  summary?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
}

export interface BusinessHours {
  /** Minutes past local midnight. */
  openMin: number;
  closeMin: number;
  /** 0 Sun to 6 Sat. Days not listed are closed. */
  days: number[];
  timeZone: string;
}

export const DEFAULT_HOURS: BusinessHours = {
  /**
   * Wider than the bookable window on purpose, at BOTH ends.
   *
   * Customers may start as early as 6am, which means leaving before 6am, so
   * the block has to open earlier than the earliest start. It closes at 1am
   * because a service finishing at midnight still needs the drive home, and
   * the whole commitment has to fit inside one availability block. An hour
   * covers any return leg the fee ladder would realistically produce.
   *
   * What a customer can actually pick is bounded separately by
   * DEFAULT_BOOKING_WINDOW in ../availability/slots.ts, which is the thing to
   * change if the bookable hours move.
   */
  openMin: 5 * 60,
  closeMin: 25 * 60,
  days: [0, 1, 2, 3, 4, 5, 6],
  timeZone: "America/New_York",
};

/** Business-hours intervals for each day in a range, in the given zone. */
export function businessHoursWindows(
  fromMs: number,
  toMs: number,
  hours: BusinessHours = DEFAULT_HOURS,
): Interval[] {
  /*
   * IN CINCINNATI TIME. This built each day from the browser's own midnight
   * (setHours(0,0,0,0)) and ignored `hours.timeZone`, so for a visitor in
   * Europe "5am to 1am" became 11pm to 7pm in Cincinnati, and a two hour job
   * could not start after 4pm. Found November 10 on a Mac set to CET: the
   * week grid stopped at 5pm. Only the fallback (no calendar key) used it.
   */
  const tz = hours.timeZone ?? "America/New_York";
  const out: Interval[] = [];
  const day0 = localDayStart(fromMs, tz);

  for (let i = 0; i < 400; i++) {
    const dayStart = localTimeOnDay(day0, i, 0, tz);
    if (dayStart >= toMs) break;
    if (hours.days.includes(localWeekday(dayStart + 12 * 3_600_000, tz))) {
      const start = localTimeOnDay(day0, i, hours.openMin, tz);
      const end = localTimeOnDay(day0, i, hours.closeMin, tz);
      if (end > fromMs && start < toMs) {
        out.push({ start: Math.max(start, fromMs), end: Math.min(end, toMs) });
      }
    }
  }
  return out;
}

/**
 * Resolve a window of the calendar into bookable time.
 *
 * With no OPEN events in the window nothing is bookable (see the modes above).
 */
export function resolveWindow(
  events: RawEvent[],
  fromMs: number,
  toMs: number,
): CalendarWindow {
  const isBest = (e: RawEvent) => titleIs(e.summary, BEST_PREFIX);
  // Best start times mark a time; they never take it away, Busy or Free.
  const best = [...new Set(events.filter((e) => isBest(e) && !e.allDay && e.start >= fromMs && e.start < toMs).map((e) => e.start))]
    .sort((a, b) => a - b);
  const usable = events.filter((e) => (!e.transparent || blocksAlways(e.summary)) && !isBest(e));
  // OPEN blocks count whatever their Busy/Free setting. An OPEN event set to
  // Free used to be dropped with the other Free events, silently taking
  // those hours away (found by the calendar setup walkthrough, November 10).
  const openEvents = events.filter((e) =>
    !isBest(e) && titleIs(e.summary, AVAILABILITY_PREFIX),
  );

  if (openEvents.length > 0) {
    /*
     * BUSY IS NOT EMPTY HERE ANY MORE, AND THAT WAS A REAL BUG.
     *
     * This used to return `busy: []` in whitelist mode, on the theory that an
     * OPEN block is a positive statement and everything else on the calendar
     * is Elijah's own business. Then the jobs went on the same calendar as
     * the OPEN blocks, and a booked "Full Interior" at 4pm stopped blocking
     * anything: the site would cheerfully sell that hour a second time.
     *
     * So anything that is not an OPEN block is busy. The escape hatch is
     * Google Calendar's own Busy/Free setting: mark an event Free and it is
     * dropped by the transparency filter above, which is where a career fair
     * or a birthday belongs. That is a control Elijah already knows, in the
     * app he already uses, rather than a rule about titles he has to
     * remember.
     */
    const jobs = usable.filter((e) => !openEvents.includes(e));
    return {
      mode: "whitelist",
      open: openEvents.map((e) => ({ start: e.start, end: e.end })),
      busy: jobs.map((e) => ({ start: e.start, end: e.end })),
      events,
      best,
      fees: openEvents.map((e) => ({ start: e.start, end: e.end, bp: openFeeBp(e.summary) })),
    };
  }

  return {
    mode: "noOpen",
    open: [],
    busy: usable.map((e) => ({ start: e.start, end: e.end })),
    events,
    best,
  };
}

export async function loadWindow(
  cfg: PublicCalendarConfig,
  fromMs: number,
  toMs: number,
): Promise<CalendarWindow> {
  const [read, busy] = await Promise.all([
    calendarIds(cfg).length ? readCalendars(cfg, fromMs, toMs) : Promise.resolve({ events: [] as RawEvent[], priority: null }),
    fetchBusyOnly(cfg.apiKey, busyOnlyIds(cfg), fromMs, toMs),
  ]);
  return { ...resolveWindow(read.events.concat(busy), fromMs, toMs), priority: read.priority };
}

/**
 * Fallback when no API key is configured: business hours with nothing removed.
 *
 * Deliberately labelled `unconfigured` so the UI can say these are standard
 * start times rather than real openings (Elijah's wording, November 15: "Pick
 * any time slot that suits you best"); the server checks the time is free
 * before it writes the job.
 */
export function unconfiguredWindow(
  fromMs: number,
  toMs: number,
  hours: BusinessHours = DEFAULT_HOURS,
): CalendarWindow {
  return {
    mode: "unconfigured",
    open: businessHoursWindows(fromMs, toMs, hours),
    busy: [],
    events: [],
  };
}
