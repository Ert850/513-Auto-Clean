/**
 * The time step's first question: a day, then Morning, Afternoon or Evening
 * (owner, December 22). Pure: every detailer's free starts in, days out.
 *
 * Only the first detailer's openings are offered here (Kris: "Priority: 1" on
 * his availability calendar). A part of the day they can't take is grayed,
 * even when another detailer is free then; "See more times" shows the rest.
 * Whatever part is tapped stands for one real start that fits the job, the
 * drive and the notice, because it comes from computeSlots.
 */
import { localMinutesOfDay } from "./slots.js";
import { localDayStart, localWeekday } from "../time/zone.js";
import { SCHEDULING } from "./scheduling.js";
import { DEFAULT_RULES } from "../pricing/rules.js";

export type PartId = "morning" | "afternoon" | "evening";

export interface DayPart { id: PartId; label: string; hours: string; fromMin: number; toMin: number }

/** Evening starts where the late fee does, so one line divides both. */
const EVENING = DEFAULT_RULES.surcharge.lateFromMinutes;
const NOON = 12 * 60;
export const DAY_PARTS: DayPart[] = [
  { id: "morning", label: "Morning", hours: "Before 12pm", fromMin: 0, toMin: NOON },
  { id: "afternoon", label: "Afternoon", hours: "12 to " + (EVENING / 60 - 12) + "pm", fromMin: NOON, toMin: EVENING },
  { id: "evening", label: "Evening", hours: EVENING / 60 - 12 + "pm or later", fromMin: EVENING, toMin: 24 * 60 },
];

export function partOf(ms: number): PartId {
  const m = localMinutesOfDay(ms);
  return DAY_PARTS.find((p) => m >= p.fromMin && m < p.toMin)!.id;
}

export interface PickerDay {
  dayStart: number;
  /** The start each part stands for, or null when it is grayed. */
  parts: Record<PartId, number | null>;
}

export interface PickerInput {
  /** Each detailer's free starts, first choice first (priority order). */
  members: { id: string; starts: number[] }[];
  /** What a start adds to the price, in any one unit. The lowest wins, then the earliest. */
  extra: (ms: number) => number;
  ownerId?: string;
  timeZone?: string;
}

/**
 * The days to show. They are the first detailer's who has any opening, so a
 * job only the owner can do still gets the short picker. On the owner's own
 * days, Friday to Sunday (SCHEDULING.weekendDays) wait behind "See more
 * times", unless they are all there is (paint correction runs on weekends).
 */
export function pickerDays(input: PickerInput): { who: string | null; days: PickerDay[] } {
  const tz = input.timeZone ?? "America/New_York";
  const lead = input.members.find((m) => m.starts.length);
  if (!lead) return { who: null, days: [] };
  const byDay = new Map<number, PickerDay>();
  for (const ms of [...lead.starts].sort((a, b) => a - b)) {
    const dayStart = localDayStart(ms, tz);
    let day = byDay.get(dayStart);
    if (!day) byDay.set(dayStart, (day = { dayStart, parts: { morning: null, afternoon: null, evening: null } }));
    const id = partOf(ms);
    const held = day.parts[id];
    if (held === null || input.extra(ms) < input.extra(held)) day.parts[id] = ms;
  }
  let days = [...byDay.values()];
  if (lead.id === (input.ownerId ?? "owner")) {
    const weekdays = days.filter((d) => !SCHEDULING.weekendDays.includes(localWeekday(d.dayStart, tz)));
    if (weekdays.length) days = weekdays;
  }
  return { who: lead.id, days };
}

/**
 * What to offer when the chosen start has just been taken: the same part of
 * the same day, else the next part start after it, else the first there is.
 */
export function nextOpening(days: PickerDay[], lostMs: number): number | null {
  const same = days.find((d) => d.dayStart === localDayStart(lostMs, "America/New_York"))?.parts[partOf(lostMs)];
  if (same) return same;
  const all = days.flatMap((d) => Object.values(d.parts)).filter((ms): ms is number => ms !== null).sort((a, b) => a - b);
  return all.find((ms) => ms > lostMs) ?? all[0] ?? null;
}
