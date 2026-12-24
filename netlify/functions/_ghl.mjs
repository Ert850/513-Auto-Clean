/**
 * The GoHighLevel feed (docs/GHL-SETUP.md). What happens on the website and in
 * the team app becomes a contact, a card and the tags GHL's workflows listen
 * for, so nobody types any of them. One way: the calendar stays the truth.
 *
 *   GHL_FEED = "on"     everyone
 *   GHL_FEED = "test"   only phones and emails in GHL_TEST_ALLOW
 *   anything else       off, and off without GHL_PRIVATE_TOKEN and GHL_LOCATION_ID
 *
 * Someone who isn't let through is never written down here either, so turning
 * the feed on later sends nobody from before.
 *
 * It never sends a message itself and never touches do-not-disturb, so a STOP
 * stays a STOP. The two yeses are passed on as ticked, never worked out.
 *
 * Everything is written to the Blobs store `ghl-feed` first, tried at once,
 * and tried again (ghl-sync.mjs) until it works or three days pass:
 *   job/<calendar event id>   a booking and its card
 *   lead/<id>                 a quote request, or a booking left part way
 *   who/<hash>                when a person last answered about texts, and last booked
 *   sorry/<event id>          a job we didn't get to: the owner still has to send the apology, or not
 *
 * API: marketplace.gohighlevel.com/docs, Version v3 (read again December 24,
 * 2026; v4 is newer and refuses locationId on a contact). 100 requests in 10
 * seconds; a 429 ends the run and everything waits.
 */
import { createHash } from "node:crypto";
import { bookedCalendarId, gcalRequest } from "./_gcal.mjs";
import { parseDetailers } from "./_pricing.mjs";
import { changeBlob } from "./_store.mjs";

const API = "https://services.leadconnectorhq.com";
export const FEED_STORE = "ghl-feed";

/** Names made in GHL. Tags are lower case there. */
export const GHL_PIPELINE = "Website bookings";
export const LEADS_PIPELINE = "Leads";
export const GHL_STAGE = "Booked";
export const SERVICE_TAG = "ok service texts";
export const MARKETING_TAG = "ok marketing";
const TOLD_TAG = "confirmed online";
const LEAD_TAGS = { quote: "quote request", unfinished: "unfinished booking" };
export const STAGES = ["booked", "confirmed", "in progress", "completed", "paid"];

/** The most the feed may add to a booking's reply. */
export const GHL_TIMEOUT_MS = 4000;
const MIN = 60_000, DAY = 86_400_000;
const GIVE_UP_MS = 3 * DAY;
const LEASE_MS = MIN;
/** Between Booked and Confirmed on a moved job: workflow 09b clears the old reminder first, or it would take the new one with it. */
export const SETTLE_MS = 90_000;

// ---- who may be sent ---------------------------------------------------------

export function ghlMode(env = process.env) {
  if (!env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) return "off";
  return env.GHL_FEED === "on" || env.GHL_FEED === "test" ? env.GHL_FEED : "off";
}
export const ghlOn = (env = process.env) => ghlMode(env) !== "off";

const ten = (p) => { const d = String(p ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); return d.length === 10 ? d : ""; };
const mailOf = (e) => String(e ?? "").trim().toLowerCase();

/** In test mode every phone and email given must be on the list: one stranger's detail is enough to refuse. */
export function allowed(env, { phone, email } = {}) {
  const mode = ghlMode(env);
  if (mode !== "test") return mode === "on";
  const list = String(env.GHL_TEST_ALLOW ?? "").split(/[,;\n]+/).map((x) => (x.includes("@") ? mailOf(x) : ten(x))).filter(Boolean);
  const given = [phone && (ten(phone) || "?"), mailOf(email)].filter(Boolean);
  return given.length > 0 && given.every((x) => list.includes(x));
}

// ---- talking to GHL ----------------------------------------------------------

export const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b).toLowerCase();
const named = (list, name) => (list ?? []).find((x) => same(x.name, name));

