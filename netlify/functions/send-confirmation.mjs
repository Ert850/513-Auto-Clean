import { priceFromWire, validateWire, findPackage, findAddon, vehicleSize, isLive, ADVICE_HOLD_MIN, adviceMinutes, adviceNext, STAIN_VISIT, STAIN_FEES, stainNext, stainEstimate, ARRIVAL_WINDOW_MIN, businessPhone, multiDayEvents, LONG_JOB_STARTS, CORRECTION_RULES, wireNeeds, SCHEDULING, parseDetailers } from "./_pricing.mjs";

/** Inside this, a booking is a request until a detailer accepts it (config/scheduling.json). */
const SHORT_NOTICE_MS = SCHEDULING.shortNoticeHours * 3_600_000;
/** The drive allowed for when it could not be measured, as the booking form allows. */
const DRIVE_FALLBACK_MIN = SCHEDULING.driveFallbackMinutes;
import { blockFeeFor, crewFor, detailerFor, homeFor, inTime, slotStatus, timeFeeWaived } from "./_detailers.mjs";
import { markBooked } from "./_followup.mjs";
import { bookedCalendarId, createBookingEvent, findBookingEvent, gcalAuthMode, gcalConfigured, gcalRequest } from "./_gcal.mjs";
import { MASTER_CALENDAR, copyBookingToMaster, masterCalendarId, mwarn } from "./_mastercal.mjs";
import { isTestHost, lambdaStore, siteEnv } from "./_store.mjs";
import { FEED_STORE, GHL_TIMEOUT_MS, allowed, bookingNote, feedGhl, feedNew, ghlOn, leadNote } from "./_ghl.mjs";
import { addressLine, measureRoundTrip, measuredOneWayMinutes } from "./_routes.mjs";
import { limited } from "./_ratelimit.mjs";
import { verifyTurnstile } from "./_turnstile.mjs";

/**
 * The email the customer gets, and the one Elijah gets.
 *
 * Until this existed the customer got NOTHING. They filled in nine screens,
 * agreed to terms, handed over a phone number, pressed the button and were
 * shown a page that said we would be in touch. The only email in the whole
 * system went to Elijah, through Web3Forms. Every other business they book
 * anything with sends a confirmation, so its absence reads as "did that
 * actually work".
 *
 * THE NUMBERS ARE REPRICED HERE, not taken from the request. The browser
 * sends ids; validateWire checks each one against the catalog and
 * priceFromWire recomputes with the same engine the unit tests cover. So the
 * receipt in the customer's inbox is the server's arithmetic, and it agrees
 * with the Stripe intent by construction rather than by luck.
 *
 * IT ALSO WRITES THE JOB ONTO THE CALENDAR, which is the thing that stops
 * the same afternoon being sold twice. Until now a booking lived in an inbox
 * and nowhere else: Elijah read the email and typed it into his calendar by
 * hand, which works until the evening he does not, and then the site offers
 * that slot to somebody else. The scheduler already treats any non-OPEN event
 * as busy, so writing the job IS closing the slot.
 *
 * FAILURE IS NEVER FATAL. No key, a Resend outage, a calendar not shared with
 * the service account: all of it comes back 200 with the detail of what did
 * and did not happen. The booking already reached Elijah through the existing
 * path, and a funnel that announces an email problem is a funnel that loses
 * the job it had already won.
 */

const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

const $ = (cents) =>
  (cents < 0 ? "-$" : "$") +
  (Math.abs(cents) / 100).toFixed(2).replace(/\.00$/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Everything that reaches the HTML goes through this. It is all user input. */
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/**
 * Free text from the browser: notes, parking, access answers.
 *
 * validateWire deliberately drops these. It is the gate that decides what a
 * booking COSTS, and free text cannot change a price, so it has no business
 * passing through it. But the calendar event and the email both want it, so
 * it is taken from the raw payload here, capped, and stripped of anything
 * that is not printable. It reaches an inbox and a calendar we own, and
 * nothing else.
 */
function text(v, max) {
  return String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .trim()
    .slice(0, max);
}

/** "Other: " and up to 60 typed characters (js/funnel.js HEARD_OTHER_MAX), on one line. */
const HEARD_MAX = 70;

const ACCESS = { yes: "yes", no: "no", unsure: "not sure" };

/** "Monday, November 16 at 10am": the booking form's clock style (review, November 13: emails said "10:00 AM"). */
export function whenLabel(slot) {
  if (!slot) return null;
  const day = new Date(slot).toLocaleDateString("en-US", {
    timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric",
  });
  return `${day} at ${clock(slot)}`;
}

/** Every start in the booking, in vehicle order: more than one only when each vehicle has its own. */
const starts = (cart) => (cart?.slot ? [cart.slot, ...(cart.laterSlots ?? [])] : []);
const soonest = (cart) => Math.min(...starts(cart));

/* ------------------------------------------------------------------ */
/* The emails                                                          */
/* ------------------------------------------------------------------ */

// The number in every email: BUSINESS_PHONE in Netlify, else today's number
// (config/business.json), the same as the pages (A2P plan T1). A bad value
// stops the build, so it cannot normally get this far.
const PHONE = (() => {
  // A bad value only fails the build if it is also in the Builds scope; in
  // the Functions scope alone it threw at load and no booking could be sent
  // (final review, November 13). Fall back to the repo number and say so.
  try {
    return businessPhone();
  } catch (e) {
    console.error("BUSINESS_PHONE", String(e).slice(0, 200));
    return businessPhone("");
  }
})();

// `preview` is the inbox preview line (the grey text under the subject). Hidden
// in the email itself; the padding stops mail apps filling the rest of the
// line with body text.
// The logo at the top of every email (Emmett's pick A, November 14): the
// bottle on its own white tile, so it stays visible when a mail app goes dark.
// From the site Netlify publishes (URL is set by Netlify), else the domain.
const LOGO = `${(process.env.URL || "https://513autoclean.com").replace(/\/$/, "")}/images/email-logo.png`;

export const SHELL = (title, inner, preview = "") => `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f5f2;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#14171d">
${preview ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:transparent">${esc(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>` : ""}
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px;border-collapse:collapse"><tr>
<td style="width:40px;height:40px;padding:0;vertical-align:middle"><img src="${LOGO}" width="40" height="40" alt="513 Auto Clean logo" style="display:block;width:40px;height:40px;border:1px solid #e2e4df;border-radius:9px;background:#ffffff"></td>
<td style="padding:0 0 0 10px;vertical-align:middle;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#c41414">513 Auto Clean</td>
</tr></table>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.2">${title}</h1>
${inner}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e2e4df;font-size:13px;color:#5a6069">
Questions, or need to change something? Please text or call
<a href="sms:${PHONE.e164}" style="color:#c41414;font-weight:700">${PHONE.display}</a>. We are always happy to help.
</p>
</div></body></html>`;

function receiptRows(priced) {
  if (!priced?.lines?.length) return "";
  // Travel is always its own row with its exact price (Elijah, November 13).
  // A drive inside the free minutes is $0, which the quote leaves out as a
  // line, so the email used to say travel would be "added when we confirm"
  // under a total that was already final.
  // Only a measured drive is shown as Free: a ZIP band estimate (a request
  // with no address yet) can still change once the drive is measured.
  const lines = [...priced.lines];
  const hasTravel = lines.some((l) => /travel/i.test(l.label));
  const travelKnown = hasTravel || priced.travelSource === "routes";
  if (travelKnown && !hasTravel) {
    const at = lines.findIndex((l) => /sales tax/i.test(l.label));
    lines.splice(at < 0 ? lines.length : at, 0, { label: "Travel", amountCents: 0, free: true });
  }
  const rows = lines
    .map(
      (l) =>
        `<tr><td style="padding:6px 0;color:#5a6069">${esc(l.label)}</td>` +
        `<td style="padding:6px 0;text-align:right;white-space:nowrap">${l.free ? "Free" : $(l.amountCents)}</td></tr>`,
    )
    .join("");
  return `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0">
