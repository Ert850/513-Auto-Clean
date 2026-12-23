/**
 * A customer asking for another time (Elijah, December 22: "their submission
 * is waiting on confirmation from the owner, which means someone can't submit
 * 100 changes and break something").
 *
 * Asking only ever writes one small record, in the Blobs store
 * `booking-changes` (previews have their own copy):
 *   change/<id>   one per booking: the newest request takes the last one's place
 * The booking keeps its own time, on the calendar and for everyone else,
 * until the owner says yes in the team app. Only decideChange touches a
 * calendar: one event, its start and end, once.
 */
import { createHash } from "node:crypto";
import { homeFor, inTime, openTimes } from "./_detailers.mjs";
import { bookedCalendarId, findBookingEvent, gcalRequest, TIME_ZONE } from "./_gcal.mjs";
import { listWindow } from "./_mastercal.mjs";
import { SCHEDULING, bookedEmail, changeFacts, localDayStart, parseDetailers } from "./_pricing.mjs";
import { ownerAddress } from "./_giftmail.mjs";
import { measureRoundTrip } from "./_routes.mjs";
import { SHELL, esc, send, whenLabel } from "./send-confirmation.mjs";
import { changeBlob } from "./_store.mjs";

export const CHANGES_STORE = "booking-changes";
/** Requests one booking may send in a day. Past it nothing is written or emailed. */
export const ASKS_PER_DAY = 5;
/** How far ahead a new time can be. */
const AHEAD_DAYS = 42;
const NOTICE_MS = SCHEDULING.shortNoticeHours * 3_600_000;
const DAY = 86_400_000;
const MOVING_MS = 60_000;
const signal = () => AbortSignal.timeout(7000);
const blobKey = (id) => `change/${id}`;
const waiting = (r) => r?.state === "waiting" || r?.state === "moving";

export class NoChange extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** Whose calendar is whose: the owner's bookings, then each detailer's. */
function calendars(env = process.env) {
  const out = [{ cal: "owner", detailer: null, calendarId: bookedCalendarId() }];
  for (const d of parseDetailers(env.DETAILERS).crew) {
    if (!d.owner && d.bookingsCalendarId && !out.some((c) => c.calendarId === d.bookingsCalendarId)) out.push({ cal: d.id, detailer: d, calendarId: d.bookingsCalendarId });
  }
  return out;
}

/** What the page calls a booking: nothing about the calendar can be read back from it. */
export const changeId = (cal, eventId) => createHash("sha256").update(`${cal}|${eventId}`).digest("hex").slice(0, 24);

/** Every event on every bookings calendar, each with the id a request would name. One calendar unread throws. */
export async function bookedEvents(fromMs, toMs, sig) {
  const cals = calendars();
  const lists = await Promise.all(cals.map((c) => listWindow(c.calendarId, fromMs, toMs, { signal: sig })));
  const bad = lists.find((l) => !l.ok);
  if (bad) throw new Error(`calendar unread: ${bad.reason}`);
  return lists.flatMap((l, i) => l.events.map((ev) => ({ ev, where: cals[i], id: changeId(cals[i].cal, ev.id) })));
}

/** The signed-in customer's own booking, or null. */
export async function bookingOfEmail(email, id, nowMs = Date.now()) {
  if (!email || !/^[a-f0-9]{24}$/.test(id || "")) return null;
  const all = await bookedEvents(nowMs, nowMs + 365 * DAY, signal());
  return all.find((x) => x.id === id && bookedEmail(x.ev) === email) ?? null;
}

/** The booking just made in this browser: its key and its phone, as booking-followup.mjs asks. */
export async function bookingOfKey({ key, phone, slot, detailer }) {
  const where = calendars().find((c) => c.cal === (detailer || "owner"));
  if (!where) return null;
  const ev = await findBookingEvent({ key, calendarId: where.calendarId, aroundMs: slot });
  if (!ev || ev.extendedProperties?.private?.phone !== phone || !(Date.now() - Date.parse(ev.created ?? "") < 3 * DAY)) return null;
  return { ev, where, id: changeId(where.cal, ev.id) };
}

/** What the customer may see of a request on this booking. */
export const shownChange = (r, startMs) =>
  r && r.fromMs === startMs && (waiting(r) || r.state === "declined") ? { toMs: r.toMs, note: r.note, state: waiting(r) ? "waiting" : "declined" } : null;
export const readChange = (store, id) => store.get(blobKey(id), { type: "json" });

