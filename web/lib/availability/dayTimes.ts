/**
 * The time step's first question: a day, then one of the two times we would
 * most like to book that day (owner, December 22). Pure: every detailer's
 * free starts in, days out.
 *
 * Only the first detailer's openings are offered here (Kris: "Priority: 1" on
 * his availability calendar). "More times" opens the rest of the day, anyone's.
 * Every time is a real start that fits the job, the drive and the notice,
 * because it comes from computeSlots.
 */
import type { Interval } from "./slots.js";
import { localDayStart, localWeekday } from "../time/zone.js";
import { SCHEDULING } from "./scheduling.js";
import { daySuggestions } from "./week.js";

/** How many times a day shows before "More times". */
export const TIMES_PER_DAY = 2;
/** Two times closer than this are one choice, not two. */
const APART_MS = 60 * 60_000;

/** How far apart two starts must be for both to be booked: the job, then the drive. */
const roomMs = (durationMin: number, travelGapMin = 30) => (durationMin + travelGapMin) * 60_000;

export interface PickerDay {
  dayStart: number;
  /** The times to show first, soonest first: two, or one when that is all there is. */
  times: number[];
}

export interface PickerMember {
  id: string;
  starts: number[];
  /** The BEST events on their calendar, when they set any. */
  best?: number[] | null;
  busy?: Interval[];
}

export interface PickerInput {
  /** Each detailer's free starts, first choice first (priority order). */
  members: PickerMember[];
  /** What a start adds to the price, in any one unit. The lowest wins. */
  extra: (ms: number) => number;
  travelGapMin?: number;
  /** How long this job takes, so the two times shown can both be booked. */
  durationMin?: number;
  ownerId?: string;
  timeZone?: string;
}

/**
 * The two times we would most like on one day. In order: their calendar's
 * BEST times, the ones that keep the day packed (daySuggestions), then
 * whatever is furthest from the first. A time with an early or late fee is
 * only used when nothing at the standard price is left.
 *
 * With `durationMin`, the second leaves room for a job this long and the drive
 * between, when the day has one that does: an early and a late time, so taking
 * either leaves the other open for a second booking (Elijah, December 24).
 * 10am and 4pm hold two jobs of up to 5 hours; a 6 hour one gets 10am and 5pm.
 */
export function topTimes(starts: number[], extra: (ms: number) => number, o: { best?: number[] | null; busy?: Interval[]; travelGapMin?: number; durationMin?: number; timeZone?: string } = {}): number[] {
  const all = [...starts].sort((a, b) => a - b);
  if (!all.length) return [];
  const lowest = Math.min(...all.map(extra));
  const plain = all.filter((ms) => extra(ms) === lowest);
  const picked: number[] = [];
  const add = (ms: number) => {
    if (picked.length < TIMES_PER_DAY && picked.every((p) => Math.abs(p - ms) >= APART_MS)) picked.push(ms);
  };
  const best = (o.best ?? []).filter((ms) => all.includes(ms)).sort((a, b) => a - b);
  const wanted = [
    ...best.filter((ms) => plain.includes(ms)),
    ...daySuggestions({ starts: plain, busy: o.busy ?? [], travelGapMin: o.travelGapMin ?? 30, isPremium: () => false, timeZone: o.timeZone }),
  ];
  if (o.durationMin && wanted.length) {
    const first = wanted[0]!, room = roomMs(o.durationMin, o.travelGapMin);
    const day = localDayStart(first, o.timeZone ?? "America/New_York");
    const booked = (o.busy ?? []).some((b) => b.end > day && b.start < day + 24 * 60 * 60_000);
    const far = (ms: number) => Math.abs(ms - first);
    // Beside a job already booked, the furthest packs the day; on an open day, the nearest that fits.
    const second = wanted.find((ms) => far(ms) >= room) ??
      plain.filter((ms) => far(ms) >= room).sort((a, b) => (booked ? far(b) - far(a) : far(a) - far(b)) || a - b)[0];
    add(first);
    if (second !== undefined) add(second);
  }
  wanted.forEach(add);
  for (const pool of [plain, best, all]) {
    if (!picked.length) pool.slice(0, 1).forEach(add);
    [...pool].sort((a, b) => Math.abs(b - picked[0]!) - Math.abs(a - picked[0]!) || a - b).forEach(add);
  }
  return picked.sort((a, b) => a - b);
}