${rows}
<tr><td style="padding:10px 0 0;border-top:1px solid #e2e4df;font-weight:800">Total</td>
<td style="padding:10px 0 0;border-top:1px solid #e2e4df;text-align:right;font-weight:800">${$(priced.totalCents)}</td></tr>
</table>
${travelKnown ? "" : `<p style="margin:0;font-size:13px;color:#5a6069">Travel is worked out from your address and added when we confirm.</p>`}`;
}

/** The stain visit on this cart, or null: its range, its answers and the interior with it. */
function stainOf(cart) {
  const v = cart?.vehicles?.[0];
  const e = v?.stain ? stainEstimate(v) : null;
  return e && {
    ...e,
    range: e.flat ? `${$(e.lowCents)} flat` : e.custom ? `from ${$(e.lowCents)}` : `${$(e.lowCents)} to ${$(e.highCents)}`,
    next: stainNext(e, PHONE.display),
    toConfirm: e.flat ? "" : " to confirm",
    asked: e.flat ? e.type : `${e.type ? `${e.type}, ` : ""}${STAIN_VISIT.spots.find((s) => s.id === v.stain.spots).label}${v.stain.severe ? ", mold or severe (or not sure)" : ", no mold, not severe"}`,
    interiorLine: e.interior ? `${e.interior.name}, ${STAIN_VISIT.interiorOffPercent}% off: ${$(e.interior.priceCents)} (was ${$(e.interior.listCents)})` : "",
  };
}

/** "10am", "10:30am", in Cincinnati time: the booking form's style. */
function clock(ms) {
  return new Date(ms)
    .toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })
    .replace(":00", "").replace(" AM", "am").replace(" PM", "pm");
}

/** "About 2 hours", "About 4.5 hours", to the half hour; "…, over 2 days" for a multi-day job. */
export function durationText(minutes, days = 1) {
  const h = Math.max(0.5, Math.round(minutes / 30) / 2);
  return `About ${h} hour${h === 1 ? "" : "s"}${days > 1 ? `, over ${days} days` : ""}`;
}

/**
 * The days a booked job runs over: the same plan the calendar events are
 * written from (null for one day). The measured drive, else the fallback
 * (travelAllowanceMin), and the correction start times.
 */
function planDays({ cart, kind, minutes, measuredMin }) {
  // A time each: every visit is a day's work or less.
  if (kind !== "booking" || !cart?.slot || cart.laterSlots?.length) return null;
  const corr = (cart.vehicles ?? []).some((v) => v.correction);
  return multiDayEvents({
    slotMs: cart.slot,
    serviceMinutes: minutes,
    travelMin: Number.isFinite(measuredMin) ? measuredMin : DRIVE_FALLBACK_MIN,
    preferredStartsMin: corr ? CORRECTION_RULES.allowedStartsMin : LONG_JOB_STARTS,
  });
}

export function customerEmail({ contact, when, priced, kind, slot, cart, detailer, measured, textsOk, flex, asked, calendarOk = true, unchecked = false }) {
  const name = esc(String(contact.name || "").split(" ")[0] || "there");

  if (kind === "inquiry" || !when) {
    return {
      subject: "We have your request, 513 Auto Clean",
      html: SHELL(
        `Thanks ${name}, we have your request`,
        `${asked ? `<p style="margin:0 0 14px">You asked for ${esc(asked)}.</p>` : ""}<p style="margin:0 0 14px">${
          flex
            ? "We confirm the day with you, usually within a few hours, and let you know the start time by the evening before."
            : "We will come back with a time that works, usually within a few hours."
        }</p>
<p style="margin:0 0 14px"><strong>Nothing is booked and nothing is charged until you say yes to it.</strong></p>
${receiptRows(priced)}`,
      ),
    };
  }

  /*
   * CONFIRMED MEANS CONFIRMED.
   *
   * The time was taken off a live calendar and a job has been written back
   * onto it, so the slot is gone for everybody else. Telling that customer
   * we will "come back to confirm" makes them sit waiting for an email that
   * is never coming, and some of them will book somebody else instead.
   *
   * The one honest exception is a booking made inside a day of the
   * appointment. The calendar says the hour is free, and it is, but nobody
   * may have looked at a phone between the booking and the van needing to
   * leave. That gets a line saying so rather than a blanket hedge on every
   * booking.
   */
  const later = cart?.laterSlots ?? [];
  const soon = slot !== null && Math.min(slot, ...later) - Date.now() < SHORT_NOTICE_MS;
  // Short notice is a request until a detailer accepts it, as the booking
  // form says (owner, November 10; session audit, November 11: this email
  // used to tell the same customer it was "confirmed and booked in").
  // And only when the calendar write worked: a failed write leaves the time
  // sellable, so it is a request until Elijah puts it on by hand (final
  // review, November 13: it said "booked in" with nothing on the calendar).
  // Nor when the time could not be checked again just before it was written
  // (calendar fix 1, November 14): it is held, but Elijah makes sure first.
  const confirmed = isLive("liveCalendar") && !soon && calendarOk && !unchecked;

  /*
   * A HELD TIME WITH NO PRICE ON IT.
   *
   * They pressed "help me decide", so the appointment is real and the
   * package is not. The time comes first, then what happens on the day
   * (adviceNext, the same words the booking form shows).
   *
   * There is no receipt, because priced.lines is empty, and receiptRows()
   * already returns nothing for that. A total of $0.00 would be worse than
   * no total at all.
   */
  const advice = kind === "advice";

  const stain = stainOf(cart);

  const opening = advice
    ? (confirmed ? "" : `<p style="margin:0 0 14px">We will confirm the time with you as fast as we can. Treat it as requested until you hear back.</p>`) +
      (stain
        ? `<p style="margin:0 0 14px"><strong>Your stain work${stain.type ? ` (${esc(stain.type)})` : ""}: ${stain.range}.</strong> ${esc(stain.next)} Reply to this email with a photo or two${textsOk ? ", or text them to us" : ""}.</p>` +
          (stain.interiorLine ? `<p style="margin:0 0 14px">${esc(stain.interiorLine)}</p>` : "") +
          `<p style="margin:0 0 14px;font-size:14px;color:#5a6069">${STAIN_FEES}</p>`
        : `<p style="margin:0 0 14px">${adviceNext({ measured: priced?.travelSource === "routes", travelCents: priced?.travelCents })}</p>`)
    : confirmed
      ? `<p style="margin:0 0 14px">Thank you for your trust and support. We hope you're as excited as we are!</p>`
      : `<p style="margin:0 0 14px">We will confirm this with you shortly, usually within a few hours. Treat the time as requested until you hear back.</p>`;

  // Elijah's layout (November 13): arrival time, how long, then the window
  // we arrive in, from the detailer's own window (DETAILERS arrivalWindow).
  const label = (t) => `<p style="margin:0 0 6px;font-size:13px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#5a6069">${t}</p>`;
  const minutes = priced?.serviceDurationMin || 0;
  const days = advice ? null : planDays({ cart, kind, minutes, measuredMin: measured });
  const windowMin = detailer?.arrivalWindowMin ?? ARRIVAL_WINDOW_MIN;
  const between = (ms) => windowMin > 0 ? `between ${clock(ms)} and ${clock(ms + windowMin * 60_000)}` : `at ${clock(ms)}`;
  const arrival = slot === null
    ? ""
    : `We ${confirmed ? "will" : "would"} arrive ${[slot, ...later].map((ms, i) => between(ms) + (later.length ? ` for vehicle ${i + 1}` : "")).join(", and ")}.`;

  const shortNotice = soon && !advice
    ? `<p style="margin:0 0 14px;padding:10px 12px;background:#fdf3e3;border-radius:8px;font-size:14px">` +
      `This is short notice, so it is a request until a detailer accepts it. We will reply as fast as ` +
      `we can, and nothing is charged either way.</p>`
    : "";

  return {
    subject: advice
      // A stain visit is confirmed like any booking; only its price can still move (Elijah, December 22).
      ? confirmed ? `${stain ? "Confirmed: your stain visit on" : "Your time is held for"} ${when}` : `We have your request for ${when}`
      : soon
        ? `We have your short-notice request for ${when}`
        : confirmed
          ? `Confirmed: your detail on ${when}`
          : `We have your booking for ${when}`,
    html: SHELL(
      advice
        ? confirmed ? `Thanks ${name}, ${stain ? "you're fully confirmed for your stain visit with 513 Auto Clean." : "your time is held"}` : `Thanks ${name}, we have your request`
        : soon
          ? `Thanks ${name}, we have your request`
          : confirmed
            ? `Thanks ${name}, you're fully confirmed for your detail with 513 Auto Clean.`
            : `Thanks ${name}, we have your booking`,
      `${opening}${shortNotice}${label("Arrival time")}
<p style="margin:0 0 16px;font-size:18px;font-weight:700">${esc(when)}</p>
${advice ? "" : `${label("Duration")}
<p style="margin:0 0 16px;font-size:18px;font-weight:700">${durationText(minutes, days?.length ?? 1)}${later.length ? `, over ${later.length + 1} visits` : ""}</p>`}
<p style="margin:0 0 14px">${arrival} ${textsOk ? "We will text you an ETA before we set off." : "If anything changes we will call or email you."}</p>
${stain ? "" : receiptRows(priced)}`,
    ),
  };
}

