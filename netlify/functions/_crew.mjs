/**
 * The detailer and owner day (docs/DETAILER-APP.md): the rules, with no
 * network in them, so every one is tested on its own.
 *
 *   clock in -> start a job -> complete it -> next job -> ... -> clock out
 *
 * One job open at a time. No clock out while a job that day is still open.
 * A break ends before a job is completed or the day is. "Can't finish" closes
 * a job with a reason, so a cancelled job or an injury never traps anyone on
 * the clock.
 */
import { TIME_ZONE } from "./_gcal.mjs";

export const dayOf = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

/** Midnight in Cincinnati at the start of `day` (YYYY-MM-DD), plus `add` days. */
export function dayStart(day, add = 0) {
  const [y, m, d] = day.split("-").map(Number);
  const want = new Date(Date.UTC(y, m - 1, d + add)).toISOString().slice(0, 10);
  // Cincinnati is 4 or 5 hours behind UTC.
  const at4 = Date.parse(`${want}T04:00:00Z`);
  return dayOf(at4) === want ? at4 : at4 + 3600_000;
}

/** The Sunday that starts this day's workweek (Sunday to Saturday). */
export function weekOf(day) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export class Refused extends Error {
  constructor(code, extra = {}) { super(code); this.code = code; this.extra = extra; }
}

/** The newest thing on a shift, so a tap sent late never lands before it. */
export const lastTime = (s) => (s ? Math.max(s.in, ...s.breaks.flatMap((b) => [b.start, b.end || 0]), ...s.jobs.flatMap((j) => [j.start, j.end || 0])) : 0);
const need = (ok, code, extra) => { if (!ok) throw new Refused(code, extra); };

// ---- one person's day -------------------------------------------------------

export function clockIn(shift, { id, now, person }) {
  need(!shift, "already_in");
  return { id, person, day: dayOf(now), in: now, breaks: [], jobs: [] };
}

const openBreak = (s) => s.breaks.find((b) => !b.end);
export const openJob = (s) => s?.jobs.find((j) => !j.end) || null;
export const onBreak = (s) => Boolean(s && openBreak(s));

export function startBreak(shift, now) {
  need(shift, "clock_in_first");
  need(!onBreak(shift), "on_break");
  shift.breaks.push({ start: now });
  return shift;
}

export function endBreak(shift, now) {
  need(shift && onBreak(shift), "not_on_break");
  openBreak(shift).end = now;
  return shift;
}

export function startJob(shift, ref, now) {
  need(shift, "clock_in_first");
  need(!onBreak(shift), "end_break_first");
  const open = openJob(shift);
  need(!open || open.ref === ref, "finish_job_first", { ref: open?.ref });
  if (!open) shift.jobs.push({ ref, start: now });
  return shift;
}

export function closeJob(shift, ref, now, outcome) {
  need(shift, "clock_in_first");
  need(!onBreak(shift), "end_break_first");
  const open = openJob(shift);
  if (open?.ref === ref) { open.end = now; open.outcome = outcome; return shift; }
  // A second tap, or a retry after a lost answer.
  need(shift.jobs.some((j) => j.ref === ref && j.end), "start_job_first");
  return shift;
}

/** `left`: the day's jobs nobody has closed yet. */
export function clockOut(shift, left, now) {
  need(shift, "clock_in_first");
  need(!openJob(shift), "finish_job_first", { ref: openJob(shift)?.ref });
  need(!onBreak(shift), "end_break_first");
  need(!left.length, "jobs_left", { left: left.map((j) => ({ ref: j.ref, title: j.title })) });
  shift.out = now;
  return shift;
}

/** On the clock and on breaks, in minutes. Whether a break is paid is decided at payroll. */
export function shiftMinutes(s, now = Date.now()) {
  const end = s.out || now;
  const breaks = s.breaks.reduce((n, b) => n + Math.max(0, (b.end || end) - b.start), 0);
  return { total: Math.round((end - s.in) / 60_000), breaks: Math.round(breaks / 60_000) };
}

// ---- jobs from the calendar --------------------------------------------------

