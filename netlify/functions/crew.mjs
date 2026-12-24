import crypto from "node:crypto";
import { sessionPerson, teamRequest, withOwner, normEmail } from "./_admin.mjs";
import { bookedCalendarId, gcalConfigured, gcalRequest } from "./_gcal.mjs";
import { listWindow } from "./_mastercal.mjs";
import { SALES_TAX, cincinnatiDay, parseDetailers, taxPlace } from "./_pricing.mjs";
import { cardFromMeta, giftSecret, isExpired, requestHost, siteUrl } from "./_giftcards.mjs";
import { findCard, takeOff } from "./gift-admin.mjs";
import { sendMail } from "./_giftmail.mjs";
import { mustCheck, mustUnlock } from "./_lock.mjs";
import { limited } from "./_ratelimit.mjs";
import { changeBlob, openStore, siteEnv } from "./_store.mjs";
import { dropSession, giftDone, makeSession, settle, stripeFor, waiting } from "./_cards.mjs";
import { MIN_CENTS, closeLinks, linkKey, newLink, paypalMode, paypalOn, stateOf, stepOf, stillPaying, stripeMode, stripeOn, tipBase, tipMax } from "./_crewpay.mjs";
import { mayAsk, reviewShown } from "./_payafter.mjs";
import { withCard } from "./_giftlock.mjs";
import { queueAftercare } from "./_aftercare.mjs";
import { CHANGES_STORE, NoChange, decideChange, openChanges } from "./_changes.mjs";
import { STATES, monthTax, placeOf, priced, rateFor, stampTax, taxIn, taxOnFor, taxShare, taxView, within } from "./_tax.mjs";
import { ON_WAY, ghlOn, queueSync, syncOne, syncState, tagCustomer } from "./_sync.mjs";
import {
  METHODS, Refused, addDays, cents, clean, clockIn, clockOut, closeJob, csv, dayOf, dayStart, endBreak,
  jobFromEvent, joinDays, workDone, lastTime, money, onBreak, openJob, shiftMinutes, startBreak, startJob, validRef, weekOf,
} from "./_crew.mjs";
import { CANT, NOT_DONE, SORRY_MS } from "./_sync.mjs";
import { FEED_STORE, allowed, closeLead, closeSorry, drain, feedCancel, feedMove, feedState, follow, sorryNew, tryNow } from "./_ghl.mjs";
import { ownerText } from "./_ownertexts.mjs";
import { tellOwner as tellStuck } from "./ghl-sync.mjs";

/**
 * The working day behind /admin (docs/DETAILER-APP.md): jobs, the clock,
 * payments, tips, photos, miles and reports. One POST endpoint, one action
 * per request, behind the same sign-in as admin.mjs.
 *
 * A detailer reaches their own calendar's jobs only. The one thing they see
 * from anyone else's is the history of the customer on a job of theirs.
 *
 * Records live in the Blobs store `crew` (previews have their own copy):
 *   current/<person>            the open shift, or null
 *   shift/<day>/<person>/<id>   a finished one
 *   later/<ref>                 a later day of a longer job, as it was when it was started
 *   job/<ref>                   payments, tips, photos, notes, how it ended
 *   photo/<ref>/<id>            {mime, data}
 *   cards/<ref>                 a payment in Stripe or PayPal still to hear about (_cards.mjs)
 *   paylink/<hash>              which job a customer's pay link is for (_crewpay.mjs)
 *   review/<hash>               when a customer was last asked for a review (_payafter.mjs)
 *   sync/<ref>                  still to pass on (_sync.mjs)
 *   aftercare/<ref>             the customer's photos and care guide email (_aftercare.mjs)
 *   miles/<day>/<person>/<id>, report/<day>/<id>, settings
 */
const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  body: JSON.stringify(body),
});
const newId = () => crypto.randomBytes(8).toString("hex");
export const personKey = (email) => crypto.createHash("sha256").update(email).digest("hex").slice(0, 24);
const MAX_PHOTOS = 40;
const OWNER_LOCKED = ["settings_save", "tax_save", "tax_month", "tax_fix", "shift_fix", "export"];
/** This week is the day's work. Older ones hold the same as the downloads do. */
/** Looking at the day needs no more than the sign-in. Everything else in here takes the one quick face check. */
const LOOKING = ["day", "history", "overview", "week", "photo"];
const oldWeek = (p) => p?.action === "week" && /^\d{4}-\d\d-\d\d$/.test(p.day || "") && weekOf(p.day) < weekOf(dayOf(Date.now()));
const LATE_DAYS = 7; // a phone that was off or out of signal: the real time still counts, marked as sent late
const MAX_PHOTO_BYTES = 2_500_000;
const REPORTS = { damage: "Damage", injury: "Injury", time: "Time correction", other: "Something else" };

export async function readAll(store, prefix) {
  const { blobs } = await store.list({ prefix });
  const out = [];
  for (let i = 0; i < blobs.length; i += 20) {
    out.push(...await Promise.all(blobs.slice(i, i + 20).map(async (b) => ({ key: b.key, data: await store.get(b.key, { type: "json" }) }))));
  }
  return out.filter((x) => x.data);
}

/** Every bookings calendar: the owner's, then each detailer's. */
export function calendars(env, ownerName = "Owner") {
  const list = [{ cal: "owner", name: ownerName, calendarId: bookedCalendarId() }];
  for (const d of parseDetailers(env.DETAILERS).crew) {
    if (!d.owner && d.bookingsCalendarId && !list.some((c) => c.calendarId === d.bookingsCalendarId)) list.push({ cal: d.id, name: d.name, calendarId: d.bookingsCalendarId });
  }
  return list;
}

const signal = () => AbortSignal.timeout(7000);

export async function jobsBetween(cals, fromMs, toMs) {
  const reads = await Promise.all(cals.map(async (c) => ({ c, r: await listWindow(c.calendarId, fromMs, toMs, { signal: signal() }) })));
  const jobs = reads.flatMap(({ c, r }) => (r.ok ? r.events.map((e) => jobFromEvent(e, c.cal)).filter((j) => j && j.startMs >= fromMs) : []));
  jobs.sort((a, b) => a.startMs - b.startMs);
  let ok = gcalConfigured() && reads.every((x) => x.r.ok);
  const joined = joinDays(jobs, jobs);
  // The later day of a booking whose first day is before this window.
  const lost = joined.filter((j) => j.part?.[0] > 1 && !j.root);
  if (!lost.length) return { ok, jobs: joined };
  const earlier = await Promise.all([...new Set(lost.map((j) => j.cal))].map(async (cal) => {
    const r = await listWindow(cals.find((c) => c.cal === cal).calendarId, fromMs - 14 * 86_400_000, fromMs, { signal: signal() });
    ok &&= r.ok;
    return r.ok ? r.events.map((e) => jobFromEvent(e, cal)).filter(Boolean) : [];
  }));
  return { ok, jobs: joinDays(joined, earlier.flat()) };
}