/**
 * The days and parts of the day a request asked for, from the raw cart (the
 * pricing check does not carry them), or "" (validation, November 11: the
 * owner's email said only "not selected", so nobody could reply with a time).
 */
export function askedFor(prefer) {
  if (!prefer || typeof prefer !== "object") return "";
  const days = (Array.isArray(prefer.days) ? prefer.days : [])
    // The booking form writes days unpadded ("2026-12-3"); \d{2} dropped every
    // single-digit month or day from the email (final review, November 13).
    .filter((d) => /^\d{4}-\d{1,2}-\d{1,2}$/.test(String(d))).slice(0, 14)
    .map((d) => {
      const [y, m, day] = String(d).split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, day, 12)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
    });
  const parts = (Array.isArray(prefer.parts) ? prefer.parts : [])
    .map((x) => String(x).replace(/[^a-z -]/gi, "").slice(0, 20)).filter(Boolean).slice(0, 4);
  if (!days.length && !parts.length) return "";
  return [days.join(", "), prefer.flex === true ? "any start that day" : parts.join(", ")].filter(Boolean).join("; ");
}

// extras: where they came from and which A/B test versions they saw. Tests are
// counted from these emails (docs/AB-TESTING.md), and a booking that never
// reached the calendar has no event to read them from (validation cycle 2).
export function ownerEmail({ contact, when, priced, kind, cart, detailer, asked, notes, consent = {}, calendarFail = "", unchecked = "", extras = {}, dropped = [] }) {
  const a = cart?.address ?? {};
  const where = [a.line1, a.city, a.region, a.zip].filter(Boolean).join(", ");
  const soon = kind === "booking" && cart?.slot && soonest(cart) - Date.now() < SHORT_NOTICE_MS;
  const stain = stainOf(cart);
  return {
    subject:
      // "HELP ME DECIDE" first, because it is the one that needs something
      // from him before the day rather than just turning up.
      `${calendarFail ? "NOT ON THE CALENDAR, " : unchecked ? "CHECK THE TIME, " : dropped.length ? "CHECK THE PRICE, " : ""}${stain ? "STAIN VISIT" : kind === "advice" ? "HELP ME DECIDE" : kind === "inquiry" ? "REQUEST" : soon ? "SHORT NOTICE REQUEST" : "BOOKING"}, ${contact.name}, ` +
      `${stain ? `${stain.range}${stain.toConfirm}` : kind === "advice" ? "no package yet" : $(priced?.totalCents ?? 0)}${when ? `, ${when}` : ""}`,
    // Elijah's inbox preview (November 13): price, job, date and time, place.
    html: ((title, inner) => SHELL(title, inner, [
      stain ? `Stain visit, ${stain.range}` : kind === "advice" ? "Help me decide" : $(priced?.totalCents ?? 0),
      jobNames(cart).join(" + ") ||
        (stain ? "stain work only" : kind === "advice" ? "package to work out" : ""),
      when || (asked ? `asked for ${asked}` : "no time yet"),
      [a.city, a.zip].filter(Boolean).join(" "),
    ].filter(Boolean).join(" · ")))(
      stain ? stain.flat ? "Stain visit" : "Stain visit, price to confirm" : kind === "advice"
        ? cart?.slot ? "Time held, package to work out" : "Help me decide, no time yet"
        : kind === "inquiry" ? "New request" : soon ? "Short-notice request, not confirmed until you accept it" : "New booking",
      (calendarFail
        ? `<p style="margin:0 0 14px;padding:10px 12px;background:#fdecea;border-left:3px solid #c62828;color:#7f1d1d"><strong>NOT ON THE CALENDAR</strong>${/^this time is already taken/.test(calendarFail) ? `: ${esc(calendarFail)}.` : `(${esc(calendarFail)}). The time is still open to other customers: add it by hand now.`}</p>`
        : "") +
      (dropped.length
        ? `<p style="margin:0 0 14px;padding:10px 12px;background:#fdf3e3;border-left:3px solid #f0a93f"><strong>CHECK THE PRICE:</strong> vehicle ${dropped.join(" and ")} had nothing chosen, so ${dropped.length > 1 ? "they were" : "it was"} left out of this booking. Their screen may have shown a lower multi-vehicle price; the total here is the real one. Confirm it with them.</p>`
        : "") +
      (unchecked
        ? `<p style="margin:0 0 14px;padding:10px 12px;background:#fdf3e3;border-left:3px solid #f0a93f"><strong>CHECK THIS TIME:</strong> ${esc(unchecked)}. It is on the calendar. Make sure nothing else is booked then, and confirm it with them: their email says we will confirm.</p>`
        : "") +
      `<table style="width:100%;font-size:14px;border-collapse:collapse">
<tr><td style="padding:4px 0;color:#5a6069;width:90px">Who</td><td style="padding:4px 0">${esc(contact.name)}<br>${esc(contact.phone)}${contact.email ? `<br>${esc(contact.email)}` : ""}</td></tr>
<tr><td style="padding:4px 0;color:#5a6069">When</td><td style="padding:4px 0">${esc(when || (asked ? `asked for ${asked}` : "not selected, they asked us to come back with a time"))}</td></tr>
<tr><td style="padding:4px 0;color:#5a6069">Where</td><td style="padding:4px 0">${esc(where || "not given")}</td></tr>
${detailer ? `<tr><td style="padding:4px 0;color:#5a6069">Detailer</td><td style="padding:4px 0">${esc(detailer.name)}</td></tr>` : ""}
<tr><td style="padding:4px 0;color:#5a6069">SMS consent</td><td style="padding:4px 0">${consent.sms === true ? "yes" : "no"}</td></tr>
<tr><td style="padding:4px 0;color:#5a6069">Marketing</td><td style="padding:4px 0">${consent.marketing === true ? "yes" : "no"}</td></tr>
${extras.source ? `<tr><td style="padding:4px 0;color:#5a6069">Source</td><td style="padding:4px 0">${esc(extras.source)}</td></tr>` : ""}
${extras.heard ? `<tr><td style="padding:4px 0;color:#5a6069">Heard about us</td><td style="padding:4px 0">${esc(extras.heard)}</td></tr>` : ""}
${extras.experiments ? `<tr><td style="padding:4px 0;color:#5a6069">A/B tests</td><td style="padding:4px 0">${esc(extras.experiments)}</td></tr>` : ""}
</table>
${
  stain
    ? `<p style="margin:16px 0 0;padding:10px 12px;background:#fdf3e3;border-radius:8px;font-size:14px"><strong>They were shown ${stain.range} for the stain work</strong> (${esc(stain.asked)}). ` +
      `${stain.flat ? "That price is set." : `Never under $${STAIN_VISIT.floorDollars}. Ask for photos and send them the price before the day.`}${stain.interiorLine ? ` With it: ${esc(stain.interiorLine)}.` : ""} ${STAIN_FEES}${cart?.slot ? ` ${Math.round(adviceMinutes(cart, 0) / 60 * 10) / 10} hours are held.` : ""}</p>`
    : kind === "advice"
    ? `<p style="margin:16px 0 0;padding:10px 12px;background:#fdf3e3;border-radius:8px;font-size:14px">` +
      `<strong>They have not picked a package.</strong> ` +
      (cart?.slot
        ? `${Math.round(ADVICE_HOLD_MIN / 60)} hours are blocked on the calendar. Read what they wrote about the vehicle, and either come back with a recommendation beforehand or work it out on the driveway.`
        : `Nothing is held. Come back with a package, its price and a time from the days they asked for.`) +
      `</p>`
    : ""
}${notes ? `<p style="margin:16px 0 0;font-size:14px"><strong>What they wrote:</strong> ${esc(notes)}</p>` : ""}${stain ? "" : receiptRows(priced)}`,
    ),
  };
}