const digits = (p) => String(p || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const PHONE = /(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}/;
const EMAIL = /[^\s<>"]+@[^\s<>"]+\.[a-z]{2,}/gi;
const NOT_A_JOB = /^\s*(open|best|busy|blocked?|off|day off|days off|vacation|lunch|personal)\b/i;

/** Calendar descriptions typed by hand can hold HTML. */
const text = (s) => String(s || "").replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/**
 * A booking event as a job. Reads what send-confirmation.mjs's
 * eventDescription writes; anything typed by hand still shows, with whatever
 * could be found. Null for a day off, an OPEN block or an all-day note.
 */
export function jobFromEvent(ev, cal) {
  const startMs = Date.parse(ev?.start?.dateTime || "");
  if (!startMs || ev.status === "cancelled") return null;
  const title = String(ev.summary || "Detail").trim();
  const d = text(ev.description);
  const who = d.match(/^WHO {2}(.+)$/m)?.[1] || "";
  const priv = ev.extendedProperties?.private || {};
  const phone = digits(who.match(PHONE)?.[0] || priv.phone || d.match(PHONE)?.[0]);
  const address = (d.match(/^WHERE {2}(.+)$/m)?.[1] || ev.location || "").trim();
  if (NOT_A_JOB.test(title) || (!who && !phone && !address && !priv.bookingKey)) return null;

  const lines = d.split("\n");
  const at = (h) => lines.findIndex((l) => l.trim() === h);
  const block = (h) => {
    const i = at(h);
    if (i < 0) return [];
    const out = [];
    for (const l of lines.slice(i + 1)) { if (!l.trim() || !/^\s/.test(l)) break; out.push(l.trim()); }
    return out;
  };
  const vehicles = [];
  for (const l of lines) {
    const v = l.match(/^VEHICLE \d+(?: {2}(.*))?$/);
    if (v) vehicles.push({ label: (v[1] || "").trim(), work: [] });
    else if (vehicles.length && /^ {2}\S/.test(l) && !l.startsWith("  TOTAL") && at("PRICE") > lines.indexOf(l)) vehicles.at(-1).work.push(l.trim());
  }
  const price = block("PRICE");
  // The booking site's own tax line. It's already inside TOTAL.
  const tax = price.map((l) => l.match(/^Sales tax, (\d+(?:\.\d+)?)%: \$([\d,]+(?:\.\d{1,2})?)$/)).find(Boolean);
  const total = price.map((l) => l.match(/^TOTAL: \$([\d,]+(?:\.\d{1,2})?)/)?.[1]).find(Boolean);
  const name = who ? who.replace(EMAIL, "").replace(PHONE, "").trim() : (title.includes(",") ? title.split(",").pop().trim() : title);
  const known = Boolean(who);
  // A booking over days in a row is one event a day (send-confirmation.mjs calendarEntries).
  const n = (title.match(/\bDay (\d) of (\d)\b/) || d.match(/^\s*Day (1) of (\d)\. This job runs/m) || []).slice(1).map(Number);
  const key = String(priv.bookingKey || "").replace(/:day\d+$/, "");
  return {
    ref: `${cal}:${ev.id}`, cal, id: ev.id, title, startMs, endMs: Date.parse(ev.end?.dateTime || "") || startMs,
    day: dayOf(startMs), name, phone, address, vehicles,
    price: price.filter((l) => /\$/.test(l) && !/^TOTAL/.test(l)),
    totalCents: total ? Math.round(Number(total.replace(/,/g, "")) * 100) : null,
    ...(tax && total ? { tax: { cents: Math.round(Number(tax[2].replace(/,/g, "")) * 100), rateBp: Math.round(Number(tax[1]) * 100) } } : {}),
    paidOnline: price.some((l) => l.startsWith("PAID IN FULL")),
    arrival: block("ON ARRIVAL"),
    ...(n.length && key ? { part: n, bookingKey: key } : {}),
    notes: known ? "" : d.replace(EMAIL, "").trim().slice(0, 2000),
  };
}

/** Later days of a longer booking get what's only written on day 1: the customer, the work and the money. `root` is day 1's ref. */
export function joinDays(jobs, all) {
  return jobs.map((j) => {
    if (!(j.part?.[0] > 1) || j.root) return j;
    const one = all.find((x) => x.cal === j.cal && x.bookingKey === j.bookingKey && x.part[0] === 1);
    return one ? { ...one, ref: j.ref, id: one.id, startMs: j.startMs, endMs: j.endMs, day: j.day, address: j.address || one.address, part: j.part, root: one.ref } : j;
  });
}

/** Finished for good: on a longer job, once its last day is. */
export function workDone(rec) {
  const end = rec?.job?.part ? Object.values(rec.parts || {}).find((x) => x.part?.[0] === x.part?.[1]) : rec;
  return /done$/.test(end?.outcome || "");
}

export const validRef = (r) => /^[a-z0-9-]{1,40}:[A-Za-z0-9_-]{4,300}$/.test(String(r || ""));

// ---- money -------------------------------------------------------------------

/** Every way to pay. `note`: what the page asks for beside it. */
export const METHODS = {
  cash: "Cash", venmo: "Venmo", tap: "Tap to pay (Stripe app)", card: "Card on their phone",
  zelle: "Zelle", cashapp: "Cash App", paypal: "PayPal", applecash: "Apple Cash", check: "Check", gift: "Gift card", other: "Other",
};

/** Whole cents from "12", "12.5", "$1,234.50" or a number of cents already checked. Null if it isn't money. */
export function cents(v) {
  const m = String(v ?? "").trim().replace(/^\$/, "").replace(/,(?=\d{3}\b)/g, "");
  if (m === "") return 0;
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(m)) return null;
  return Math.round(Number(m) * 100);
}

/** What's been collected on a job. A voided payment stays on record and counts for nothing. */
export function money(job, rec) {
  const live = (rec?.payments || []).filter((p) => !p.void);
  const paid = live.reduce((n, p) => n + p.amountCents, 0);
  const tips = live.reduce((n, p) => n + p.tipCents, 0);
  const total = rec?.totalCents ?? job?.totalCents ?? null;
  const due = job?.paidOnline ? 0 : total === null ? null : Math.max(0, total - paid);
  return { total, paid, tips, due };
}

export const clean = (s, max = 500) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f<>]/g, " ").trim().slice(0, max);

/** One CSV cell. A leading = + - @ would run as a formula in a spreadsheet. */
export function csvCell(v) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