export async function handle(event) {
  const env = siteEnv(event);
  const secret = env.ADMIN_SESSION_SECRET || "";
  const owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!env.GOOGLE_CLIENT_ID || secret.length < 32 || !owner) return json(503, { error: "unconfigured" });
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "crew", 120)) return json(429, { error: "slow_down" });
  if ((event.body || "").length > 4_500_000) return json(413, { error: "too_big" });
  let p;
  try { p = JSON.parse(event.body || "{}"); } catch { return json(400, { error: "bad_json" }); }

  const people = withOwner(await openStore("admin-team", { live: event.live }).get("people", { type: "json" }), owner);
  const s = sessionPerson(event, people, secret);
  if (!s) return json(401, { error: "signed_out" });
  // Taps kept on a shared phone only ever count for the person who made them.
  if (p?.who && normEmail(p.who) !== s.email) return json(409, { error: "wrong_person" });
  // Where customers' payments go, tax, paid hours, older weeks and the downloads take the second lock (docs/OWNER-LOCK.md).
  if (s.person.role === "owner" && (OWNER_LOCKED.includes(p?.action) || oldWeek(p)) && await mustUnlock(event, s, env, secret, openStore("admin-team", { live: event.live }))) return json(403, { error: "unlock" });
  if (!LOOKING.includes(p?.action) && await mustCheck(event, s, env, secret, openStore("admin-team", { live: event.live }))) return json(403, { error: "quick" });
  try {
    return json(200, await act({ p: p || {}, env, event, people, owner, giftStore: openStore("gift-locks", { live: event.live }), me: { ...s.person, email: s.email, key: personKey(s.email) }, store: openStore("crew", { live: event.live }), changes: openStore(CHANGES_STORE, { live: event.live }), feed: openStore(FEED_STORE, { live: event.live }) }));
  } catch (e) {
    if (e instanceof NoChange) return json(409, { error: e.code });
    if (e?.code === "busy") return json(409, { error: "busy" });
    if (e instanceof Refused) return json(e.code === "owner_only" || e.code === "not_yours" ? 403 : 409, { error: e.code, ...e.extra });
    console.error("crew", p?.action, String(e?.message || e).slice(0, 200));
    return json(502, { error: "failed" });
  }
}