/* ------------------------------------------------------------------ */

/**
 * The job, written out the way Elijah reads it at seven in the morning.
 *
 * Everything he needs before setting off, in the order he needs it: where he
 * is going, who he is meeting, what he is doing, what he is owed, and what to
 * expect when he gets there.
 */
/*
 * Elijah's Accounting sheet reads these events every hour (JobsSync.gs, an
 * Apps Script): the TOTAL and "Sales tax" lines, the SOURCE and HEARD ABOUT
 * US blocks, the ZIP at the end of the location, and "Name:" at the start of
 * the title. jobs-sync-contract.test.ts holds his patterns; change the format
 * and that test fails, so tell him first.
 */
export function eventDescription({ contact, cart, priced, extras, payInFull, kind }) {
  const a = cart.address ?? {};
  const lines = [];

  const stain = stainOf(cart);
  if (kind === "advice") {
    lines.push(stain ? stain.flat ? `** STAIN VISIT. Set price, ${stain.range}. **` : "** STAIN VISIT. Price to confirm from their photos before starting. **" : "** HELP ME DECIDE. No package chosen. Price to agree before starting. **");
    lines.push("");
  }

  lines.push(`WHO  ${contact.name}  ${contact.phone}${contact.email ? `  ${contact.email}` : ""}`);
  lines.push(`WHERE  ${[a.line1, a.city, a.region, a.zip].filter(Boolean).join(", ")}`);
  lines.push("");

  for (const [i, v] of (cart.vehicles ?? []).entries()) {
    const size = v.sizeId ? vehicleSize(v.sizeId) : null;
    const pkgs = (v.packageIds ?? []).map((id) => findPackage(id)?.name).filter(Boolean);
    lines.push(
      `VEHICLE ${i + 1}${v.label ? `  ${v.label}` : ""}${size ? `  [${size.label}]` : ""}`,
    );
    if (pkgs.length) lines.push(`  ${pkgs.join(" + ")}`);
    if (v.stain) lines.push(`  + Stain work: ${stain.asked}`);
    for (const ad of v.addons ?? []) {
      const def = findAddon(ad.addonId);
      const tier = def?.tiers.find((t) => t.id === ad.tierId);
      if (def) lines.push(`  + ${def.name}${tier && def.tiers.length > 1 ? `, ${tier.label}` : ""}`);
    }
  }

  if (cart.offer) lines.push(`  Booked from an ad page. Third row: ${cart.thirdRow ? "yes" : "no"}. Time held for a large vehicle.`);

  lines.push("");
  lines.push("PRICE");
  if (stain) {
    lines.push(`  Stain work: they were shown ${stain.range}.${stain.flat ? "" : ` Never under $${STAIN_VISIT.floorDollars}.`}`);
    if (stain.interiorLine) lines.push(`  ${stain.interiorLine}`);
    lines.push(`  ${STAIN_FEES}`);
    lines.push(`  Holding ${Math.round(adviceMinutes(cart, 0) / 60 * 10) / 10} hours.`);
  } else if (kind === "advice") {
    lines.push("  Nothing priced yet. Agree it with them before starting.");
    lines.push(`  Holding ${Math.round(ADVICE_HOLD_MIN / 60)} hours.`);
  } else {
    for (const l of priced.lines ?? []) lines.push(`  ${l.label}: ${$(l.amountCents)}`);
    lines.push(`  TOTAL: ${$(priced.totalCents)}`);
    lines.push(`  ${payInFull ? "PAID IN FULL online" : "TO COLLECT on the day"}`);
    // Travel is a line above when the drive was measured (validation,
    // November 11: this said "not in the figure above" even then).
    if (!(priced.lines ?? []).some((l) => /travel/i.test(l.label))) lines.push(`  Travel: added once the drive is measured, not in the figure above`);
    lines.push(`  On site: about ${Math.round((priced.serviceDurationMin ?? 0) / 60 * 10) / 10} hours`);
  }

  lines.push("");
  lines.push("ON ARRIVAL");
  // Asked after booking now, so usually blank here: say where the answers go
  // rather than "not answered" (validation, November 11).
  if (ACCESS[extras.water]) lines.push(`  Outdoor tap: ${ACCESS[extras.water]}`);
  if (ACCESS[extras.power]) lines.push(`  Outdoor outlet: ${ACCESS[extras.power]}`);
  if (!ACCESS[extras.water] && !ACCESS[extras.power] && !extras.parking) lines.push("  Tap, outlet and parking: asked after booking; any answers reach the owner by email (BOOKING FOLLOW-UP).");
  if (extras.parking) lines.push(`  Parking: ${extras.parking}`);
  if (extras.notes) lines.push(`  Notes: ${extras.notes}`);
  if (extras.locationNote) lines.push(`  ** NEEDS A LOCATION SORTED ** ${extras.locationNote}`);
  if (extras.source) lines.push("", "SOURCE", `  ${extras.source}`);
  if (extras.experiments) lines.push("", "A/B TESTS", `  ${extras.experiments}`);
  if (extras.heard) lines.push("", "HEARD ABOUT US", `  ${extras.heard}`);

  return lines.join("\n");
}