/** The booking as a job to find a time for, or refused when that takes a person. */
async function jobOf({ ev, where }, nowMs) {
  const facts = changeFacts(ev, nowMs);
  if (!facts) throw new NoChange("call_us");
  const home = homeFor(where.detailer);
  const drive = ev.location ? await inTime(measureRoundTrip({ dest: { address: ev.location, ...(home ? { origin: home } : {}) }, slotMs: facts.startMs, serviceMin: facts.minutes })).catch(() => null) : null;
  return {
    ...facts,
    serviceMin: facts.minutes,
    driveMin: drive?.reachable && Number.isFinite(drive.minutes) ? drive.minutes : SCHEDULING.driveFallbackMinutes,
    own: { start: facts.startMs, end: facts.startMs + facts.minutes * 60_000 },
  };
}

/** Starts this booking could move to, soonest first. */
export async function timesFor(booking, nowMs = Date.now()) {
  const job = await jobOf(booking, nowMs);
  const from = nowMs + NOTICE_MS;
  const starts = await openTimes(booking.where.detailer, job, { from: localDayStart(from, TIME_ZONE), to: localDayStart(from, TIME_ZONE) + AHEAD_DAYS * DAY });
  if (!starts) throw new NoChange("unread");
  return starts.filter((ms) => ms >= from && Math.abs(ms - job.startMs) >= 60_000);
}

/** Is this one start free, read again now? Returns how late in the arrival window we'd get there, in minutes. */
async function stillOpen(booking, job, toMs) {
  const day = localDayStart(toMs, TIME_ZONE), late = new Map();
  const starts = await openTimes(booking.where.detailer, job, { from: day - DAY, to: day + 2 * DAY }, late);
  if (!starts) throw new NoChange("unread");
  const hit = starts.find((ms) => Math.abs(ms - toMs) < 60_000);
  if (hit === undefined) throw new NoChange("time_taken");
  return late.get(hit) ?? 0;
}

const dayOf = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
const nameOf = (ev) => /^WHO {2}(.+?) {2}/m.exec(String(ev.description ?? ""))?.[1]?.slice(0, 80) || "A customer";
const mailFrom = () => process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>";

/**
 * Keeps the request. One is open at a time, the newest. A booking's turns are
 * counted in the same write, so a burst can't pass them, and the owner gets
 * one email a day about a booking however often it changes.
 */
export async function askChange(store, booking, { toMs, note = "" }, { nowMs = Date.now(), site = "" } = {}) {
  const today = dayOf(nowMs), id = booking.id;
  const had = await readChange(store, id);
  if (had?.day === today && had.asks >= ASKS_PER_DAY) throw new NoChange("too_many");
  const job = await jobOf(booking, nowMs);
  if (!(toMs >= nowMs + NOTICE_MS) || toMs > nowMs + (AHEAD_DAYS + 2) * DAY || Math.abs(toMs - job.startMs) < 60_000) throw new NoChange("bad_time");
  await stillOpen(booking, job, toMs);
  let tell = false;
  const rec = await changeBlob(store, blobKey(id), (r) => {
    const asks = r?.day === today ? r.asks : 0;
    if (asks >= ASKS_PER_DAY) throw new NoChange("too_many");
    if (r?.state === "moving" && nowMs - r.movingAt < MOVING_MS) throw new NoChange("busy");
    tell = r?.mailed !== today;
    return { id, cal: booking.where.cal, eventId: booking.ev.id, name: nameOf(booking.ev), fromMs: job.startMs, toMs, note, at: nowMs, state: "waiting", day: today, asks: asks + 1, mailed: today };
  });
  if (tell && process.env.RESEND_API_KEY) {
    await send(process.env.RESEND_API_KEY, mailFrom(), ownerAddress(), {
      subject: `Change request: ${rec.name}, ${whenLabel(rec.fromMs)}`,
      html: SHELL("Someone wants another time", `<p style="margin:0 0 14px"><b>${esc(rec.name)}</b> is booked for ${esc(whenLabel(rec.fromMs))} and asked for <b>${esc(whenLabel(toMs))}</b>.</p>
${note ? `<p style="margin:0 0 14px">Their note: ${esc(note)}</p>` : ""}<p style="margin:0 0 14px">Nothing has moved. Say yes or no in the team app, under Needs you. If they change their mind again today, the app shows the newest one and you won't get another email.</p>
<p style="margin:0"><a href="${site}/admin" style="display:inline-block;background:#E01A1A;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Open the team app</a></p>`),
    }).catch(() => false);
  }
  return shownChange(rec, job.startMs);
}

/** The customer keeps the time they have. */
export async function dropChange(store, id, nowMs = Date.now()) {
  if (!waiting(await readChange(store, id))) return;
  await changeBlob(store, blobKey(id), (r) => {
    if (r?.state === "moving" && nowMs - r.movingAt < MOVING_MS) throw new NoChange("busy");
    return waiting(r) ? { ...r, state: "dropped" } : r;
  });
}

