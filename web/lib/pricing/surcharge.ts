import type { BookingWindowRules, SurchargeRules } from "./rules.js";
import { localDayStart, localWeekday } from "../time/zone.js";
import { SCHEDULING } from "../availability/scheduling.js";

export interface SurchargeContext {
  /**
   * Minutes past local midnight at which the job is scheduled to START.
   * Not when it ends. 7:30 AM = 450, 6:01 PM = 1081.
   */
  startMinutesLocal: number;
  /** Customer opted into Priority Booking to reach a slot inside the lead window. */
  priorityBooking: boolean;
  /**
   * No early or late fee for this start, because the detailer taking it works
   * those hours anyway (DETAILERS `noFeeStarts`, e.g. Kris at 6 to 7pm). The
   * rush fee still applies: that one is about notice, not the hour.
   */
  timeOfDayWaived?: boolean;
  /**
   * The fee the detailer's own calendar sets for this start (owner, November
   * 10, "fee standard B"): the OPEN block it starts in says it, "OPEN" for
   * standard price, "OPEN +20%" or "OPEN +35%" for more. When set, it
   * replaces the clock rule; null or absent, the clock rule stands.
   */
  blockFeeBp?: number | null;
  /** A start on one of config/scheduling.json weekendDays (isWeekendStart). */
  weekend?: boolean;
}

/** Does the Friday to Sunday fee look at this start? Paint correction only starts on weekends, so it is left out. */
export function isWeekendStart(slotMs: number, correction: boolean): boolean {
  return !correction && SCHEDULING.weekendDays.includes(localWeekday(slotMs, "America/New_York"));
}

/** Convenience for building a context from a wall clock. */
export function minutesOfDay(hour: number, minute = 0): number {
  return hour * 60 + minute;
}

export interface SurchargeBreakdown {
  timeOfDayBp: number;
  priorityBp: number;
  /** Sum of the two, after the cap. This is what actually gets charged. */
  appliedBp: number;
  /** True when the cap bit, i.e. both surcharges fired but only one is charged. */
  capped: boolean;
}

/**
 * Premium pricing. Two independent +20% surcharges, but the cap equals a
 * single surcharge, so they never compound: a 7am-tomorrow booking pays one
 * flat 20%, not 40%.
 *
 * IMPORTANT: judged on the START time only. A 4pm job that runs until 8pm is
 * not an evening job. Elijah was explicit about this.
 *
 * Morning is exclusive, evening is inclusive: 09:59 is premium and 10:00 is
 * not, while 18:00 itself IS premium.
 */
export function computeSurcharge(ctx: SurchargeContext, r: SurchargeRules): SurchargeBreakdown {
  const isEarlyOrLate =
    !ctx.timeOfDayWaived &&
    (ctx.startMinutesLocal < r.earlyBeforeMinutes || ctx.startMinutesLocal >= r.lateFromMinutes);

  const fromCalendar = typeof ctx.blockFeeBp === "number" && ctx.blockFeeBp >= 0;
  const timeOfDayBp = fromCalendar ? ctx.blockFeeBp! : isEarlyOrLate ? r.timeOfDayBp : 0;
  const priorityBp = ctx.priorityBooking ? r.priorityBp : 0;
  const uncapped = timeOfDayBp + priorityBp;
  // Both together are capped at 30% as before; a block that alone asks for
  // more than that keeps its own figure, and the rush adds nothing to it.
  const cap = Math.max(r.maxTotalBp, timeOfDayBp, priorityBp);
  const appliedBp = Math.min(uncapped, cap);

  return { timeOfDayBp, priorityBp, appliedBp, capped: uncapped > cap };
}

/**
 * Apply a basis-point surcharge to a cent amount.
 *
 * The base is service + add-ons ONLY. The travel fee is deliberately excluded:
 * it is cost recovery, and marking it up 20% is not defensible to a customer
 * who asks why. See quote.ts for where this sits in the order of operations.
 */
export function applySurchargeCents(baseCents: number, appliedBp: number): number {
  return Math.round((baseCents * appliedBp) / 10_000);
}

/**
 * What the time adds to the bill. The Friday to Sunday fee and the early or
 * late fee never stack: it is priced both ways and the customer pays the
 * larger. The rush fee is about notice, so it is in both.
 */
export function surchargeCharge(
  baseCents: number, ctx: SurchargeContext, r: SurchargeRules,
): { cents: number; weekend: boolean; bd: SurchargeBreakdown } {
  const bd = computeSurcharge(ctx, r);
  const cents = applySurchargeCents(baseCents, bd.appliedBp);
  if (!ctx.weekend || !r.weekendCents || baseCents <= 0) return { cents, weekend: false, bd };
  const withWeekend = applySurchargeCents(baseCents, bd.priorityBp) + r.weekendCents;
  return withWeekend > cents ? { cents: withWeekend, weekend: true, bd } : { cents, weekend: false, bd };
}

/**
 * The earliest date a customer may book WITHOUT Priority Booking.
 *
 * Date-based, not a rolling 24h clock: on Monday the answer is Thursday, and
 * the moment it ticks over to Tuesday it becomes Friday. `today` must already
 * be a local-midnight date in America/New_York.
 */
export function earliestBookableDate(today: Date, r: BookingWindowRules): Date {
  const d = new Date(today.getTime());
  d.setDate(d.getDate() + r.minLeadDays);
  return d;
}

/**
 * Does this date need Priority Booking to be reachable?
 * Both arguments must be local-midnight dates.
 */
export function requiresPriorityBooking(
  slotDate: Date,
  today: Date,
  r: BookingWindowRules,
): boolean {
  return slotDate.getTime() < earliestBookableDate(today, r).getTime();
}

/**
 * The same question, answered from epoch milliseconds in a named zone.
 *
 * This is the one the SERVER uses. The browser used to send a `priority`
 * boolean and the server believed it, which meant editing one word in the
 * request removed a 20% surcharge. Now both sides derive it from the slot
 * and the calendar day in Cincinnati, and nothing the browser sends can
 * change the answer.
 */
export function slotNeedsPriority(
  slotMs: number,
  nowMs: number,
  r: BookingWindowRules,
  timeZone = "America/New_York",
): boolean {
  if (!Number.isFinite(slotMs) || !Number.isFinite(nowMs)) return false;
  // Whole local days, so a DST day that is 23 or 25 hours long still counts
  // as exactly one day.
  const dayIndex = (ms: number) => Math.round(localDayStart(ms, timeZone) / 86_400_000);
  return dayIndex(slotMs) < dayIndex(nowMs) + r.minLeadDays;
}