/** What was booked, by name. A vehicle in for glass alone has no package, so its extras name it. */
function jobNames(cart) {
  return (cart?.vehicles ?? []).flatMap((v) => (v.packageIds?.length
    ? v.packageIds.map((id) => findPackage(id)?.name)
    : (v.addons ?? []).map((a) => findAddon(a.addonId)?.name))).filter(Boolean);
}

/** The event title (read by JobsSync too: "Kris:" names the detailer). */
export function eventTitle({ kind, slotMs, nowMs, detailer, names, contactName }) {
  return (kind === "booking" && slotMs - nowMs < SHORT_NOTICE_MS ? "SHORT NOTICE, accept or decline: " : "") +
    (detailer ? `${detailer.name}: ` : "") + (kind === "advice" && !names.includes("Stain visit")
    ? `HELP ME DECIDE, ${contactName}`
    : `${names.join(" + ") || "Detail"}, ${contactName}`);
}

/**
 * The events a booking writes: one for a job that fits a day, and one per
 * working day for a longer one (review, November 13: a two day job used to be
 * one event from Saturday 8am to Sunday 4am, so Sunday's real hours stayed
 * bookable). Day 1 is the booking as always, with the TOTAL and everything
 * JobsSync reads; days 2 and on are titled "Day N of M" and carry no TOTAL,
 * so the job is counted once (jobs-sync-contract.test.ts).
 */
export function bookingEvents({ contact, cart, priced, extras, payInFull, kind, detailer, nowMs, measuredMin, lates = [] }) {
  const names = [...(cart.vehicles?.[0]?.stain ? ["Stain visit"] : []), ...jobNames(cart)];
  /*
   * A "help me decide" visit has no package, so it has no duration, and
   * `?? 120` did not save it: zero is not null, so the event would have ended
   * the moment it started and Google would have refused it outright. It holds
   * the same block the customer was offered on the booking screen.
   */
  // Help me decide holds at least the advice block, even when a package came
  // with it (an older tab): the event says "Holding 4 hours" (validation pass 4).
  const minutes = kind === "advice" ? adviceMinutes(cart, priced.serviceDurationMin) : priced.serviceDurationMin || 120;
  const location = [cart.address?.line1, cart.address?.city, cart.address?.region, cart.address?.zip]
    .filter(Boolean)
    .join(", ");
  const title = eventTitle({ kind, slotMs: soonest(cart), nowMs, detailer, names, contactName: contact.name });
  const description = eventDescription({ contact, cart, priced, extras, payInFull, kind });

  // A time per vehicle: one event each, in the same "Day N of M" form as a
  // job of days, so the total is counted once (JobsSync) and My bookings
  // shows one booking.
  if (cart.laterSlots?.length) {
    const all = starts(cart), n = all.length;
    const who = detailer ? `${detailer.name}: ` : "";
    return all.map((startMs, i) => {
      const own = jobNames({ vehicles: [cart.vehicles[i]] }).join(" + ") || "Detail";
      const plan = all.map((ms, j) => `  Vehicle ${j + 1}: ${whenLabel(ms)}`).join("\n");
      return {
        summary: i === 0 ? title : `${who}Day ${i + 1} of ${n}, ${own}, ${contact.name}`,
        description: i === 0
          ? `${description}\n\nDAYS\n  Day 1 of ${n}. This job runs over ${n} separate visits, one vehicle each. This one is vehicle 1 only, and only this one carries the total.\n${plan}`
          : `Day ${i + 1} of ${n} of ${contact.name}'s booking. This visit is vehicle ${i + 1}: ${own}. The total, the contact details and the notes are on day 1.`,
        location,
        startMs,
        endMs: startMs + ((lates[i] || 0) + priced.vehicleMinutes[i]) * 60_000,
      };
    });
  }

  // The same plan the booking form showed.
  const days = planDays({ cart, kind, minutes, measuredMin });

  if (!days) {
    return [{
      // The title is what Elijah reads at a glance on a phone, so it says the
      // thing he needs to know before setting off: nobody has chosen yet.
      // A short-notice time is a request until someone accepts it, and the
      // calendar says so too (validation, November 11).
      summary: title,
      description,
      location,
      startMs: cart.slot,
      // To the planned arrival plus the work: a start late in its arrival window
      // ends that much later, and the next job is spaced from this end.
      endMs: cart.slot + ((cart.arrivalLateMin || 0) + minutes) * 60_000,
    }];
  }
  const n = days.length;
  return days.map((d, i) => i === 0
    ? {
        summary: title,
        description: `${description}\n\nDAYS\n  Day 1 of ${n}. This job runs over ${n} days in a row; each day is its own event, and only this one carries the total.`,
        location,
        startMs: d.startMs,
        endMs: d.endMs + (cart.arrivalLateMin || 0) * 60_000,
      }
    : {
        summary: `${detailer ? `${detailer.name}: ` : ""}Day ${i + 1} of ${n}, ${names.join(" + ") || "Detail"}, ${contact.name}`,
        description: `Day ${i + 1} of ${n} of ${contact.name}'s booking. The total, the contact details and the notes are on day 1.`,
        location,
        startMs: d.startMs,
        endMs: d.endMs,
      });
}

/**
 * The job the time check looks at, as the booking form builds it
 * (verifySlot): the hours held, the drive of whoever has the time (else the
 * form's fallback, driveFallbackMinutes), exterior work and correction.
 */
export function stillFreeJob({ cart, priced, kind, measuredMin }) {
  return {
    slotMs: cart.slot,
    serviceMin: kind === "advice" ? adviceMinutes(cart, priced?.serviceDurationMin) : priced?.serviceDurationMin || ADVICE_HOLD_MIN,
    driveMin: Number.isFinite(measuredMin) ? measuredMin : DRIVE_FALLBACK_MIN,
    hasExterior: kind !== "advice" && wireNeeds(cart).includes("exterior"),
    correction: (cart.vehicles ?? []).some((v) => Boolean(v.correction)),
  };
}