/** Throws a short reason. GHL's error text can repeat what was sent, so only its code is kept. */
export function client(env, signal) {
  const loc = encodeURIComponent(env.GHL_LOCATION_ID);
  let pipelines;
  const call = async (method, path, body) => {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`, Version: "v3", "Content-Type": "application/json", Accept: "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: signal ?? AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = [data?.code, data?.error].find((c) => /^[A-Z_]{3,60}$/.test(String(c))) || "";
      throw Object.assign(new Error(`${path.split("?")[0].split("/")[1]} ${res.status}${code ? ` ${code}` : ""}`), { status: res.status });
    }
    return data;
  };
  return {
    call, loc: env.GHL_LOCATION_ID,
    pipeline: async (name) => named((pipelines ??= (await call("GET", `/opportunities/pipelines?locationId=${loc}`)).pipelines), name),
    find: async ({ phone, email }) => {
      for (const q of [phone && `number=${encodeURIComponent(`+1${ten(phone)}`)}`, email && `email=${encodeURIComponent(email)}`].filter(Boolean)) {
        const { contact } = await call("GET", `/contacts/search/duplicate?locationId=${loc}&${q}`);
        if (contact?.id) return contact;
      }
      return null;
    },
    contact: async (id) => (await call("GET", `/contacts/${encodeURIComponent(id)}`)).contact,
    addTags: (id, tags) => tags.length && call("POST", `/contacts/${encodeURIComponent(id)}/tags`, { tags }),
    dropTags: (id, tags) => tags.length && call("DELETE", `/contacts/${encodeURIComponent(id)}/tags`, { tags }),
    cards: async (pipelineId, contactId) => (await call("GET", `/opportunities/search?locationId=${loc}&pipelineId=${encodeURIComponent(pipelineId)}&contactId=${encodeURIComponent(contactId)}&status=all&limit=50`)).opportunities ?? [],
    card: async (id) => { const r = await call("GET", `/opportunities/${encodeURIComponent(id)}`); return r.opportunity ?? r; },
    setCard: (id, body) => call("PUT", `/opportunities/${encodeURIComponent(id)}`, body),
  };
}

export const hasTag = (contact, tag) => (contact?.tags ?? []).some((t) => same(t, tag));
export const noTexts = (c) => hasTag(c, "stopped") || hasTag(c, "no messages") || c?.dnd === true || c?.dndSettings?.SMS?.status === "active" || c?.dndSettings?.sms?.status === "active";

// ---- the words on a card -----------------------------------------------------

/** Words the messages in GHL use as they are: "Sat, Jan 9" and "at 9:00 AM" or "between 9:00 AM and 10:00 AM". */
export function jobWords(slotMs, windowMin = 0) {
  const t = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).replace(/\s/g, " ");
  return {
    day: new Date(slotMs).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" }),
    arrival: windowMin > 0 ? `between ${t(slotMs)} and ${t(slotMs + windowMin * MIN)}` : `at ${t(slotMs)}`,
  };
}

export function dayBeforeKind(packages) {
  if (packages.some((n) => /full interior/i.test(n))) return "full";
  return packages.length && packages.every((n) => /exterior|paint correction|coating/i.test(n)) ? "exterior" : "interior";
}

const isoDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const timeFields = (slotMs, windowMin) => {
  const w = jobWords(slotMs, windowMin);
  return [
    { key: "job_start_time", fieldValue: new Date(slotMs).toISOString() },
    { key: "job_day_text", fieldValue: w.day },
    { key: "arrival_text", fieldValue: w.arrival },
  ];
};
const consentFields = (consent, source, at) => (consent?.sms === true || consent?.marketing === true ? [
  { key: "consent_source", fieldValue: source },
  { key: "consent_date", fieldValue: isoDay(at) },
] : []);

// ---- a booking ---------------------------------------------------------------

/** The two answers, as tags. Take away before adding: stopped half way, they have fewer permissions, never more. */
async function setConsent(gh, id, consent, { bothWays, canText }) {
  const answers = [[SERVICE_TAG, consent?.sms === true && canText], [MARKETING_TAG, consent?.marketing === true]];
  const tags = (yes) => answers.filter(([, a]) => a === yes).map(([t]) => t);
  if (bothWays) await gh.dropTags(id, tags(false));
  await gh.addTags(id, tags(true));
}

/**
 * The contact, their two answers and the card. `got` keeps what is done, so a
 * try cut off half way carries on instead of starting over. `again`: an
 * earlier try may have made the card without us hearing, so look first.
 */
async function makeCard(gh, env, x, got, { again = false, consentIsNewest = true } = {}) {
  let isNew = false;
  if (!got.contactId) {
    const [firstName, ...rest] = x.name.trim().split(/\s+/);
    // Matched on phone or email by GHL. `tags` is left out on purpose: sent
    // here, the list REPLACES every tag the contact has.
    const r = await gh.call("POST", "/contacts/upsert", {
      locationId: gh.loc,
      firstName,
      ...(rest.length ? { lastName: rest.join(" ") } : {}),
      phone: `+1${ten(x.phone)}`,
      ...(x.email ? { email: x.email } : {}),
      ...(x.address ? { address1: x.address.line1, city: x.address.city, state: x.address.region, postalCode: x.address.zip, country: "US" } : {}),
      source: "Website booking",
      // When and where they said yes, kept as the record of it. Left alone when they said no.
      ...(consentIsNewest && consentFields(x.consent, "website booking", x.at).length ? { customFields: consentFields(x.consent, "website booking", x.at) } : {}),
    });
    if (!r.contact?.id) throw new Error("contacts no id");
    isNew = r.new === true;
    const c = r.contact.phone === undefined ? await gh.contact(r.contact.id) : r.contact;
    if (ghlMode(env) === "test" && !allowed(env, { phone: c?.phone, email: c?.email })) throw new Error("contacts not on the test list");
    // GHL matched the email to someone with another phone: a yes to texts was for the phone typed here.
    if (consentIsNewest) await setConsent(gh, r.contact.id, x.consent, { bothWays: true, canText: ten(c?.phone) === ten(x.phone) });
    got.contactId = r.contact.id;
  }
  const pipeline = await gh.pipeline(GHL_PIPELINE);
  const stage = named(pipeline?.stages, GHL_STAGE);
  if (!stage) throw new Error("pipeline or stage not found");
  if (!got.cardId && again) {
    got.cardId = (await gh.cards(pipeline.id, got.contactId)).find((c) => { const s = JSON.stringify(c.customFields ?? []); return s.includes(`"${x.id}"`) || (x.key && s.includes(`"${x.key}"`)); })?.id;
  }
  if (!got.cardId) {
    // Created, never upserted: an upsert without an id rewrites the contact's
    // last job. A repeat customer needs "allow duplicate opportunities" on.
    const r = await gh.call("POST", "/opportunities/", {
      locationId: gh.loc,
      pipelineId: pipeline.id,
      pipelineStageId: stage.id,
      contactId: got.contactId,
      name: x.title.slice(0, 255),
      status: "open",
      monetaryValue: x.totalCents / 100,
      forecastExpectedCloseDate: isoDay(x.slotMs),
      // Ignored by GHL until fields with these keys exist.
      customFields: [
        { key: "booking_key", fieldValue: x.key },
        { key: "detailer", fieldValue: x.detailerName },
        // The id the team app looks for when a customer has two open jobs (_sync.mjs pickCard).
        { key: "calendar_event_id", fieldValue: x.id },
        ...timeFields(x.slotMs, x.windowMin),
        { key: "package", fieldValue: x.packages.join(", ") },
        // Picks the day-before message: a Full Interior one, an exterior-only one, or the other interiors.
        { key: "day_before_kind", fieldValue: dayBeforeKind(x.packages) },
        { key: "vehicle_count", fieldValue: String(x.vehicles) },
        // "confirmed" only when the customer's email said so and went out. Anything else, a person confirms.
        { key: "booking_state", fieldValue: x.told ? "confirmed" : "needs confirming" },
      ],
    });
    got.cardId = r.opportunity?.id;
  }
  // They had asked for a quote or come from an ad: that card is Booked now.
  if (!isNew) {
    const leads = await gh.pipeline(LEADS_PIPELINE), booked = named(leads?.stages, "Booked");
    const done = (leads?.stages ?? []).filter((s) => same(s.name, "booked") || same(s.name, "not now")).map((s) => s.id);
    if (booked) for (const c of await gh.cards(leads.id, got.contactId)) if (!done.includes(c.pipelineStageId)) await gh.setCard(c.id, { pipelineId: leads.id, pipelineStageId: booked.id });
  }
}

/** One booking straight through, with nothing kept: for when the store can't be reached. */
export async function feedGhl(x, { signal, env = process.env } = {}) {
  await makeCard(client(env, signal), env, x, {});
}

/** What send-confirmation.mjs knows about a job, as the feed keeps it. */
export const bookingNote = ({ contact, address, consent = {}, title, slotMs, totalCents, detailerName, calendarId = "", key, eventId = "", windowMin = 0, packages = [], vehicles = 1, told = false }, now = Date.now()) => ({
  kind: "job", id: eventId, key, at: now, name: contact.name, phone: ten(contact.phone), email: contact.email || "", address, consent: { sms: consent.sms === true, marketing: consent.marketing === true },
  title, slotMs, totalCents, detailerName, calendarId, windowMin, packages, vehicles, told, yes: told, tries: 0,
});

// ---- what is waiting ---------------------------------------------------------

const hash = (v) => createHash("sha256").update(v).digest("hex").slice(0, 32);
const people = (x) => [x.phone && `who/${hash(x.phone)}`, x.email && `who/${hash(mailOf(x.email))}`].filter(Boolean);
const atOf = (x) => `${x.kind === "job" ? "job" : "lead"}/${x.id}`;
const reason = (e) => (e?.name === "TimeoutError" || e?.name === "AbortError" ? "timed out" : /^[a-z]+ (\d{3}|no id|not on)|^pipeline|^no /.test(String(e?.message)) ? e.message : "no answer").slice(0, 120);
const failed = (x, e, now) => ({ error: reason(e), tries: x.tries + 1, next: now + Math.min(6 * 3600_000, 2 ** x.tries * 2 * MIN), lease: 0 });
/** Private once the card is made: the name, how to reach them and the time are all the app needs. */
const slim = ({ address, consent, title, packages, totalCents, ...n }) => n;
const pending = (x) => !x.dead && (x.kind === "job" ? !x.gone && (!x.made || Boolean(x.cancel || x.move || x.confirm)) : !x.done);

/** Notes that this person answered or booked just now. Written before anything is sent, so an older try can't undo it. */
const markPerson = (store, x, booked) => Promise.all(people(x).map((k) => (booked
  ? store.setJSON(k, { consentAt: x.at, bookedAt: x.at })
  : changeBlob(store, k, (w) => ({ ...w, consentAt: Math.max(w?.consentAt ?? 0, x.at) })))));

/**
 * A new note, tried at once. Works from send-confirmation.mjs too, whose store
 * can only be trusted to write (_store.mjs lambdaStore): it reads nothing.
 * "sent", "kept" (tried again later), "known" (this one is here already) or "not_sent".
 */
export async function feedNew(store, env, x, { signal, now = Date.now() } = {}) {
  if (!allowed(env, x)) return "not_sent";
  const at = atOf(x);
  const put = await store.setJSON(at, { ...x, lease: now + LEASE_MS }, { onlyIfNew: true });
  if (put?.modified === false) return "known";
  if (x.kind === "job" || x.bothWays || x.consent?.sms || x.consent?.marketing) await markPerson(store, x, x.kind === "job").catch(() => {});
  const got = {};
  let next, said = "sent";
  try {
    next = await work(client(env, signal), env, store, x, got, now, true);
  } catch (e) {
    next = { ...x, ...got, ...failed(x, e, now) };
    said = "kept";
    console.warn("[ghl]", JSON.stringify({ action: "kept", what: x.kind, id: x.id, reason: next.error }));
  }
  // Changed meanwhile (moved, cancelled): that note stands, and finds this card by its key.
  // Not saved: the claim runs out and the next try finds the card by its key. Never an error here, or the caller would make a second one.
  await store.setJSON(at, next, put?.etag ? { onlyIfMatch: put.etag } : {}).catch((e) => console.error("[ghl] note", String(e?.name || "failed")));
  if (said === "sent") console.log("[ghl]", JSON.stringify({ action: "sent", what: x.kind, id: x.id }));
  return said;
}

/** Does what a note still asks for and returns it as it should be kept. Throws to be tried again. */
async function work(gh, env, store, x, got, now, first = false) {
  const n = x.kind === "job" ? await workJob(gh, env, store, x, got, now, first) : await workLead(gh, env, store, x, first);
  return { ...n, tries: 0, error: "", lease: 0 };
}

const newest = async (store, x, k) => Math.max(0, ...(await Promise.all(people(x).map((p) => store.get(p, { type: "json" })))).map((w) => w?.[k] ?? 0));

async function workJob(gh, env, store, x, got, now, first) {
  if (!x.made) {
    // Cancelled before GHL ever heard of it: nothing to make.
    if (x.cancel) return { ...slim(x), gone: true, cancel: 0 };
    got.contactId = x.contactId; got.cardId = x.cardId;
    await makeCard(gh, env, x, got, { again: !first, consentIsNewest: first || (await newest(store, x, "consentAt")) <= x.at });
    // A move that came first is already in the times just sent; a yes still has to be passed on.
    return { ...slim(x), ...got, made: true, move: null, confirm: x.confirm || (x.move?.yes && !x.told ? x.move : null) };
  }
  const pipeline = await gh.pipeline(GHL_PIPELINE);
  const stageId = (name) => { const s = named(pipeline?.stages, name); if (!s) throw new Error(`no stage named ${name}`); return s.id; };
  const card = await gh.card(x.cardId);
  const stage = String(pipeline?.stages.find((s) => s.id === card.pipelineStageId)?.name ?? "").trim().toLowerCase();
  const to = (name, more = {}) => gh.setCard(x.cardId, { pipelineId: pipeline.id, pipelineStageId: stageId(name), ...more });
  if (x.cancel) {
    if (!["completed", "paid", "cancelled"].includes(stage)) await to("cancelled");
    return { ...x, gone: true, cancel: 0, move: null, confirm: null };
  }
  if (stage === "cancelled") return { ...x, gone: true, move: null, confirm: null };
  const open = stage === "booked" || stage === "confirmed";
  const mv = x.move;
  if (mv && !mv.sent) {
    await gh.setCard(x.cardId, { forecastExpectedCloseDate: isoDay(x.slotMs), customFields: timeFields(x.slotMs, x.windowMin) });
    // A booking nobody has confirmed stays that way, unless the owner's yes to the new time is the yes.
    if (!open || (stage === "booked" && !x.backAt && !mv.yes)) return { ...x, move: null };
    if (stage === "confirmed") { await to("booked"); return { ...x, backAt: now, move: { ...mv, sent: true }, next: now + SETTLE_MS }; }
    if (x.backAt) return { ...x, move: { ...mv, sent: true }, next: x.backAt + SETTLE_MS };
  }
  const yes = mv || x.confirm;
  if (yes && stage === "booked" && (mv || x.slotMs > now)) {
    // Told by email already, or nobody is to be told: 04b sees this tag and sends nothing. Someone who said yes to texts still gets the text.
    const quiet = yes.quiet || (yes.mailed && await (async () => { const c = await gh.contact(x.contactId); return !hasTag(c, SERVICE_TAG) || noTexts(c); })());
    if (quiet) await gh.addTags(x.contactId, [TOLD_TAG]);
    await to("confirmed");
  }
  return { ...x, move: null, confirm: null, backAt: 0, yes: x.yes || Boolean(yes) };
}

async function workLead(gh, env, store, x, first) {
  if (x.what === "unfinished" && (await newest(store, x, "bookedAt")) >= x.at) return { ...x, done: true, skipped: "booked" };
  let c = await gh.find(x);
  if (c && ghlMode(env) === "test" && !allowed(env, { phone: c.phone ?? x.phone, email: c.email })) throw new Error("contacts not on the test list");
  if (!c) {
    const [firstName, ...rest] = x.name.trim().split(/\s+/);
    c = (await gh.call("POST", "/contacts/upsert", { locationId: gh.loc, firstName, ...(rest.length ? { lastName: rest.join(" ") } : {}), ...(x.phone ? { phone: `+1${x.phone}` } : {}), ...(x.email ? { email: x.email } : {}), source: x.source })).contact;
    if (!c?.id) throw new Error("contacts no id");
  }
  // A person already there keeps their name and details: anyone can type a phone number into a form.
  const consent = x.consent && (first || (await newest(store, x, "consentAt")) <= x.at) ? x.consent : null;
  const fields = [...(x.asked ? [{ key: "asked_for", fieldValue: x.asked }] : []), ...consentFields(consent, x.source.toLowerCase(), x.at)];
  if (fields.length) await gh.call("PUT", `/contacts/${encodeURIComponent(c.id)}`, { customFields: fields });
  // A form's boxes are optional, so an empty one isn't a no; the booking form asks outright (bothWays).
  if (consent) await setConsent(gh, c.id, consent, { bothWays: x.bothWays, canText: Boolean(x.phone) && (!c.phone || ten(c.phone) === x.phone) });
  if (!hasTag(c, LEAD_TAGS[x.what])) await gh.addTags(c.id, [LEAD_TAGS[x.what]]);
  return { ...x, contactId: c.id, done: true };
}

/** A quote request or a booking left part way. The same one sent twice is one note. */
export function leadNote({ what, name, phone = "", email = "", asked = "", consent = null, bothWays = false, source }, now = Date.now()) {
  phone = ten(phone); email = mailOf(email);
  return { kind: "lead", what, id: hash([what, phone, email, asked, isoDay(now)].join("|")), at: now, name, phone, email, asked: asked.slice(0, 1500), consent: consent && { sms: consent.sms === true, marketing: consent.marketing === true }, bothWays, source, tries: 0 };
}

const Skip = Symbol("skip");
const change = async (store, key, fn) => {
  try { return await changeBlob(store, key, (n) => { const r = n && fn(n); if (!r) throw Skip; return r; }); } catch (e) { if (e === Skip) return null; throw e; }
};

/** Tries one note now. Claimed first, so two runs never make two cards. */
export async function tryNow(store, env, key, { gh = client(env), now = Date.now() } = {}) {
  const x = await change(store, key, (n) => pending(n) && !(n.next > now) && !(n.lease > now) && { ...n, lease: now + LEASE_MS });
  if (!x) return null;
  const got = {};
  let next, slow = false;
  try { next = allowed(env, x) ? await work(gh, env, store, x, got, now) : { ...x, dead: true, lease: 0 }; } catch (e) {
    slow = e?.status === 429;
    next = { ...x, ...got, ...failed(x, e, now) };
    if (now - (x.asked_at ?? x.at) > GIVE_UP_MS) next.dead = true;
  }
  // Only what this run dealt with is cleared: a newer move or cancel stays for the next.
  const kept = await change(store, key, (n) => ({ ...next, slotMs: n.slotMs, asked_at: n.asked_at, yes: n.yes || next.yes, ...(["move", "cancel", "confirm"].reduce((o, k) => (JSON.stringify(n[k]) === JSON.stringify(x[k]) ? o : { ...o, [k]: n[k], next: 0 }), {})) }));
  return { note: kept, slow };
}

const readAll = async (store, prefix) => {
  const { blobs } = await store.list({ prefix }), out = [];
  for (let i = 0; i < blobs.length; i += 20) out.push(...await Promise.all(blobs.slice(i, i + 20).map(async (b) => ({ key: b.key, x: await store.get(b.key, { type: "json" }) }))));
  return out.filter((r) => r.x);
};

/** Everything due. `tell(note)`: emails the owner, once a note, when something has been stuck for an hour. */
export async function drain(store, env, { now = Date.now(), stop = Date.now() + 15_000, tell } = {}) {
  if (!ghlOn(env)) return 0;
  const gh = client(env);
  let n = 0;
  for (const { key, x } of [...await readAll(store, "job/"), ...await readAll(store, "lead/")].sort((a, b) => a.x.at - b.x.at)) {
    if (Date.now() > stop) break;
    const old = x.kind === "job" ? now - x.slotMs > 14 * DAY : now - x.at > 30 * DAY;
    if (old && !pending(x)) { await store.delete(key); continue; }
    const r = await tryNow(store, env, key, { gh, now });
    if (r) n++;
    const y = r?.note ?? x;
    if (tell && y.error && !y.told_owner && now - y.at > 60 * MIN && await tell(y)) await change(store, key, (z) => ({ ...z, told_owner: now }));
    if (r?.slow) break;
  }
  return n;
}

// ---- changes to a booking that has a note -------------------------------------

const ask = async (store, env, id, fn, now) => {
  if (!ghlOn(env) || !id) return null;
  return change(store, `job/${id}`, (n) => { const r = !n.gone && fn(n); return r && { ...r, next: 0, asked_at: now, dead: false }; });
};
/** True when the feed has this booking and will move its card to Cancelled. */
export const feedCancel = async (store, env, id, now = Date.now()) => Boolean(await ask(store, env, id, (n) => ({ ...n, cancel: now }), now));
/** A new time. `yes`: the owner agreed to it. `mailed`: the customer has an email about it. `quiet`: tell nobody. */
export const feedMove = async (store, env, id, toMs, { yes = false, mailed = false, quiet = false } = {}, now = Date.now()) =>
  Boolean(await ask(store, env, id, (n) => ({ ...n, slotMs: toMs, seen: null, move: { at: now, yes, mailed, quiet } }), now));
/** The owner's yes to a booking that was waiting for one. Workflow 04b tells the customer. */
export const feedConfirm = async (store, env, id, now = Date.now()) => Boolean(await ask(store, env, id, (n) => ({ ...n, yes: true, confirm: { at: now } }), now));

/**
 * Jobs moved or deleted straight on Google Calendar. Seen twice, minutes
 * apart, before anything is done; the customer is told nothing. More than
 * `max` gone at once means something else is wrong, so none are cancelled.
 */
export async function follow(store, env, { now = Date.now(), stop = Date.now() + 10_000, max = 3 } = {}) {
  const jobs = (await readAll(store, "job/")).map((r) => r.x).filter((x) => x.made && !x.gone && !pending(x) && x.slotMs > now && x.slotMs < now + 60 * DAY).sort((a, b) => a.slotMs - b.slotMs).slice(0, 40);
  const cals = [...new Set([bookedCalendarId(), ...parseDetailers(env.DETAILERS).crew.map((d) => d.bookingsCalendarId)].filter(Boolean))];
  const gone = [];
  for (const x of jobs) {
    if (Date.now() > stop) return;
    let ev = null, sure = true;
    for (const c of [...new Set([x.calendarId || bookedCalendarId(), ...cals])]) {
      const r = await gcalRequest("GET", c, `/${encodeURIComponent(x.id)}`, { signal: AbortSignal.timeout(5000) });
      if (r.ok && r.data?.status !== "cancelled") { ev = r.data; break; }
      if (!r.ok && r.status !== 404 && r.status !== 410) sure = false;
    }
    const start = Date.parse(ev?.start?.dateTime ?? "");
    const saw = ev ? (Number.isFinite(start) && Math.abs(start - x.slotMs) >= MIN ? start : null) : sure ? "gone" : null;
    if (!saw) { if (x.seen) await change(store, `job/${x.id}`, (n) => ({ ...n, seen: null })); continue; }
    if (x.seen?.what !== saw) await change(store, `job/${x.id}`, (n) => ({ ...n, seen: { what: saw, at: now } }));
    else if (now - x.seen.at < 4 * MIN) continue;
    else if (saw === "gone") gone.push(x);
    else await feedMove(store, env, x.id, saw, { quiet: true }, now);
  }
  if (gone.length > max) { console.warn("[ghl]", JSON.stringify({ action: "held", gone: gone.length })); return; }
  for (const x of gone) await feedCancel(store, env, x.id, now);
}

/** What the owner still has to answer, and how the feed is doing. */
export async function feedState(store, env, now = Date.now()) {
  if (!ghlOn(env)) return { mode: "off", confirm: [], quotes: [], sorry: [], cards: [], waiting: 0, error: "" };
  const [jobs, leads, sorry] = await Promise.all(["job/", "lead/", "sorry/"].map(async (p) => (await readAll(store, p)).map((r) => r.x)));
  const stuck = [...jobs, ...leads].filter(pending);
  return {
    mode: ghlMode(env), waiting: stuck.length, error: stuck.find((x) => x.error)?.error ?? "",
    confirm: jobs.filter((x) => !x.yes && !x.gone && !x.cancel && x.slotMs > now).sort((a, b) => a.slotMs - b.slotMs).map((x) => ({ id: x.id, name: x.name, atMs: x.slotMs })),
    quotes: leads.filter((x) => x.what === "quote" && !x.closed).sort((a, b) => a.at - b.at).map((x) => ({ id: x.id, name: x.name, phone: x.phone, email: x.email, asked: x.asked, at: x.at })),
    sorry: sorry.filter((x) => !x.closed).sort((a, b) => a.at - b.at).map((x) => ({ id: x.id, name: x.name, atMs: x.slotMs, by: x.by })),
    cards: jobs.filter((x) => x.made && !x.gone && x.slotMs > now).map((x) => x.id),
  };
}
/** We didn't get to this job. Kept for the owner, who reads the text first. Nobody is texted from here. */
export async function sorryNew(store, env, { id, phone, name, slotMs, by }, now = Date.now()) {
  if (!ten(phone) || !allowed(env, { phone })) return false;
  const put = await store.setJSON(`sorry/${id}`, { id, phone: ten(phone), name, slotMs, by, at: now }, { onlyIfNew: true });
  return put?.modified !== false;
}
/** Sent, or not needed. The phone number and name go with it. */
export const closeSorry = (store, id, now = Date.now()) => change(store, `sorry/${id}`, (n) => (n.closed ? null : { id, at: n.at, closed: now }));
export const closeLead = (store, id, now = Date.now()) => change(store, `lead/${id}`, (n) => ({ ...n, closed: now }));