/**
 * The days to show. They are the first detailer's who has any opening, so a
 * job only the owner can do still gets the short picker. On the owner's own
 * days, Friday to Sunday (SCHEDULING.weekendDays) wait behind "See the full
 * calendar", unless they are all there is (paint correction runs on weekends).
 */
export function pickerDays(input: PickerInput): { who: string | null; days: PickerDay[] } {
  const tz = input.timeZone ?? "America/New_York";
  const lead = input.members.find((m) => m.starts.length);
  if (!lead) return { who: null, days: [] };
  const byDay = new Map<number, number[]>();
  for (const ms of [...lead.starts].sort((a, b) => a - b)) {
    const dayStart = localDayStart(ms, tz);
    byDay.set(dayStart, [...(byDay.get(dayStart) ?? []), ms]);
  }
  let days = [...byDay].map(([dayStart, starts]) => ({
    dayStart,
    times: topTimes(starts, input.extra, { best: lead.best, busy: lead.busy, travelGapMin: input.travelGapMin, durationMin: input.durationMin, timeZone: tz }),
  }));
  if (lead.id === (input.ownerId ?? "owner")) {
    const weekdays = days.filter((d) => !SCHEDULING.weekendDays.includes(localWeekday(d.dayStart, tz)));
    if (weekdays.length) days = weekdays;
  }
  return { who: lead.id, days };
}

/**
 * One person's BEST starts for the stars and the suggestion on the full
 * calendar. A day with one BEST time also gets the later (or earlier) time the
 * short list shows, when both fit: a star on 10am alone steered people off the
 * 4pm that makes a second booking possible (Elijah, December 24).
 */
export function starTimes(member: PickerMember, o: { extra: (ms: number) => number; travelGapMin?: number; durationMin?: number; timeZone?: string }): number[] {
  const tz = o.timeZone ?? "America/New_York";
  const free = new Set(member.starts);
  const best = (member.best ?? []).filter((ms) => free.has(ms));
  if (!o.durationMin) return best;
  const out = [...best];
  for (const ms of best) {
    const day = localDayStart(ms, tz);
    if (best.some((b) => b !== ms && localDayStart(b, tz) === day)) continue;
    topTimes(member.starts.filter((s) => localDayStart(s, tz) === day), o.extra, { best: [ms], busy: member.busy, travelGapMin: o.travelGapMin, durationMin: o.durationMin, timeZone: tz })
      .filter((t) => Math.abs(t - ms) >= roomMs(o.durationMin!, o.travelGapMin)).forEach((t) => out.push(t));
  }
  return out;
}

/** The rest of a day behind "More times": on the hour, or the half hour when the hour is taken. */
export function moreTimes(starts: number[], shown: number[]): number[] {
  const seen = new Set<number>();
  return [...starts].sort((a, b) => a - b).filter((ms) => {
    const hour = Math.floor(ms / 3_600_000);
    if (shown.includes(ms) || seen.has(hour)) return false;
    seen.add(hour);
    return true;
  });
}

/**
 * What to offer when the chosen start has just been taken: the time closest
 * to it that day, else the next one after it, else the first there is.
 */
export function nextOpening(days: PickerDay[], lostMs: number): number | null {
  const day = days.find((d) => d.dayStart === localDayStart(lostMs, "America/New_York"));
  const near = [...(day?.times ?? [])].sort((a, b) => Math.abs(a - lostMs) - Math.abs(b - lostMs))[0];
  if (near) return near;
  const all = days.flatMap((d) => d.times).sort((a, b) => a - b);
  return all.find((ms) => ms > lostMs) ?? all[0] ?? null;
}