async function act({ p, env, event, people, owner, me, store, giftStore, changes, feed }) {
  const now = Date.now();
  const today = dayOf(now);
  const isOwner = me.role === "owner";
  const cals = calendars(env, people[owner]?.name);
  const mine = isOwner ? cals : cals.filter((c) => c.cal !== "owner" && c.cal === me.detailerId);
  // The jobs that hold up this person's clock-out: their own calendar's.
  const own = cals.filter((c) => c.cal === (me.detailerId || (isOwner ? "owner" : "")));
  const cur = `current/${me.key}`;
  const ownerOnly = () => { if (!isOwner) throw new Refused("owner_only"); };
  // A phone with no signal keeps the tap and sends it later with the time it was made. The shift says so (`late`).
  const tapped = Number(p.at);
  const isLate = tapped > now - LATE_DAYS * 86_400_000 && tapped < now - 20_000;
  const when = isLate ? Math.round(tapped) : now;
  /** Runs a clock rule at the time of the tap, never before what's already on the shift. */
  const clock = (fn) => changeBlob(store, cur, (x) => {
    if (sentBefore(x)) return x;
    const t = Math.max(when, lastTime(x));
    const next = fn(x, t);
    if (goodId(p.id)) (next.taps ||= []).push(p.id);
    if (isLate) (next.late ||= []).push({ what: p.action, at: t, sent: now });
    return next;
  });
  const goodId = (x) => /^[a-f0-9]{16}$/.test(x || "");
  /** One id per tap, from the page, so a resend is never a second record. */
  const tapId = (ok = /^[a-f0-9]{16}$/) => (ok.test(p.id || "") ? p.id : newId());
  const sentBefore = (x) => goodId(p.id) && Boolean(x?.taps?.includes(p.id));
  /** Clock taps sent again after their shift ended must not touch the next one. */
  const doneShifts = async () => (await Promise.all([dayOf(when), addDays(dayOf(when), -1)].map((d) => readAll(store, `shift/${d}/${me.key}/`)))).flat().map((x) => x.data);
  const oldTap = async () => isLate && goodId(p.id) && (await doneShifts()).some(sentBefore);
  const oops = (e) => console.error("crew sync", String(e?.message || e).slice(0, 200));
  /** Work for GoHighLevel that can finish after the answer has gone out. */
  const later = async (fn) => { try { await event.after?.(fn().catch(oops)); } catch (e) { oops(e); } };
  const idOf = (job) => (job.root || job.ref).slice((job.root || job.ref).indexOf(":") + 1);
  const passOn = async (job, what) => {
    const ref = job.root || job.ref;
    try {
      if (!(await queueSync(store, changeBlob, env, { ...job, ref, id: idOf(job) }, what, now))) return;
      // The booking first, if it is still waiting: its card has to be there to move.
      await later(async () => { if (ghlOn(env)) await tryNow(feed, env, `job/${idOf(job)}`); await syncOne(store, changeBlob, env, ref, Date.now(), feed); });
    } catch (e) { oops(e); }
  };
  /** The customer cancelled: the card goes to Cancelled, which stops every reminder. No message goes out. */
  const cancelled = async (job) => {
    if (await feedCancel(feed, env, idOf(job), now).catch((e) => { oops(e); return false; })) await later(() => tryNow(feed, env, `job/${idOf(job)}`));
    else await passOn(job, { stage: "cancelled" });
  };
  /** A job that didn't happen. `kind` is the reason picked: cancelled, one of CANT, which texts the customer, or our_fault, whose text the owner reads and sends. Anything else is a task for the owner. */
  const missed = (job) => (p.kind === "cancelled" ? cancelled(job)
    : p.kind === "our_fault" ? sorryNew(feed, env, { id: idOf(job), phone: job.phone, name: job.name, slotMs: job.startMs, by: me.name || me.email }, now).catch(oops)
    : passOn(job, { notDone: true, tag: Object.hasOwn(CANT, p.kind || "") && now - when < SORRY_MS ? CANT[p.kind] : NOT_DONE }));
  /** Schedules don't run on a Deploy Preview, so there the open app does ghl-sync's and crew-sync's work. */
  const catchUp = async () => {
    if (event.live || !ghlOn(env)) return;
    await later(async () => {
      if (isOwner && gcalConfigured()) await follow(feed, env, { stop: Date.now() + 5000 }).catch(oops);
      await drain(feed, env, { stop: Date.now() + 8000, tell: tellStuck(env) });
      for (const { data } of (await readAll(store, "sync/")).filter((x) => !x.data.emptyAt && !(x.data.next > Date.now())).slice(0, 10)) await syncOne(store, changeBlob, env, data.ref, Date.now(), feed);
    });
  };
  const paidUp = (job, rec) => { const m = money(job, rec); return m.due === 0 || (m.due === null && m.paid > 0); };
  const settings = async () => (await store.get("settings", { type: "json" })) || {};
  const taxSet = (await settings()).tax || {};
  /** Every day of one booking shares one record, kept under its first day. How each later day ended is in `parts`. */
  const record = (job) => store.get(`job/${job.root || job.ref}`, { type: "json" });
  const lastDay = (job) => !job.part || job.part[0] === job.part[1];
  const day = (job, r) => (job.root ? r?.parts?.[job.ref] : r) || {};
  /** Tells GoHighLevel once the work is done, which on a longer job is its last day. */
  const doneNews = async (job, rec) => {
    if (!workDone(rec)) return;
    // The customer's photos and care guide, later (_aftercare.mjs). Never holds up the tap.
    await queueAftercare(store, env, job, rec, now).catch((e) => console.error("aftercare queue", String(e?.message || e).slice(0, 120)));
    await passOn(job, { stage: paidUp(job, rec) ? "paid" : "completed" });
  };

  /** A later day whose first day can't be found (deleted, moved, calendar trouble) is what it was when it was started. */
  const whole = async (job) => {
    if (!(job.part?.[0] > 1) || job.root) return job;
    const was = await store.get(`later/${job.ref}`, { type: "json" });
    return was ? { ...was, startMs: job.startMs, endMs: job.endMs, day: job.day } : job;
  };
  /** The job, straight from a calendar this person may read. */
  const jobFor = async (ref) => {
    if (!validRef(ref)) throw new Refused("no_job");
    const [cal, id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
    const c = mine.find((x) => x.cal === cal);
    if (!c) throw new Refused("not_yours");
    const r = await gcalRequest("GET", c.calendarId, `/${encodeURIComponent(id)}`, { signal: signal() });
    const job = r.ok ? jobFromEvent(r.data, cal) : null;
    if (job && !(job.part?.[0] > 1)) return job;
    if (job) {
      const w = await listWindow(c.calendarId, job.startMs - 14 * 86_400_000, job.startMs, { signal: signal() });
      if (!w.ok) throw new Refused("calendar_down");
      return whole(joinDays([job], w.events.map((e) => jobFromEvent(e, cal)).filter(Boolean))[0]);
    }
    // Taken off the calendar after it was started: the record still holds it.
    const later = await store.get(`later/${ref}`, { type: "json" });
    if (later) return { ...later, gone: true };
    const rec = await store.get(`job/${ref}`, { type: "json" });
    if (rec?.job) return { ...rec.job, gone: true };
    throw new Refused(r.status === 404 || r.status === 410 || r.ok ? "no_job" : "calendar_down");
  };
  const kept = (job) => ({ ref: job.ref, cal: job.cal, title: job.title, name: job.name, phone: job.phone, address: job.address, day: job.day, startMs: job.startMs, endMs: job.endMs, totalCents: job.totalCents, ...(job.tax ? { tax: job.tax } : {}), paidOnline: job.paidOnline, vehicles: job.vehicles, price: [], arrival: [], notes: "", ...(job.part ? { part: job.part, root: job.root } : {}) });
  /** `fn` gets the record, and this day's own part of it (the same thing unless the job runs over days). */
  const saveJob = (job, fn) => changeBlob(store, `job/${job.root || job.ref}`, (rec) => {
    const next = rec || { ref: job.root || job.ref, payments: [], photos: [], status: "open" };
    if (!job.gone && (!job.root || !next.job)) next.job = { ...kept(job), ref: next.ref };
    fn(next, job.root ? ((next.parts ||= {})[job.ref] ||= { status: "open", part: job.part }) : next);
    return next;
  });
  /** A detailer changes a job only while it's their open one. The owner, any time. */
  const mustBeOpen = async (ref) => {
    if (isOwner) return;
    if (openJob(await store.get(cur, { type: "json" }))?.ref !== ref) throw new Refused("start_job_first");
  };
  /** The same, but what was done while the job was open still counts if the shift was ended before it got here. */
  const mustHaveBeenOpen = async (ref) => {
    const then = tapped > now - LATE_DAYS * 86_400_000 && tapped <= now;
    if (then && (await doneShifts()).some((x) => x.jobs.some((j) => j.ref === ref && j.start <= tapped && tapped <= (j.end || x.out)))) return;
    await mustBeOpen(ref);
  };
  const view = (job, rec) => ({ ...job, status: day(job, rec).status || "open", outcome: day(job, rec).outcome || "", photos: rec?.photos || [], note: rec?.note || "", asked: rec?.asked ? rec.asked.by : "", payments: rec?.payments || [], money: money(job, rec), tax: taxView(job, rec, taxSet),
    // Paid at PayPal, but the money isn't here yet. Not counted anywhere until it is.
    texts: allowed(env, job), // off the test list, the app must not promise them one
    pendingCents: (rec?.links || []).reduce((n, l) => n + (l.pending && !l.end ? l.amountCents + l.tipCents : 0), 0) });
  const withRecords = (jobs) => Promise.all(jobs.map(async (x) => { const j = await whole(x); return view(j, await settled(j)); }));
  /** The record with every Stripe and PayPal payment on it that has gone through by now. */
  const settled = async (job, o = {}) => {
    const had = await record(job), rec = await settle({ store, giftStore, env, rec: had, now, ...o });
    if ((rec?.payments.length || 0) > (had?.payments.length || 0) && paidUp(job, rec)) await doneNews(job, rec);
    return rec;
  };
  const tellOwner = async (subject, lines) => {
    if (!env.RESEND_API_KEY) return false;
    const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return (await sendMail(env.RESEND_API_KEY, env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>", owner, { subject, html: lines.map((l) => `<p>${esc(l)}</p>`).join("") })) === "ok";
  };
  const report = async (type, words, job = null) => {
    const r = { id: type === p.type ? tapId() : newId(), type, words, at: when, by: me.name || me.email, person: me.key, ref: job?.ref || "", job: job ? `${job.name}, ${job.day}` : "", done: false };
    await store.setJSON(`report/${today}/${r.id}`, r);
    r.emailed = await tellOwner(`${REPORTS[type] || "Report"} from ${r.by}`, [r.job, words].filter(Boolean)).catch(() => false);
    return r;
  };
  /** A clock time sent well after it was made is for the owner to see, not to take on trust. */
  const lateNews = async (label, at) => {
    if (!isLate || now - tapped < 15 * 60_000) return;
    const t = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
    const id = newId();
    await store.setJSON(`report/${today}/${id}`, { id, type: "time", words: `${label} at ${t(at)} reached us ${t(now)} (sent late). Check it looks right.`, at: now, by: me.name || me.email, person: me.key, ref: "", job: "", done: false });
  };
  const finishShift = async (shift) => {
    // Saved before the clock is cleared: if the second write fails, the next try saves the same one again.
    await store.setJSON(`shift/${shift.day}/${me.key}/${shift.id}`, { ...shift, name: me.name || me.email });
    await changeBlob(store, cur, (x) => (x?.id === shift.id ? null : x));
  };
  /** The open shift. One that has its end written but wasn't put away yet is put away first. */
  const openShift = async () => {
    const x = await store.get(cur, { type: "json" });
    if (!x?.out) return x;
    await finishShift(x);
    return null;
  };

  const taxMonth = async (want) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(want || "") && want <= today.slice(0, 7) ? want : today.slice(0, 7);
    const from = `${month}-01`, next = `${addDays(from, 31).slice(0, 7)}-01`;
    const [{ ok, jobs }, recs] = await Promise.all([jobsBetween(cals, dayStart(from), dayStart(next)), readAll(store, "job/")]);
    return { month, calendar: ok, checked: SALES_TAX.checked, ...monthTax({ recs: recs.map((x) => x.data), jobs, inMonth: (d) => d.slice(0, 7) === month, dayOf, today }) };
  };

  switch (p.action) {
    // ---- what the page opens with ----
    case "day": {
      const [shift, set, finished] = await Promise.all([openShift(), settings(), readAll(store, `shift/${today}/${me.key}/`)]);
      // A shift left open overnight still answers for its own day's jobs.
      const from = shift && shift.day < today ? shift.day : today;
      const { ok, jobs } = await jobsBetween(own, dayStart(from), dayStart(today, 8));
      const seen = await withRecords(jobs);
      await catchUp();
      const open = openJob(shift);
      if (open && !seen.some((j) => j.ref === open.ref)) seen.unshift(await jobFor(open.ref).then(async (j) => view(j, await settled(j))));
      return { now, today, texts: ghlOn(env), calendar: ok, linked: own.length > 0, shift, onBreak: onBreak(shift), openJob: open?.ref || "", jobs: seen,
        finished: finished.map((x) => ({ ...x.data, minutes: shiftMinutes(x.data) })), methods: METHODS,
        pay: { venmo: set.venmo || "", zelle: set.zelle || "", cashapp: set.cashapp || "", paypal: set.paypal || "", card: stripeOn(env, event.live), paypalOn: paypalOn(env, event.live) }, reviewUrl: set.reviewUrl || "" };
    }
    case "history": {
      const job = await jobFor(p.ref);
      if (!job.phone) return { jobs: [] };
      // Every calendar, but only this customer's phone number, and only what helps with the car.
      const { ok, jobs } = await jobsBetween(cals, now - 2 * 365 * 86_400_000, job.startMs);
      const same = jobs.filter((j) => j.phone === job.phone && j.ref !== job.ref && !j.root && j.ref !== job.root).reverse().slice(0, 12);
      return { ok, jobs: await Promise.all(same.map(async (j) => {
        const rec = await record(j);
        return { day: j.day, title: j.title, by: cals.find((c) => c.cal === j.cal)?.name || "", vehicles: j.vehicles, note: rec?.note || "", address: j.address };
      })) };
    }

    // ---- the clock ----
    case "clock_in": {
      const open = await openShift();
      if (sentBefore(open)) return { shift: open }; // already here in good time, only the answer was lost
      const past = await doneShifts();
      if (past.some(sentBefore)) return { shift: await store.get(cur, { type: "json" }) };
      const before = Math.max(0, ...past.map((x) => x.out || 0));
      const shift = await clock((x, t) => clockIn(x, { id: newId(), now: Math.max(t, before), person: me.key }));
      await lateNews("Clock in", shift.in);
      return { shift };
    }
    case "break_start":
    case "break_end": {
      if (await oldTap()) return { shift: await store.get(cur, { type: "json" }) };
      return { shift: await clock((x, t) => (p.action === "break_start" ? startBreak : endBreak)(x, t)) };
    }
    case "job_start": {
      const job = await jobFor(p.ref);
      if (day(job, await record(job)).status === "closed") throw new Refused("job_closed");
      const shift = await clock((x, t) => startJob(x, p.ref, t));
      const askable = job.name && await mayAsk(store, { ref: job.root || job.ref, job }, now);
      await saveJob(job, (r, d) => { if (askable === false) r.asked ||= { at: now, by: "before" }; d.startedAt ||= when; d.by = me.name || me.email; (r.workers ||= {})[me.key] = me.name || me.email; });
      // So this day can still be closed if it's taken off the calendar.
      if (job.root) await store.setJSON(`later/${job.ref}`, kept(job));
      await passOn(job, { stage: "in progress" });
      return { shift };
    }
    case "on_way": {
      const job = await jobFor(p.ref);
      if (day(job, await record(job)).status === "closed") throw new Refused("job_closed");
      // Tried once, now: a text saying we're on the way must never go out late. Anything but "sent" means reach them by hand.
      let said = "off";
      if (ghlOn(env)) try { said = await tagCustomer(env, job, ON_WAY); } catch (e) { said = "failed"; console.error("crew on_way", String(e?.message || e).slice(0, 200)); }
      return { onWay: said === "tagged" || said === "there" ? "sent" : said };
    }
    case "job_complete": {
      const job = await jobFor(p.ref);
      const shift = await store.get(cur, { type: "json" });
      closeJob(structuredClone(shift), p.ref, now, "done"); // refuses before anything is written
      const why = clean(p.unpaidReason, 300);
      await settled(job);
      const rec = await saveJob(job, (r, d) => {
        if (d.status === "closed") return;
        const m = money(job, r);
        if (m.due !== 0 && !(m.due === null && m.paid > 0) && !why && lastDay(job)) throw new Refused("not_paid", { due: m.due });
        Object.assign(d, { status: "closed", outcome: "done", closedAt: when, unpaidReason: why });
        if (p.note !== undefined) r.note = clean(p.note, 1000);
      });
      const next = await clock((x, t) => closeJob(x, p.ref, t, "done"));
      await doneNews(job, rec);
      if (why) await report("other", `Finished, but not paid: ${why}`, job);
      return { shift: next };
    }
    case "job_cant": {
      const why = clean(p.reason, 500);
      if (!why) throw new Refused("say_why");
      const job = await jobFor(p.ref);
      const shift = await store.get(cur, { type: "json" });
      if (!shift) throw new Refused("clock_in_first");
      const open = openJob(shift);
      if (open?.ref === p.ref) closeJob(structuredClone(shift), p.ref, now, "cant");
      if (day(job, await record(job)).status !== "closed") {
        await saveJob(job, (r, d) => { closeLinks(r); Object.assign(d, { status: "closed", outcome: "cant", closedAt: when, cantReason: why, by: me.name || me.email }); });
        await settled(job, { cancel: true }); // Stripe's page for it, too
        await report("other", `Couldn't finish this job: ${why}`, job);
        await missed(job);
      }
      return { shift: open?.ref === p.ref ? await clock((x, t) => closeJob(x, p.ref, t, "cant")) : shift };
    }
    case "clock_out": {
      const shift = await openShift();
      if (await oldTap()) return { shift };
      if (!shift) throw new Refused("clock_in_first");
      const { ok, jobs } = await jobsBetween(own, dayStart(shift.day), dayStart(shift.day, 1));
      const left = (await withRecords(jobs)).filter((j) => j.status !== "closed");
      // Checked against the shift as it is now, so a job started or a time fixed meanwhile isn't lost.
      const done = await changeBlob(store, cur, (x) => {
        if (x?.id !== shift.id) throw new Refused("clock_in_first");
        const t = Math.max(when, lastTime(x));
        const d = clockOut(x, left, t);
        if (isLate) (d.late ||= []).push({ what: "clock_out", at: t, sent: now });
        if (goodId(p.id)) (d.taps ||= []).push(p.id);
        // A calendar that can't be read never keeps someone on the clock. The owner sees it wasn't checked.
        if (!ok && own.length) d.unchecked = true;
        return d;
      });
      await finishShift(done);
      await lateNews("Clock out", done.out);
      return { shift: null, finished: { ...done, minutes: shiftMinutes(done) } };
    }

    // ---- money ----
    case "pay": {
      await mustHaveBeenOpen(p.ref);
      const job = await jobFor(p.ref);
      const amountCents = cents(p.amount), tipCents = cents(p.tip);
      if (!Object.hasOwn(METHODS, p.method) || p.method === "card" || p.method === "gift") throw new Refused("pick_method");
      if (amountCents === null || tipCents === null || amountCents + tipCents <= 0) throw new Refused("bad_amount");
      const id = tapId(/^[a-z0-9-]{8,40}$/i);
      let added;
      const rec = await saveJob(job, (r) => {
        added = !r.payments.some((x) => x.id === id);
        if (!added) return; // the same tap twice
        closeLinks(r); // in the same write, so a PayPal approval after this one takes nothing
        r.payments.push({ id, method: p.method, amountCents, tipCents, note: clean(p.note, 200), at: when, by: me.name || me.email, proof: "by hand" });
        stampTax(r);
      });
      // Taken by hand (perhaps with no signal) after PayPal's payment was already in.
      const sum = money(job, rec);
      if (added && amountCents && sum.total !== null && sum.paid > sum.total && rec.payments.some((x) => ["paypal", "stripe"].includes(x.proof) && x.method !== "gift" && x.amountCents)) await report("other", "Paid twice. A payment was marked by hand after a card, PayPal or Venmo payment for this job had gone through. Refund one of them.", job);
      if (paidUp(job, rec)) await doneNews(job, rec);
      // A code still up must not take this money again.
      return { job: view(job, waiting(rec) ? await settled(job, { cancel: true }) : rec) };
    }
    case "pay_void": {
      await mustHaveBeenOpen(p.ref);
      const job = await jobFor(p.ref);
      const rec = await saveJob(job, (r) => {
        const x = r.payments.find((y) => y.id === p.id);
        if (!x) throw new Refused("no_payment");
        if (x.proof === "stripe") throw new Refused("stripe_payment");
        if (x.proof === "paypal") throw new Refused("paypal_payment");
        x.void ||= { at: now, by: me.name || me.email };
      });
      return { job: view(job, rec) };
    }
    case "set_total": {
      await mustHaveBeenOpen(p.ref);
      const job = await jobFor(p.ref);
      const total = cents(p.total);
      if (!total) throw new Refused("bad_amount");
      if (!isOwner && job.totalCents !== null) throw new Refused("owner_only");
      // A code still up has the old price on it.
      const had = await settled(job, { cancel: true });
      const moving = (r) => { if (r?.links?.some((l) => !l.end && l.take && !l.pending) || r?.cards?.some((c) => !c.end)) throw new Refused("busy"); };
      moving(had);
      // With the state switched on, what's typed is the price before tax. Otherwise it's the total, as it always was.
      const rec = await saveJob(job, (r) => {
        moving(r);
        closeLinks(r);
        const { rateBp } = rateFor(job, r, taxSet);
        delete r.tax;
        if (rateBp) r.tax = priced(total, rateBp);
        r.totalCents = r.tax?.totalCents ?? total;
        (r.totals ||= []).push({ total: r.totalCents, at: now, by: me.name || me.email });
      });
      return { job: view(job, rec) };
    }
    case "card_start": {
      await mustBeOpen(p.ref);
      if (!stripeOn(env, event.live)) throw new Refused("no_stripe");
      const job = await jobFor(p.ref);
      const amountCents = cents(p.amount), tipCents = cents(p.tip);
      if (amountCents === null || tipCents === null || amountCents + tipCents < 50) throw new Refused("bad_amount");
      // One live code at a time, so nobody can pay twice. If the last one was paid after all, that's the answer.
      const had = await record(job), rec = await settled(job, { cancel: true, all: true });
      if ((rec?.payments.length || 0) > (had?.payments.length || 0)) return { paid: true, job: view(job, rec) };
      if (rec?.giftWait?.length) throw new Refused("busy");
      stillPaying(rec);
      const { due } = money(job, rec);
      if (due !== null && amountCents > due) throw new Refused("bad_amount");
      const session = await makeSession(env, { ref: job.root || job.ref, amountCents, tipCents, tax: { cents: taxShare(job, rec, amountCents), rateBp: taxIn(job, rec).rateBp }, now, more: { success_url: `${siteUrl(env, requestHost(event))}/` } });
      await store.setJSON(`cards/${job.root || job.ref}`, { at: now });
      try {
        await saveJob(job, (r) => { stillPaying(r); closeLinks(r); (r.cards ||= []).push({ id: session.id, at: now, by: me.name || me.email }); });
      } catch (e) { // a PayPal payment went through on another phone meanwhile: this code must never be paid
        await dropSession(env, session.id);
        throw e;
      }
      await store.setJSON(`cards/${job.root || job.ref}`, { at: now }); // again: crew-sync may have cleared it in between
      return { url: session.url, session: session.id };
    }
    case "card_check": {
      const job = await jobFor(p.ref);
      const rec = await record(job);
      // Only a session this job started, so one payment can't be claimed on two jobs.
      if (!rec?.cards?.some((c) => c.id === p.session)) throw new Refused("no_payment");
      const next = await settled(job);
      const end = next.cards.find((c) => c.id === p.session).end;
      return end === "paid" ? { paid: true, job: view(job, next) } : { paid: false, expired: end === "expired" };
    }

    // ---- the customer's own phone: tip, then Stripe, PayPal or Venmo (_crewpay.mjs) ----
    // paypal_start is the same thing from a phone still on last week's app.
    case "checkout_start":
    case "paypal_start": {
      await mustBeOpen(p.ref);
      const old = p.action === "paypal_start";
      if (!paypalOn(env, event.live) && (old || !stripeOn(env, event.live))) throw new Refused(old ? "no_paypal" : "no_online");
      const job = await jobFor(p.ref);
      const amountCents = cents(p.amount), tipCents = cents(p.tip);
      // Only a tip: they pick it on their phone, so nothing to pay yet is fine.
      if (amountCents === null || tipCents === null || (amountCents + tipCents < MIN_CENTS && (old || amountCents))) throw new Refused("bad_amount");
      // One live code at a time, of either kind. If the last one was paid after all, that's the answer.
      const had = await record(job), rec = await settled(job, { cancel: true, all: true });
      if ((rec?.payments.length || 0) > (had?.payments.length || 0)) return { paid: true, job: view(job, rec) };
      const ready = (r) => {
        stillPaying(r);
        if (waiting(r)) throw new Refused("busy");
        const { due } = money(job, r);
        if (due !== null && amountCents > due) throw new Refused("bad_amount");
      };
      ready(rec || { payments: [] });
      const root = job.root || job.ref, { t, link } = newLink({ amountCents, tipCents, tipSet: tipCents > 0 || p.tipSet === true, tax: { cents: taxShare(job, rec, amountCents), rateBp: taxIn(job, rec).rateBp }, by: me.name || me.email, now });
      if (tipCents > tipMax(tipBase({ payments: [], ...rec, job }, link))) throw new Refused("bad_tip");
      await store.setJSON(linkKey(t), { ref: root, id: link.id });
      await store.setJSON(`cards/${root}`, { at: now });
      await saveJob(job, (r) => { closeLinks(r); ready(r); (r.links ||= []).push(link); });
      await store.setJSON(`cards/${root}`, { at: now }); // again: crew-sync may have cleared it in between
      return { url: `${siteUrl(env, requestHost(event))}/pay?t=${t}`, session: link.id };
    }
    case "checkout_check":
    case "checkout_close":
    case "paypal_check":
    case "paypal_close": {
      const job = await jobFor(p.ref);
      const mine = (r) => r?.links?.find((l) => l.id === p.session);
      let rec = await record(job);
      if (!mine(rec)) throw new Refused("no_payment");
      // Closing asks Stripe and PayPal first: paid a second ago is paid, not closed.
      rec = await settled(job, { cancel: p.action.endsWith("_close") && !mine(rec).end });
      const l = mine(rec), state = stateOf(l, now), pay = state === "paid" && rec.payments.find((x) => x.id === l.pay);
      return { paid: state === "paid", state, ...(state === "open" ? { step: stepOf(l) } : {}), ...(pay ? { got: { method: pay.method, amountCents: pay.amountCents, tipCents: pay.tipCents } } : {}), job: view(job, rec) };
    }
    /** The detailer is showing their own review code: the customer's page won't ask again, nor anyone for six months. */
    case "review_asked": {
      const job = await jobFor(p.ref);
      const rec = await saveJob(job, (r) => { r.asked ||= { at: when, by: "crew" }; });
      await reviewShown(store, rec, when);
      return { job: view(job, rec) };
    }

    // A gift card for this job. The code is checked in Stripe, and the amount comes off there first.
    case "gift_check":
    case "gift_use": {
      await mustBeOpen(p.ref);
      if (limited(event, "crew-gift", 15)) throw new Refused("slow_down");
      const secret = giftSecret();
      if (!env.STRIPE_SECRET_KEY || !secret) throw new Refused("no_gift");
      // The code only: a payment id is for the owner's own lookup page.
      if (/^\s*pi_/i.test(p.code || "")) throw new Refused("bad_code");
      const job = await jobFor(p.ref);
      const stripe = stripeFor(env);
      const hit = await findCard(stripe, p.code, secret);
      if (hit.error) throw new Refused(hit.error === "bad_code" ? "bad_code" : "card_not_found");
      const usable = (card) => { if (card.status !== "active" || isExpired(card, cincinnatiDay(now))) throw new Refused("card_not_active"); };
      if (p.action === "gift_check") {
        const pi = await stripe.paymentIntents.retrieve(hit.pi.id), card = cardFromMeta(pi.metadata);
        usable(card);
        return { card: { balanceCents: card.balanceCents, last4: pi.metadata.gift_last4 || "" } };
      }
      const root = job.root || job.ref;
      // One payment per try and card: the same try with another card is another payment.
      const id = personKey(`${tapId()}:${hit.pi.id}`).slice(0, 16);
      const amountCents = cents(p.amount);
      // Another card's deduction that hasn't been heard from yet changes what's due.
      const known = await settled(job, { all: true });
      if (known?.giftWait?.some((x) => x.id !== id)) throw new Refused("busy");
      if (known && waiting({ ...known, giftWait: [] })) await settled(job, { cancel: true }); // a code still up would take the same money
      const g = { id, pi: hit.pi.id, req: `crew_${id}_${personKey(root).slice(0, 12)}`, last4: hit.pi.metadata?.gift_last4 || "", at: now, by: me.name || me.email };
      // Written down first, so a deduction whose answer is lost still finds its way onto the job (_cards.mjs).
      let sent = false;
      await store.setJSON(`cards/${root}`, { at: now });
      const noted = await saveJob(job, (r) => {
        const same = r.payments.find((x) => x.id === id);
        sent = same?.method === "gift";
        if (sent) return;
        if (same || (goodId(p.id) && r.payments.some((x) => x.id === p.id))) throw new Refused("bad_amount"); // that id is another payment's
        stillPaying(r);
        closeLinks(r);
        const { due } = money(job, r);
        if (!amountCents || (due !== null && amountCents > due)) throw new Refused("bad_amount");
        if (!r.giftWait?.some((x) => x.id === id)) (r.giftWait ||= []).push(g);
      });
      await store.setJSON(`cards/${root}`, { at: now }); // again: crew-sync may have cleared it in between
      if (sent) return { job: view(job, noted) };
      const forget = () => saveJob(job, (r) => giftDone(r, g, 0));
      const took = await withCard(giftStore, g.pi, () => stripe.paymentIntents.retrieve(g.pi), async (pi, book) => {
        if (book.used(g.req)) return book.used(g.req);
        const card = cardFromMeta(pi.metadata);
        usable(card);
        if (amountCents > card.balanceCents) throw new Refused("card_too_low");
        await book.spend(g.req, amountCents, () => takeOff(stripe, pi, { amountCents, note: `${job.day} job`, requestId: g.req, day: cincinnatiDay(now) }));
        return amountCents;
      }).catch(async (e) => { if (e instanceof Refused) await forget(); throw e; });
      const rec = await saveJob(job, (r) => giftDone(r, g, took));
      if (!paidUp(job, rec)) return { job: view(job, rec) };
      await doneNews(job, rec);
      return { job: view(job, await settled(job, { cancel: true })) };
    }

    // ---- notes, photos, reports, miles ----
    case "note": {
      const job = await jobFor(p.ref);
      return { job: view(job, await saveJob(job, (r) => { r.note = clean(p.note, 1000); })) };
    }
    case "photo_add": {
      const job = await jobFor(p.ref);
      const kind = ["before", "after", "damage"].includes(p.kind) ? p.kind : "before";
      const buf = Buffer.from(String(p.data || ""), "base64");
      if (buf.length < 200 || buf.length > MAX_PHOTO_BYTES || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Refused("bad_photo");
      const have = await record(job);
      if (have?.photos?.some((x) => x.id === p.id)) return { job: view(job, have) }; // sent twice
      if ((have?.photos || []).length >= MAX_PHOTOS) throw new Refused("too_many_photos");
      const id = tapId();
      await store.setJSON(`photo/${job.root || job.ref}/${id}`, { mime: "image/jpeg", data: buf.toString("base64") });
      const rec = await saveJob(job, (r) => { if (!r.photos.some((x) => x.id === id)) r.photos.push({ id, kind, at: when, by: me.name || me.email }); });
      // Damage stays in the app: the shared photo folder is picked over for posts.
      if (kind !== "damage") await passOn(job, { photo: { id, kind } });
      return { job: view(job, rec) };
    }
    case "photo": {
      const job = await jobFor(p.ref);
      if (!/^[a-f0-9]{16}$/.test(p.id || "")) throw new Refused("no_photo");
      const x = await store.get(`photo/${job.root || job.ref}/${p.id}`, { type: "json" });
      if (!x) throw new Refused("no_photo");
      return x;
    }
    case "report": {
      const words = clean(p.words, 1500);
      if (!words || !Object.hasOwn(REPORTS, p.type)) throw new Refused("say_why");
      const r = await report(p.type, words, p.ref ? await jobFor(p.ref) : null);
      return { ok: true, emailed: r.emailed };
    }
    case "miles_add": {
      const miles = Number(p.miles);
      const from = clean(p.from, 160), to = clean(p.to, 160), purpose = clean(p.purpose, 200);
      const day = /^\d{4}-\d\d-\d\d$/.test(p.day || "") && p.day <= today && p.day >= addDays(today, -31) ? p.day : today;
      if (!(miles > 0 && miles <= 500) || !from || !to || !purpose) throw new Refused("fill_all");
      const id = tapId();
      await store.setJSON(`miles/${day}/${me.key}/${id}`, { id, day, name: me.name || me.email, person: me.key, from, to, purpose, miles: Math.round(miles * 10) / 10, at: now });
      return { ok: true };
    }
    case "week": {
      const start = weekOf(/^\d{4}-\d\d-\d\d$/.test(p.day || "") ? p.day : today);
      const w = await week(store, start, isOwner ? null : me.key, isOwner ? null : await store.get(cur, { type: "json" }));
      return { start, end: addDays(start, 6), ...w, ...(isOwner ? {} : { payments: undefined, tips: w.payments.filter((x) => x.tipCents).map((x) => ({ at: x.at, tipCents: x.tipCents, method: x.method, customer: x.customer })) }) };
    }

    // ---- the owner ----
    case "overview": {
      ownerOnly();
      await catchUp();
      const [{ ok, jobs }, set, reports, links, asked, ghl] = await Promise.all([jobsBetween(cals, dayStart(today), dayStart(today, 8)), settings(), readAll(store, "report/"), syncState(store, readAll, env), openChanges(changes, now), feedState(feed, env, now).catch((e) => { oops(e); return { mode: "off", confirm: [], quotes: [], sorry: [], cards: [], waiting: 0, error: "" }; })]);
      links.ghl = { ...links.ghl, ...ghl, waiting: links.ghl.waiting + ghl.waiting, error: links.ghl.error || ghl.error };
      const team = await Promise.all(Object.entries(people).map(async ([email, x]) => {
        const shift = await store.get(`current/${personKey(email)}`, { type: "json" });
        return { key: personKey(email), name: x.name || email, role: x.role, shift, onBreak: onBreak(shift), minutes: shift ? shiftMinutes(shift, now) : null };
      }));
      const list = (await withRecords(jobs)).map((j) => ({ ...j, who: cals.find((c) => c.cal === j.cal)?.name || "" }));
      return { now, today, calendar: ok, team, jobs: list, settings: set, taxInfo: { ...SALES_TAX, rates: undefined, counties: SALES_TAX.rates.filter((x, i, all) => SALES_TAX.states[x.state].byCounty && all.findIndex((y) => y.state === x.state && y.county === x.county) === i).map((x) => `${x.state}:${x.county}`) }, links: { ...links, card: stripeOn(env, event.live), paypal: paypalOn(env, event.live), cardMode: stripeMode(env), paypalMode: paypalMode(env), site: event.live ? "live" : "test" }, methods: METHODS, changes: asked.map((c) => ({ ...c, who: cals.find((x) => x.cal === c.cal)?.name || "" })), reports: reports.map((r) => r.data).filter((r) => !r.done).sort((a, b) => b.at - a.at).slice(0, 50) };
    }
    /** A customer asked for another time (_changes.mjs). Yes moves the booking and emails them; no only emails them. */
    case "change_decide": {
      ownerOnly();
      const asked = /^[a-f0-9]{24}$/.test(p.id || "") ? await changes.get(`change/${p.id}`, { type: "json" }) : null;
      const said = await decideChange(changes, { id: p.id, at: Number(p.at), yes: p.yes === true }, now);
      // The card gets the new time and its reminders start over. Two steps, so the second is ghl-sync's.
      if (said.state === "approved" && asked && await feedMove(feed, env, asked.eventId, asked.toMs, { yes: true, mailed: said.mailed }, now).catch((e) => { oops(e); return false; })) await later(() => tryNow(feed, env, `job/${asked.eventId}`));
      return said;
    }
    /** A text only the owner starts (_ownertexts.mjs). Without `send` it only shows the words. */
    case "owner_text": {
      ownerOnly();
      const phone = String(p.phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      if (p.what === "winback" && phone.length !== 10) throw new Refused("bad_phone");
      const r = await ownerText({ store: feed, env, what: p.what, id: String(p.id || ""), phone, send: p.send === true, now });
      if (r.sent && p.what === "confirm") await later(() => tryNow(feed, env, `job/${p.id}`));
      return r;
    }
    case "quote_close": {
      ownerOnly();
      if (!/^[a-f0-9]{32}$/.test(p.id || "") || !(await closeLead(feed, p.id, now))) throw new Refused("not_found");
      return { ok: true };
    }
    /** The apology isn't needed: the owner called, or it's settled. */
    case "sorry_close": {
      ownerOnly();
      if (!/^[\w-]{1,200}$/.test(p.id || "") || !(await closeSorry(feed, p.id, now))) throw new Refused("not_found");
      return { ok: true };
    }
    case "report_done": {
      ownerOnly();
      const hit = (await store.list({ prefix: "report/" })).blobs.find((b) => b.key.endsWith(`/${p.id}`));
      if (!hit || !/^[a-f0-9]{16}$/.test(p.id || "")) throw new Refused("not_found");
      await changeBlob(store, hit.key, (r) => ({ ...r, done: true, doneAt: now }));
      return { ok: true };
    }
    case "job_close": {
      ownerOnly();
      const job = await jobFor(p.ref);
      const why = clean(p.reason, 300);
      if (!why && !p.done) throw new Refused("say_why");
      const outcome = p.done ? "owner-done" : "owner";
      const was = day(job, await record(job)).status === "closed";
      const rec = await saveJob(job, (r, d) => { if (d.status !== "closed") Object.assign(d, { status: "closed", outcome, closedAt: now, cantReason: why, by: me.name }); });
      // Only a reason picked from the list says anything to GoHighLevel: the owner is the one closing it.
      if (p.done) await doneNews(job, rec);
      else if (p.kind && !was) await missed(job);
      return { job: view(job, rec) };
    }
    /** Fix someone's times, or end a shift they left open. The old times stay in `edits`. */
    case "shift_fix": {
      ownerOnly();
      const why = clean(p.reason, 300);
      const inMs = Number(p.in), outMs = Number(p.out);
      if (!why) throw new Refused("say_why");
      if (!(inMs > 0 && outMs > inMs && outMs - inMs <= 24 * 3600_000 && outMs <= now + 60_000)) throw new Refused("bad_times");
      if (!/^[a-f0-9]{24}$/.test(p.person || "") || !/^[a-f0-9]{16}$/.test(p.id || "")) throw new Refused("not_found");
      const fix = (x) => {
        const edits = [...(x.edits || []), { in: x.in, out: x.out || null, by: me.name || me.email, at: now, why }];
        const inside = (l) => l.map((b) => ({ ...b, start: Math.min(Math.max(b.start, inMs), outMs), end: Math.min(Math.max(b.end || outMs, inMs), outMs) }));
        return { ...x, in: inMs, out: outMs, breaks: inside(x.breaks), jobs: x.jobs.map((j) => ({ ...j, end: j.end || outMs })), edits };
      };
      const live = await store.get(`current/${p.person}`, { type: "json" });
      if (live?.id === p.id) {
        const who = Object.entries(people).find(([e]) => personKey(e) === p.person)?.[1];
        await store.setJSON(`shift/${live.day}/${p.person}/${live.id}`, { ...fix(live), name: who?.name || "" });
        await changeBlob(store, `current/${p.person}`, (x) => (x?.id === p.id ? null : x));
        return { ok: true };
      }
      const key = `shift/${p.day}/${p.person}/${p.id}`;
      if (!/^\d{4}-\d\d-\d\d$/.test(p.day || "") || !(await store.get(key, { type: "json" }))) throw new Refused("not_found");
      await changeBlob(store, key, fix);
      return { ok: true };
    }
    case "settings_save": {
      ownerOnly();
      const set = {};
      const handle = (v) => clean(v, 80).replace(/^[@$]/, "");
      for (const k of ["venmo", "cashapp", "paypal"]) { set[k] = handle(p[k]); if (set[k] && !/^[\w.-]{1,60}$/.test(set[k])) throw new Refused("bad_handle", { field: k }); }
      set.zelle = clean(p.zelle, 80);
      set.reviewUrl = clean(p.reviewUrl, 400);
      if (set.reviewUrl) {
        let u; try { u = new URL(set.reviewUrl); } catch { throw new Refused("bad_review_link"); }
        if (u.protocol !== "https:" || !/(^|\.)(google\.com|g\.page|goo\.gl)$/.test(u.hostname)) throw new Refused("bad_review_link");
      }
      const saved = await changeBlob(store, "settings", (x) => ({ ...set, ...(x?.tax ? { tax: x.tax } : {}) }));
      return { ok: true, settings: saved };
    }

    // ---- sales tax (docs/SALES-TAX.md) ----
    /** One state's switch. On only with their word that they're registered there, and what's taxed chosen. */
    case "tax_save": {
      ownerOnly();
      if (!STATES.includes(p.state)) throw new Refused("not_found");
      if (p.on === true && (p.registered !== true || typeof p.exterior !== "boolean" || typeof p.interior !== "boolean" || !(p.exterior || p.interior))) throw new Refused("tax_not_ready");
      const saved = await changeBlob(store, "settings", (x) => ({ ...x, tax: { ...x?.tax, [p.state]: { on: p.on === true, exterior: p.exterior === true, interior: p.interior === true, at: now, by: me.name || me.email } } }));
      return { ok: true, settings: saved };
    }
    /** What the address couldn't settle: the county, and whether tax is added to this price, already in it, or not owed. */
    case "tax_fix": {
      ownerOnly();
      const job = await jobFor(p.ref), had = await record(job);
      const place = p.state ? taxPlace(STATES.includes(p.state) ? p.state : "OH", p.county || null, job.day) : null;
      if (p.state && (!place || !STATES.includes(p.state))) throw new Refused("not_found");
      if (p.how && !["add", "included", "none"].includes(p.how)) throw new Refused("not_found");
      if (!p.how && (!place || taxIn(job, had).kind === "app")) throw new Refused("tax_pick");
      // A code that's up is for the old amount.
      if (p.how === "add") await settled(job, { cancel: true, all: true });
      const rec = await saveJob(job, (r) => {
        if (place) r.taxPlace = { state: place.state, county: place.county };
        const t = taxIn(job, r), at = placeOf(job, r), total = r.totalCents ?? job.totalCents;
        if (p.how) {
          if (t.kind === "booked") throw new Refused("tax_booked");
          if (!total) throw new Refused("bad_amount");
          if (p.how !== "none" && at.problem) throw new Refused("tax_pick");
          if (p.how !== "none" && !taxOnFor(taxSet, at.state)) throw new Refused("tax_off");
          if (p.how === "add") { stillPaying(r); if (waiting(r)) throw new Refused("busy"); }
          if (p.how !== "included" && money(job, r).paid > (p.how === "none" ? t.priceCents : 0)) throw new Refused("tax_paid");
          r.tax = p.how === "add" ? priced(t.priceCents, at.rateBp) : p.how === "included" ? within(total, at.rateBp) : priced(t.priceCents, 0);
          if (r.tax.totalCents !== total) { r.totalCents = r.tax.totalCents; (r.totals ||= []).push({ total: r.totalCents, at: now, by: me.name || me.email }); }
        }
        (r.taxLog ||= []).push({ at: now, by: me.name || me.email, how: p.how || "place", state: at.state, county: at.county });
        stampTax(r, true);
      });
      return { job: view(job, rec) };
    }
    /** A month of sales and tax, by place and by way to pay. Nothing is filed or paid from here. */
    case "tax_month": {
      ownerOnly();
      return taxMonth(p.month);
    }
    case "export": {
      ownerOnly();
      if (p.what === "tax") { const m = await taxMonth(p.month); return { name: `sales-tax-${m.month}.csv`, csv: csv(taxRows(m)) }; }
      const start = weekOf(/^\d{4}-\d\d-\d\d$/.test(p.day || "") ? p.day : today);
      const w = await week(store, start, null);
      const t = (ms) => (ms ? new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York" }) : "");
      const d = (c) => (c / 100).toFixed(2);
      const rows = {
        hours: [["Date", "Person", "In", "Out", "On the clock (hours)", "Breaks (minutes)", "Jobs", "Edited", "Sent late"], ...w.shifts.map((x) => [x.day, x.name, t(x.in), t(x.out), (x.minutes.total / 60).toFixed(2), x.minutes.breaks, x.jobs.length, x.edits?.length ? "yes" : "", x.late?.length ? "yes" : ""])],
        payments: [["Date", "Customer", "Job", "Method", "Job amount", "Tip", "Taken by", "Worked by", "Checked by", "Sales tax in the job amount"], ...w.payments.map((x) => [dayOf(x.at), x.customer, x.title, METHODS[x.method], d(x.amountCents), d(x.tipCents), x.by, x.worked, x.proof, x.tax ? d(x.tax.cents) : ""])],
        miles: [["Date", "Person", "From", "To", "Purpose", "Miles"], ...w.miles.map((x) => [x.day, x.name, x.from, x.to, x.purpose, x.miles])],
      };
      if (!Object.hasOwn(rows, p.what)) throw new Refused("not_found");
      return { name: `${p.what}-${start}.csv`, csv: csv(rows[p.what]) };
    }
    default: throw new Refused("unknown_action");
  }
}

/** The month as a spreadsheet: the places first, then every payment behind them. */
function taxRows(m) {
  const d = (c) => (c / 100).toFixed(2), rate = (bp) => `${(bp / 100).toFixed(2)}%`;
  const ways = [...new Set(m.places.flatMap((g) => Object.keys(g.methods)))], way = (k) => (k === "online" ? "Paid online" : METHODS[k] || k);
  const where = (t) => [t.state, t.county || ""];
  return [
    ["Month", "State", "County", "Rate", "Sales before tax", "Taxed sales", "Sales with no tax", "Tax collected", ...ways.flatMap((k) => [`${way(k)}: sales`, `${way(k)}: tax`])],
    ...m.places.map((g) => [m.month, g.state || "?", g.county || (g.state ? "whole state" : "not worked out"), g.rates.map(rate).join(" and "), d(g.salesCents), d(g.taxableCents), d(g.untaxedCents), d(g.taxCents), ...ways.flatMap((k) => [d(g.methods[k]?.salesCents || 0), d(g.methods[k]?.taxCents || 0)])]),
    ["Total", "", "", "", d(m.salesCents), d(m.taxableCents), d(m.untaxedCents), d(m.taxCents)],
    [], ["Every payment (tips are not in sales)"],
    ["Date", "Customer", "Job", "Paid by", "State", "County", "Rate", "Price", "Tax"],
    ...m.lines.map((l) => [l.day, l.customer, l.title, way(l.method), ...where(l.tax), rate(l.tax.rateBp), d(l.amountCents - l.tax.cents), d(l.tax.cents)]),
    ...(m.open.length ? [[], ["Booked this month, no payment marked in the app (not counted above)"], ["Date", "Customer", "Job", "", "State", "County", "Rate", "Price", "Tax in the price"], ...m.open.map((l) => [l.day, l.customer, l.title, "", ...where(l.tax), rate(l.tax.rateBp), d(l.amountCents - l.tax.cents), d(l.tax.cents)])] : []),
  ];
}

/** A workweek's shifts, miles, tips and payments: everyone's, or one person's. */
async function week(store, start, person, current = null) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(start, n));
  const under = (kind) => Promise.all(days.map((d) => readAll(store, person ? `${kind}/${d}/${person}/` : `${kind}/${d}/`))).then((x) => x.flat().map((y) => y.data));
  const [shifts, miles, jobs] = await Promise.all([under("shift"), under("miles"), readAll(store, "job/")]);
  const from = dayStart(start), to = dayStart(start, 7);
  const refs = person ? new Set([...shifts, current].flatMap((s) => (s?.jobs || []).map((j) => j.ref))) : null;
  const payments = jobs.map((x) => x.data).filter((r) => !refs || r.workers?.[person] || refs.has(r.ref))
    .flatMap((r) => (r.payments || []).filter((x) => !x.void && x.at >= from && x.at < to).map((x) => ({ ...x, customer: r.job?.name || "", title: r.job?.title || "", ref: r.ref, worked: Object.values(r.workers || {}).join(", ") })))
    .sort((a, b) => a.at - b.at);
  return { shifts: shifts.map((x) => ({ ...x, minutes: shiftMinutes(x) })).sort((a, b) => a.in - b.in), miles, payments, tipsCents: payments.reduce((n, x) => n + x.tipCents, 0) };
}

export default teamRequest(handle);