/**
 * WHO GETS THE JOB: the first detailer who is free for it, by the "Priority: N"
 * on each availability calendar (Kris before Elijah), whoever the form had
 * (owner, December 22). The form gives a time to the same person, so this
 * only changes anything when it could not: a calendar it failed to read, an
 * opening that came back since, or a request edited by hand.
 *
 * Returns { detailer, measured } to change to, or null to leave it alone:
 * nobody ahead is free for certain, or this booking is already on a calendar
 * (a retry has to find its first try, not write a second one).
 */
async function firstChoice({ cart, priced, kind, requested, key }) {
  // Help me decide could turn out to be any job, so it stays with whoever does all of them.
  // Two or more times were picked from one person's calendar: they keep them.
  if (!cart.slot || cart.laterSlots?.length || kind !== "booking" || !gcalConfigured()) return null;
  const able = crewFor(cart);
  if (able.length < 2) return null;
  const mine = requested?.id ?? "owner";
  const look = async () => {
    const tries = key
      ? await Promise.all(able.map((d) => findBookingEvent({ key, calendarId: d.owner ? "" : d.bookingsCalendarId, aroundMs: cart.slot })))
      : [];
    if (tries.some(Boolean)) return null;
    const seen = await Promise.all(able.map(async (d) => {
      const detailer = d.owner ? null : d;
      const measured = await measuredOneWayMinutes(cart, homeFor(detailer)).catch(() => null);
      return { id: d.id, detailer, measured, st: await slotStatus(detailer, stillFreeJob({ cart, priced, kind, measuredMin: measured })) };
    }));
    // Down the priority list as far as whoever has it now, never past them.
    const first = seen.sort((a, b) => (a.st.priority ?? 999) - (b.st.priority ?? 999)).find((x) => x.id === mine || x.st.status === "free");
    return first.id !== mine ? { detailer: first.detailer, measured: first.measured } : null;
  };
  // One time limit for all of it: slow or failing, the booking goes on as it came.
  return inTime(look()).catch((e) => { console.error("first choice", String(e).slice(0, 200)); return null; });
}