/** The requests the owner still has to answer, oldest first. */
export async function openChanges(store, nowMs = Date.now()) {
  const { blobs } = await store.list({ prefix: "change/" });
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  // Both times gone by: nothing left to answer or to show.
  await Promise.all(all.filter((r) => r && Math.max(r.toMs, r.fromMs) < nowMs - DAY).map((r) => store.delete(blobKey(r.id)))).catch(() => {});
  return all.filter((r) => waiting(r) && r.toMs > nowMs).sort((a, b) => a.at - b.at)
    .map(({ id, name, fromMs, toMs, note, at, cal }) => ({ id, name, fromMs, toMs, note, at, cal }));
}

/**
 * The owner's yes or no. `at` is the request they were looking at: a newer
 * one from the customer is never answered by a tap on the old one. A yes
 * reads the calendar again first, and the request is claimed before the
 * calendar is touched, so two taps move a booking once.
 */
export async function decideChange(store, { id, at, yes }, nowMs = Date.now()) {
  if (!/^[a-f0-9]{24}$/.test(id || "")) throw new NoChange("change_gone");
  const mine = (r) => waiting(r) && r.at === at && !(r.state === "moving" && nowMs - r.movingAt < MOVING_MS);
  const rec = await readChange(store, id);
  if (!mine(rec)) throw new NoChange("change_gone");
  const where = calendars().find((c) => c.cal === rec.cal);
  if (!where) throw new NoChange("change_gone");
  const got = await gcalRequest("GET", where.calendarId, `/${encodeURIComponent(rec.eventId)}`, { signal: signal() });
  if (!got.ok && got.status !== 404 && got.status !== 410) throw new NoChange("calendar_down");
  const ev = got.ok && got.data?.status !== "cancelled" ? got.data : null;
  const booking = { ev, where, id };
  const start = Date.parse(ev?.start?.dateTime ?? "");
  // The last try moved it and was cut off before saying so.
  const moved = rec.state === "moving" && start === rec.toMs;

  if (yes && !moved) {
    if (!ev || start !== rec.fromMs) throw new NoChange("change_moved");
    const job = await jobOf(booking, nowMs).catch((e) => { throw e.code === "call_us" ? new NoChange("change_moved") : e; });
    if (rec.toMs <= nowMs) throw new NoChange("time_taken");
    const late = await stillOpen(booking, job, rec.toMs).catch((e) => { throw e.code === "unread" ? new NoChange("calendar_down") : e; });
    await changeBlob(store, blobKey(id), (r) => {
      if (!mine(r)) throw new NoChange("change_gone");
      return { ...r, state: "moving", movingAt: nowMs };
    });
    const time = (ms) => ({ dateTime: new Date(ms).toISOString(), timeZone: TIME_ZONE });
    const r = await gcalRequest("PATCH", where.calendarId, `/${encodeURIComponent(rec.eventId)}`, {
      body: { start: time(rec.toMs), end: time(rec.toMs + (job.minutes + late) * 60_000) }, signal: signal(),
    });
    if (!r.ok) {
      // Google refused, so nothing moved: open again. No answer at all could mean either, so the next try looks.
      if (r.status) await changeBlob(store, blobKey(id), (x) => ({ ...x, state: "waiting" }));
      throw new NoChange("calendar_down");
    }
  }
  const state = yes || moved ? "approved" : "declined";
  let first = true;
  await changeBlob(store, blobKey(id), (r) => {
    first = waiting(r) && r.at === at;
    return first ? { ...r, state, decidedAt: nowMs } : r;
  });
  const to = ev && bookedEmail(ev);
  const words = decidedEmail({ toMs: rec.toMs, fromMs: state === "approved" ? rec.fromMs : start }, state);
  const mailed = Boolean(first && to && process.env.RESEND_API_KEY &&
    (await send(process.env.RESEND_API_KEY, mailFrom(), to, words, ownerAddress()).catch(() => false)));
  return { state, mailed };
}

/** Never the note: an email to a typed address repeats nothing typed (CLAUDE.md). */
export function decidedEmail(rec, state) {
  const to = esc(whenLabel(rec.toMs)), from = esc(whenLabel(rec.fromMs));
  return state === "approved"
    ? { subject: "Your new time is confirmed, 513 Auto Clean", html: SHELL("Your new time is confirmed", `<p style="margin:0 0 14px">Your detail moved to <b>${to}</b>. We're no longer coming ${from}.</p><p style="margin:0">Need something else? Reply to this email.</p>`, `See you ${to}.`) }
    : { subject: "About the time you asked for, 513 Auto Clean", html: SHELL("We can't do that time", `<p style="margin:0 0 14px">We can't make ${to}. Your booking stays as it was: <b>${from}</b>.</p><p style="margin:0">If that doesn't work for you, reply to this email and we'll find another time.</p>`, `Your booking is still ${from}.`) };
}
