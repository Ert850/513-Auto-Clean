/**
 * The rate off a second vehicle booked from the Done screen (owner, December
 * 21), decided here and never by the request: the request says which booking
 * it follows, not what that is worth.
 *
 *   ok       the first booking is on a bookings calendar, and this is the one
 *            discounted booking it earns.
 *   check    the calendar or the store could not be read. The customer keeps
 *            the price they were shown, and Elijah's email says to check it.
 *   refused  no such booking, or its discount is already used. Nothing is
 *            booked at another price without the customer seeing it first
 *            (send-confirmation answers 409).
 *
 * One first booking earns one discount: `first/<its key>` holds the key of
 * the booking that took it, written only if new, so two at once can't both
 * have it, and a retry of the same booking keeps it. `second/<key>` marks a
 * discounted booking, which earns none itself.
 */
import { DEFAULT_RULES, cincinnatiDay, parseDetailers } from "./_pricing.mjs";
import { inTime } from "./_detailers.mjs";
import { findBookingEvent, gcalConfigured } from "./_gcal.mjs";
import { lambdaStore } from "./_store.mjs";

const STORE = "linked-vehicle";
const KEY = /^[A-Za-z0-9_-]{8,80}$/;

/** As the form shows it (linkedBp in js/funnel.js): no time yet is the other-day rate. */
function rate(slot, firstMs) {
  return slot && cincinnatiDay(firstMs) === cincinnatiDay(slot)
    ? DEFAULT_RULES.linkedVehicleSameDayBp
    : DEFAULT_RULES.linkedVehicleOtherDayBp;
}

/** The first booking's start, null when it is on no calendar; throws when that can't be known. */
async function firstStart(link, env) {
  const { crew } = parseDetailers(env.DETAILERS);
  const calendars = [...new Set(["", ...crew.filter((d) => !d.owner).map((d) => d.bookingsCalendarId).filter(Boolean)])];
  const looked = await Promise.allSettled(calendars.map((calendarId) =>
    inTime(findBookingEvent({ key: link.key, calendarId, aroundMs: link.slot }))));
  const ev = looked.find((r) => r.status === "fulfilled" && r.value)?.value;
  if (ev) return Date.parse(ev.start?.dateTime ?? ev.start?.date ?? "");
  const failed = looked.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return null;
}

async function takeTurn(store, first, second, claim) {
  if (await store.get(`second/${first}`)) return false;
  if (claim) {
    const { modified } = await store.set(`first/${first}`, second, { onlyIfNew: true });
    if (modified) {
      await store.set(`second/${second}`, first);
      return true;
    }
  }
  const holder = await store.get(`first/${first}`);
  return holder === second || (!claim && !holder);
}

/**
 * { bp, state } for this booking. `key` is its own booking key. `claim` takes
 * the discount for it; the payment functions only look.
 */
export async function linkedVehicle(cart, { event, key, kind, claim = false }, env = process.env) {
  const link = cart?.linkedBooking;
  // Help me decide has no price to take anything off.
  if (!link?.key || kind === "advice") return { bp: 0, state: "none" };
  if (!KEY.test(String(key)) || link.key === key) return { bp: 0, state: "refused" };
  const shown = rate(cart.slot, link.slot);
  try {
    if (!gcalConfigured()) throw new Error("no calendar access");
    const start = await firstStart(link, env);
    if (start === null) return { bp: 0, state: "refused" };
    if (!(await inTime(takeTurn(lambdaStore(STORE, event), link.key, key, claim)))) return { bp: 0, state: "refused" };
    // Moved to another day since: the customer keeps the price shown, and Elijah is told.
    return { bp: shown, state: rate(cart.slot, start) === shown ? "ok" : "check" };
  } catch (err) {
    console.error("[linked] unchecked", String(err?.message || err).slice(0, 120));
    return { bp: shown, state: "check" };
  }
}

/** The time went to someone else, so nothing was booked: the discount is free again. Never throws. */
export async function releaseLinked(cart, { event, key }) {
  const first = cart?.linkedBooking?.key;
  if (!first) return;
  try {
    const store = lambdaStore(STORE, event);
    await inTime((async () => {
      if ((await store.get(`first/${first}`)) !== key) return;
      await store.delete(`first/${first}`);
      await store.delete(`second/${key}`);
    })());
  } catch (err) {
    console.error("[linked] release failed", String(err?.message || err).slice(0, 120));
  }
}