// `written` collects each event as it was written (with its id and key), for
// the copy on 513 All Jobs; it never reaches the reply.
async function writeCalendar({ contact, cart, priced, extras, payInFull, key, kind, detailer, measuredMin, standardHours = false, written = [], testSite = false }) {
  if (!gcalConfigured()) return { ok: false, reason: "unconfigured" };
  if (!cart.slot) return { ok: false, reason: "no_slot" };

  const phone = String(contact.phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const calendarId = detailer ? detailer.bookingsCalendarId : "";
  // On a test copy of the site, only a calendar with TEST in its name is written to, so a test never takes a real time.
  if (testSite) {
    const r = await gcalRequest("GET", calendarId || bookedCalendarId(), "", { query: { maxResults: "1", fields: "summary" }, signal: AbortSignal.timeout(5000) });
    if (!/\bTEST\b/.test(String(r.data?.summary ?? ""))) return { ok: false, reason: r.ok ? "test site: this calendar's name doesn't have TEST in it, so nothing was written" : "test site: the calendar's name could not be read, so nothing was written" };
  }
  // A retry of the same booking (Confirm pressed again after an error) finds
  // the event the first try wrote, by its booking key, and stops there
  // (final review, November 13: two events and four emails).
  let lookupFailed = false;
  if (key) {
    const existing = await findBookingEvent({ key, calendarId, aroundMs: cart.slot }).catch(() => { lookupFailed = true; return null; });
    if (existing) return { ok: true, id: existing.id, duplicate: true };
  }
  /*
   * STILL FREE? (calendar fix 1, November 14.) The form checked a few
   * minutes ago, but two people can pick the same time seconds apart, and a
   * request edited by hand skips the form. So the calendar is read again here,
   * after the retry check above (a retry's own event would read as a clash).
   * Taken: nothing is written and no email goes out; the form says so and
   * reopens Time. Unread: written, but as a time to check, never as
   * confirmed.
   *
   * Taken, but turning them away would be wrong (review, November 14): they
   * have paid; their browser could not read the calendar, so they chose from
   * standard hours and would only be sent round again; or the retry lookup
   * failed, so the clash may be their own first try. Then nothing is written
   * onto the taken time either: it goes through as a request, the customer is
   * told we will confirm, and the owner email says why. Never a second job.
   */
  const formDrive = () => measureRoundTrip({ dest: { address: addressLine(cart.address), ...(homeFor(detailer) ? { origin: homeFor(detailer) } : {}) } })
    .then((d) => (d?.reachable ? d.minutes : null));
  const job = stillFreeJob({ cart, priced, kind, measuredMin });
  const slots = starts(cart), apart = slots.length > 1;
  // A time each: every one is checked before any is written, with the others
  // as time already taken, so nobody ends up with half their booking.
  const checks = await Promise.all(slots.map((slotMs, i) => slotStatus(detailer, !apart ? job : {
    ...job, slotMs, serviceMin: priced.vehicleMinutes[i],
    otherVisits: slots.flatMap((ms, j) => (j === i ? [] : [{ start: ms, end: ms + priced.vehicleMinutes[j] * 60_000 }])),
  }, process.env, formDrive)));
  const bad = Math.max(0, checks.findIndex((c) => c.status === "taken"));
  const st = checks[bad].status === "taken" ? checks[bad] : checks.find((c) => c.status !== "free") ?? checks[0];
  if (st.tight) console.log("still free: only with the form's drive", cart.slot);
  if (st.status === "taken") {
    const why = payInFull ? "they have already paid"
      : standardHours ? "their browser could not read the calendar, so they chose from standard hours"
      : lookupFailed ? "we could not check whether this was a repeat of a booking they had just made"
      : "";
    if (!why) return { ok: false, reason: "taken", taken: true, ...(apart ? { visit: bad } : {}) };
    return { ok: false, reason: `this time is already taken (${why}). Nothing was put on the calendar: offer them another time` };
  }
  // Not read at all (no key set) is no more a free time than a failed read.
  const unchecked = st.status !== "free"
    ? "the calendar could not be read just before it was written, so it was not checked against the other jobs"
    : "";
  // Built after the re-check, so the end uses the lateness it just found: the
  // form's figure is from minutes ago, and a job booked since can push the
  // arrival later (validation cycle 2, November 16: the next job spaced short).
  const late = Math.max(Number(cart.arrivalLateMin) || 0, st.lateMin || 0);
  const events = bookingEvents({ contact, cart: { ...cart, arrivalLateMin: late }, priced, extras, payInFull, kind, detailer, nowMs: Date.now(), measuredMin, lates: checks.map((c) => c.lateMin || 0) });
  const first = await createBookingEvent({ ...events[0], key, phone, calendarId });
  if (!first.ok) return first;
  written.push({ ...events[0], key, id: first.id });
  if (unchecked) first.unchecked = unchecked;
  // Days 2 and on: their own key, so day 1 stays the one a follow-up finds.
  for (let i = 1; i < events.length; i++) {
    const r = await createBookingEvent({ ...events[i], key: key ? `${key}:day${i + 1}` : key, phone, calendarId });
    if (!r.ok) return { ...first, ok: false, reason: `day${i + 1}_${r.reason}` };
    written.push({ ...events[i], key: key ? `${key}:day${i + 1}` : key, id: r.id });
  }
  return events.length > 1 ? { ...first, days: events.length } : first;
}

/**
 * THE COPY ON 513 ALL JOBS, for GoHighLevel (_mastercal.mjs): only while
 * ALL_JOBS_CALENDAR_ID is set, only once the detailer's own events are
 * written, and only after both emails have gone, so it can't delay, block or
 * lose an email or change the reply. One quick try, all days at once, capped
 * at writeTimeoutMs; a failure is logged ([master-cal]) and the scheduled
 * check (jobs-mirror.mjs) copies the job on its next run. Never throws.
 */
async function copyToMaster({ calendar, written, detailer }) {
  if (!calendar.ok || !written.length || !masterCalendarId()) return;
  try {
    const { crew } = parseDetailers(process.env.DETAILERS);
    // Every Google call in it ends when this signal does, sign-in included.
    await copyBookingToMaster({
      written,
      calendarId: detailer ? detailer.bookingsCalendarId : "",
      // parseDetailers always lists the owner.
      detailerName: detailer ? detailer.name : crew.find((x) => x.owner).name,
      signal: AbortSignal.timeout(MASTER_CALENDAR.writeTimeoutMs),
    });
  } catch (e) {
    mwarn("copy-failed", { key: written[0]?.key || "", reason: String(e?.message || e).slice(0, 120) });
  }
}

/**
 * THE GOHIGHLEVEL FEED (_ghl.mjs): only while it is switched on, only for a
 * job the calendar has or a request with no time yet, and only after both
 * emails have gone, so it can't change them or the reply. What doesn't get
 * through is kept and tried again (ghl-sync.mjs). Only when it can't even be
 * kept does Elijah get an email. Never throws.
 */
async function sendToGhl({ event, noTime, calendar, written, detailer, contact, cart, priced, consent, key, when, mail, emailed }) {
  if (!ghlOn() || (!noTime && (!calendar.ok || !written.length))) return;
  const signal = AbortSignal.timeout(GHL_TIMEOUT_MS);
  const packages = (cart.vehicles ?? []).flatMap((v) => (v.packageIds ?? []).map((id) => findPackage(id)?.name)).filter(Boolean);
  let note, direct = false;
  try {
    // Asked for something without a time: a person answers it, like a quote request.
    note = noTime ? leadNote({
      what: "quote", name: contact.name, phone: contact.phone, email: contact.email, consent, bothWays: true, source: "Website booking form",
      asked: [...(cart.vehicles ?? []).map((v) => v.label).filter(Boolean), ...packages].join(", "),
    }) : bookingNote({
      contact, address: cart.address, consent, key,
      title: written[0].summary,
      slotMs: cart.slot,
      totalCents: priced.totalCents,
      detailerName: detailer ? detailer.name : "Elijah",
      calendarId: detailer ? detailer.bookingsCalendarId : "",
      eventId: written[0].id,
      windowMin: detailer?.arrivalWindowMin ?? ARRIVAL_WINDOW_MIN,
      packages,
      vehicles: (cart.vehicles ?? []).length || 1,
      // The same test the customer's email uses to say "confirmed" (customerEmail).
      told: emailed && isLive("liveCalendar") && cart.slot - Date.now() >= SHORT_NOTICE_MS && !calendar.unchecked,
    });
    const env = siteEnv(event);
    if (!allowed(env, note)) return;
    let store = null;
    try { store = lambdaStore(FEED_STORE, event); } catch (e) { console.warn("[ghl] no store", String(e?.name || "failed")); }
    if (store) try { await feedNew(store, env, note, { signal }); return; } catch (e) { console.error("[ghl] keep", String(e?.name || "failed")); }
    // The store is down. A booking still gets one try; a request already reached Elijah by email.
    direct = !noTime;
    if (direct) await feedGhl(note, { signal, env });
  } catch (e) {
    const reason = e?.name === "TimeoutError" || e?.name === "AbortError" ? "timed out" : redact(e?.message || e).slice(0, 120);
    console.warn("[ghl]", JSON.stringify({ action: "failed", key, reason }));
    if (mail && direct) {
      await send(mail.apiKey, mail.from, mail.owner, {
        subject: `CHECK GOHIGHLEVEL, ${contact.name}, ${when}`,
        html: `<p>This job is booked and on the calendar, but it may not have reached GoHighLevel (${esc(reason)}).</p>
<p>Look for ${esc(contact.name)} in the Website bookings pipeline. If the job isn't there, add it at Booked.</p>
<p>Texts about the job: <b>${consent.sms === true ? "yes" : "no"}</b>. Offers: <b>${consent.marketing === true ? "yes" : "no"}</b>.</p>`,
      });
    }
  }
}

/**
 * One line per booking that got this far: its key, who has it, how many
 * events, what the calendar and the two emails did. Never the customer's
 * name, phone, email or address.
 */
function bookingLine({ key, detailer, written, calendar, noTime, owner, customer }) {
  const cal = noTime ? "request" : calendar.ok ? (calendar.unchecked ? "written-unchecked" : "written") : `failed:${String(calendar.reason || "write failed").replace(/\s+/g, "_").slice(0, 80)}`;
  const ok = (noTime || calendar.ok) && owner === "sent" && customer !== "failed";
  console.log(`[booking] ${ok ? "ok" : "check"} key=${key || "-"} detailer=${detailer ? detailer.name : "owner"} days=${written.length} calendar=${cal} owner=${owner} customer=${customer}`);
}

/**
 * A provider's error text with any email address or phone number taken out,
 * for the log: Resend's answer can name the address it refused.
 */
export function redact(text) {
  return String(text ?? "")
    .replace(/[^\s"'<>()[\],;:]+@[^\s"'<>()[\],;:]+/g, "[email]")
    .replace(/\+?\(?\d[\d\s().-]{8,}\d/g, "[phone]");
}

export async function send(apiKey, from, to, { subject, html }, replyTo) {
  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
  } catch (e) {
    // A network failure used to throw a 500 after the calendar was written,
    // skipping the customer's email (final review, November 13).
    console.error("resend network", redact(String(e)).slice(0, 200));
    return false;
  }
  if (!res.ok) {
    // The body can name the address that was refused: never in the log
    // (redact) and never to a browser.
    console.error("resend", res.status, redact(await res.text()).slice(0, 300));
    return false;
  }
  return true;
}

export async function handler(event) {
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });

  // This endpoint sends mail to an address in its own request body, so it is
  // the one place on the site that could be leaned on as a relay. The limit
  // is deliberately tighter than the payment endpoint's, the recipient is
  // only ever the single validated contact address, every field is escaped
  // into a fixed template, and Elijah is copied on all of it so abuse is
  // visible on the first attempt rather than the thousandth. Switch on
  // Turnstile before this sees real traffic.
  if (limited(event, "send-confirmation", 6)) return json(429, { error: "slow_down" });

  const apiKey = process.env.RESEND_API_KEY;

  const from = process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>";
  const owner = process.env.OWNER_EMAIL || "elijahthackerllc@gmail.com";

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "bad_json" });
  }

  const bot = await verifyTurnstile(payload?.turnstileToken, event);
  if (bot) return json(400, { error: bot });

  /*
   * "pay_now" is the browser's word that the customer paid, and nothing here
   * can check it: there is no webhook and no payment id. Taken as given, a
   * hand-edited request booked a detail that the calendar and Elijah's email
   * called "PAID IN FULL online", at the pay-now discount (review, November
   * 23). So it counts only while paying in full is switched on, and
   * functions.smoke.test.ts keeps that switch off until this function verifies
   * the payment with Stripe or PayPal itself.
   */
  const mode = payload?.mode === "pay_now" && isLive("payInFull") ? "pay_now" : "card_only";
  const checked = validateWire(payload, { nowMs: Date.now(), mode });
  if (!checked.ok) return json(400, { error: checked.error });
  const { cart, contact, kind, payInFull, consent } = checked.booking;

  /*
   * MEASURED, not estimated. This line used to read
   * `priceFromWire(cart, { nowMs, payInFull })` with no drive time, so the
   * confirmation email quietly priced travel off the ZIP band while the
   * screen and the card both used the real drive. A Mason booking read $30
   * in the inbox and $20 everywhere else.
   */
  // Who the time was given to, as THIS server knows them (DETAILERS). Their
  // no-fee hours (Kris at 6 to 7pm) are applied here too, so the receipt in
  // the email matches the price the customer saw, and the drive is measured
  // from their home (DETAILER_HOMES).
  let detailer = detailerFor(payload?.detailer, cart);
  // Out of time is the same as unmeasured: the form's fallback drive (_detailers.mjs inTime).
  let measured = await inTime(measuredOneWayMinutes(cart, homeFor(detailer))).catch(() => null);
  const priceFor = async (who, drive) => priceFromWire(cart, {
    measuredOneWayMinutes: drive,
    nowMs: Date.now(),
    payInFull,
    timeOfDayWaived: timeFeeWaived(who, cart.slot),
    blockFeeBp: await blockFeeFor(who, cart.slot, payload?.timeFeeBp),
    later: await Promise.all((cart.laterSlots ?? []).map(async (ms, i) => ({
      timeOfDayWaived: timeFeeWaived(who, ms), blockFeeBp: await blockFeeFor(who, ms, payload?.laterFeesBp?.[i]),
    }))),
  });
  let priced = await priceFor(detailer, measured);
  const first = await firstChoice({ cart, priced, kind, requested: detailer, key: text(payload?.idempotencyKey, 120) });
  if (first) {
    ({ detailer, measured } = first);
    // Never more than the customer was shown for the person they had.
    const theirs = await priceFor(detailer, measured);
    if (!payInFull && theirs.totalCents < priced.totalCents) priced = theirs;
  }
  const when = starts(cart).map(whenLabel).join(" and ") || null;
  const ctx = { contact, when, priced, kind, cart, slot: cart.slot ?? null, detailer, measured, consent, textsOk: consent.sms === true };

  const rawCart = payload?.cart ?? {};
  const rawAccess = rawCart.access ?? {};
  const extras = {
    water: text(rawAccess.water, 10),
    power: text(rawAccess.power, 10),
    parking: text(rawAccess.parking, 300),
    notes: text(rawCart.notes ?? payload?.notes, 500),
    locationNote: text(rawCart.locationNote, 300),
    // The tagged link they arrived through (a magazine QR code), for ROI.
    source: text(payload?.source, 120),
    // Which A/B test versions they saw (config/experiments.json), "golf-code: code".
    experiments: text(payload?.experiments, 200),
    // Their answer to "Where did you hear about us?" on the checkout.
    heard: text(payload?.heard, HEARD_MAX).replace(/\s+/g, " "),
  };
  ctx.asked = cart.slot ? "" : askedFor(rawCart.prefer);
  ctx.flex = !cart.slot && rawCart.prefer?.flex === true;
  ctx.notes = extras.notes;
  ctx.extras = extras;

  // THE CALENDAR FIRST. It is the half that stops the slot being sold again,
  // and it is the half nobody can reconstruct from memory at 11pm.
  // Nothing to write without a time, whatever the kind: Help me decide with
  // "tell us when suits" told Elijah "NOT ON THE CALENDAR, add it by hand"
  // because only "inquiry" was treated as having no time (validation pass 4).
  const noTime = !cart.slot;
  const written = [];
  const calendar =
    noTime
      ? { ok: false, reason: "no_time" }
      : await writeCalendar({
          contact, cart, priced, extras, payInFull, kind,
          key: text(payload?.idempotencyKey, 120),
          detailer,
          measuredMin: measured,
          // The form offered standard hours because it could not read the calendar.
          standardHours: payload?.standardHours === true,
          written,
          testSite: isTestHost(event),
        }).catch((err) => {
          console.error("calendar write", err);
          return { ok: false, reason: "threw" };
        });

  // The auth mode rides along on every booking. A calendar failure is much
  // easier to read when the reply says WHICH way in was being used.
  const calendarOut = { ...calendar, auth: gcalAuthMode() };

  if (calendar.duplicate) {
    await markBooked(event, contact.email);
    return json(200, { sent: false, duplicate: true, calendar: calendarOut });
  }
  // Someone else has the time now: no event, no emails. The form reopens
  // Time with the times still open (js/funnel.js record).
  if (calendar.taken) {
    return json(409, { error: "slot_taken", taken: true, ...(calendar.visit === undefined ? {} : { visit: calendar.visit }) });
  }
  const key = text(payload?.idempotencyKey, 120);
  const done = async (mail) => {
    // They booked: no "you didn't finish" email (_followup.mjs).
    await markBooked(event, contact.email);
    await Promise.all([
      copyToMaster({ calendar, written, detailer }),
      sendToGhl({ event, noTime, calendar, written, detailer, contact, cart, priced, consent, key, when, mail: apiKey && { apiKey, from, owner }, emailed: mail.customer === "sent" }),
    ]);
    bookingLine({ key, detailer, written, calendar, noTime, ...mail });
  };
  if (!apiKey) {
    await done({ owner: "unconfigured", customer: "unconfigured" });
    return json(200, { sent: false, reason: "unconfigured", calendar: calendarOut });
  }
  ctx.calendarOk = noTime || calendar.ok === true;
  ctx.calendarFail = noTime || calendar.ok ? "" : String(calendar.reason || "write failed");
  ctx.dropped = checked.booking.droppedVehicles || [];
  ctx.unchecked = calendar.unchecked || "";

  // Elijah's copy first. If only one of the two can get through, it has to be
  // the one that means the job happens. So his email can't say whether the
  // customer's went: a failed customer email is in the [booking] line and
  // Resend's own log line (docs/BACKEND-LOGGING-STANDARD.md, G4).
  const toOwner = await send(apiKey, from, owner, ownerEmail(ctx), contact.email);
  const toCustomer = contact.email ? await send(apiKey, from, contact.email, customerEmail(ctx)) : false;
  await done({ owner: toOwner ? "sent" : "failed", customer: contact.email ? (toCustomer ? "sent" : "failed") : "none" });

  return json(200, { sent: toOwner || toCustomer, owner: toOwner, customer: toCustomer, calendar: calendarOut, detailer: detailer?.id ?? "owner" });
}
