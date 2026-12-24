import crypto from "node:crypto";
import { normEmail, sessionPerson, teamRequest, withOwner } from "./_admin.mjs";
import { Refused, addDays, cents, clean, csv, dayOf, dayStart } from "./_crew.mjs";
import { calendars, jobsBetween, personKey, readAll } from "./crew.mjs";
import { measureDrive, routesConfigured } from "./_routes.mjs";
import { homeFor } from "./_detailers.mjs";
import { mustUnlock } from "./_lock.mjs";
import { limited } from "./_ratelimit.mjs";
import { parseDetailers } from "./_pricing.mjs";
import { changeBlob, openStore, siteEnv } from "./_store.mjs";
import { readCsv, readSheet, sheetOn } from "./_booksheet.mjs";
import { learn } from "./_bookfacts.mjs";
import { CATS, PICK, START_RATES, billsDue, combine, driveDays, fromJobs, gaps, merge, openJobs, rateNews, startMonth, unpaid, yearView } from "./_books.mjs";

/**
 * The owner's books (docs/BOOKS.md): what came in, what it cost and what's
 * left. One POST endpoint behind the team sign-in, for owners only. A detailer
 * is told "owner_only" before anything is read.
 *
 * The maths is in _books.mjs. Records live in the Blobs store `books`
 * (previews have their own copy):
 *   ledger     { id: entry }, everything from the app, by hand and from repeating bills
 *   sheet      the accounting sheet's rows as last read, and any trouble reading it
 *   choices    what the owner said about a "Check this"
 *   bills      repeating bills
 *   facts      fees and refunds, from Stripe and PayPal
 *   drives     miles worked out from the jobs, waiting for a yes
 *   settings   { rates, home }
 *   meta       when it was last brought up to date, and jobs with no payment
 * A receipt's photo is with the team app's other private photos: crew, photo/books/<id>.
 */
const json = (status, body) => ({ statusCode: status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }, body: JSON.stringify(body) });
const FRESH_MS = 3 * 60_000, SHEET_MS = 10 * 60_000, MAX_PHOTO_BYTES = 2_500_000;
const HAND = /^hand:[a-f0-9]{16}$/, ID = /^[a-f0-9]{16}$/;
const newId = () => crypto.randomBytes(8).toString("hex");
const read = async (store, key, or) => (await store.get(key, { type: "json" })) || or;
const wordsOf = (e) => String(e?.message || e).slice(0, 160);
const photoKey = (id) => `photo/books/${id.replace(/\W/g, "-")}`;

/** Adds what's new and changes what's different. Writes nothing when it's all the same. */
async function record(store, entries, now, by = "") {
  if (!merge(await read(store, "ledger", {}), entries, now, by)) return;
  await changeBlob(store, "ledger", (l) => merge(l || {}, entries, now, by) || l || {});
}

/**
 * Brings the books up to date from the sheet, the bills and the jobs. Safe to
 * run any number of times, and each part goes on if another one fails.
 */
export async function refresh({ env, live, now = Date.now(), force = false }) {
  const store = openStore("books", { live }), crew = openStore("crew", { live }), today = dayOf(now);
  const part = async (name, fn) => { try { await fn(); } catch (e) { console.error("books", name, wordsOf(e)); } };
  await part("sheet", async () => {
    const had = await read(store, "sheet", null);
    if (!sheetOn(env) || (!force && had?.tried && now - had.tried < SHEET_MS)) return;
    const got = await readSheet(env);
    // Trouble keeps the rows from last time, with their date.
    await changeBlob(store, "sheet", (x) => (got.error ? { ...x, tried: now, error: got.error } : { entries: got.entries, odd: got.odd, from: "google", at: now, tried: now }));
  });
  const meta = await read(store, "meta", {});
  if (!force && meta.at && now - meta.at < FRESH_MS) return;
  await part("bills", async () => {
    const { entries, bills } = billsDue(await read(store, "bills", []), today);
    if (!entries.length) return;
    await record(store, entries, now); // before the bill moves on: stopping in between adds the same one again, which is once
    await changeBlob(store, "bills", (list) => (list || []).map((b) => { const n = bills.find((x) => x.id === b.id); return n && n.next > b.next ? { ...b, next: n.next } : b; }));
  });
  await part("jobs", async () => {
    const people = withOwner(await openStore("admin-team", { live }).get("people", { type: "json" }), normEmail(env.ADMIN_OWNER_EMAIL));
    const owners = new Set(Object.entries(people).filter(([, p]) => p.role === "owner").map(([e]) => personKey(e)));
    // The whole year the first time, then only what can still change.
    const from = meta.since ? addDays(today, -75) : `${today.slice(0, 4)}-01-01`;
    const [{ ok, jobs }, all, drove] = await Promise.all([jobsBetween(calendars(env), dayStart(from), dayStart(today, 1)), readAll(crew, "job/"), readAll(crew, "miles/")]);
    const recs = all.map((x) => x.data);
    const facts = await learn({ env, recs, jobs, facts: await read(store, "facts", {}), now, today, stop: Date.now() + 6000 });
    await store.setJSON("facts", facts);
    await record(store, [...fromJobs({ recs, jobs, facts, owners, today }),
      ...drove.map(({ data: m }) => ({ id: `miles:${m.id}`, src: "app", kind: "miles", day: m.day, miles: m.miles, note: `${m.from} to ${m.to}`, customer: m.name, ...(owners.has(m.person) ? {} : { team: true }) }))], now);
    await measure({ env, store, jobs, recs, today, from: addDays(today, -30) });
    await changeBlob(store, "meta", (m) => ({ ...m, at: now, calendar: ok, ...(ok ? { since: m?.since || from, open: openJobs({ jobs, recs, today }) } : {}) }));
  });
}

/** Miles between the day's jobs, from the maps the booking site already uses. Each day is worked out once, unless its jobs change. */
async function measure({ env, store, jobs, recs, today, from }) {
  if (!routesConfigured()) return;
  const { home = false } = await read(store, "settings", {}), have = await read(store, "drives", {}), crew = parseDetailers(env.DETAILERS).crew, add = {};
  for (const d of driveDays({ jobs, recs, today, from })) {
    const at = d.stops.map((s) => s.address), what = JSON.stringify([at, home]), had = have[d.id];
    if (had && (had.status !== "ask" || had.what === what)) continue;
    // null: a helper with no address on file, so only the drives in between. Undefined: the shop's own address.
    const helper = d.cal !== "owner", base = helper ? homeFor(crew.find((c) => c.id === d.cal)) : undefined;
    const legs = at.slice(1).map((address, i) => ({ address, origin: at[i] }));
    if (home && base !== null) legs.push({ address: at[0], ...(base ? { origin: base } : {}) }, { address: at.at(-1), ...(base ? { origin: base } : {}), reverse: true });
    if (!legs.length) continue;
    let miles = 0;
    for (const l of legs) { const r = await measureDrive(l).catch(() => null); miles += r?.miles ?? NaN; if (Number.isNaN(miles)) break; }
    if (miles > 0) add[d.id] = { id: d.id, day: d.day, team: helper, names: d.stops.map((s) => s.name), miles, home: home && base !== null, what, status: "ask" };
    if (Object.keys(add).length >= 10) break;
  }
  if (Object.keys(add).length) await changeBlob(store, "drives", (x) => { const next = { ...x }; for (const [k, v] of Object.entries(add)) if ((next[k]?.status ?? "ask") === "ask") next[k] = v; return next; });
}

/** The last months' totals for the Growth page, up to this month. A month before the books began isn't there. */
export async function lately({ store, now, count = 18 }) {
  const today = dayOf(now), [ledger, sheet, said, set] = await Promise.all([["ledger", {}], ["sheet", {}], ["choices", {}], ["settings", {}]].map(([k, or]) => read(store, k, or)));
  const { entries } = combine({ app: Object.values(ledger), sheet: sheet.entries || [], choices: Object.fromEntries(Object.entries(said).map(([k, x]) => [k, x.v])) });
  const first = entries.map((e) => e.day.slice(0, 7)).sort()[0], y = Number(today.slice(0, 4));
  return first ? [y - 1, y].flatMap((n) => yearView(entries, String(n), set.rates || START_RATES).months).filter((m) => m.month >= first && m.month <= today.slice(0, 7)).slice(-count) : [];
}

/** Everything the page shows for one year. */
async function view({ store, env, year, now }) {
  const today = dayOf(now);
  const [ledger, sheet, said, set, meta, bills, drives] = await Promise.all([["ledger", {}], ["sheet", {}], ["choices", {}], ["settings", {}], ["meta", {}], ["bills", []], ["drives", {}]].map(([k, or]) => read(store, k, or)));
  const choices = Object.fromEntries(Object.entries(said).map(([k, x]) => [k, x.v])), rates = set.rates || START_RATES;
  const all = combine({ app: Object.values(ledger), sheet: sheet.entries || [], choices });
  const years = [...new Set([today.slice(0, 4), ...all.entries.map((e) => e.day.slice(0, 4))])].sort();
  const y = yearView(all.entries, years.includes(year) ? year : today.slice(0, 4), rates);
  // A day that already has miles, on the sheet or typed in the app, isn't asked about.
  const drove = new Set(all.entries.filter((e) => e.kind === "miles").map((e) => `${e.day}:${Boolean(e.team)}`));
  const look = [...all.look, ...unpaid({ open: meta.open || [], entries: all.entries, aside: all.aside, choices }), ...rateNews({ rates, choices, today }), ...gaps(all.entries, choices),
    ...Object.values(drives).filter((d) => d.status === "ask" && !drove.has(`${d.day}:${d.team}`)).map((d) => ({ what: "drive", key: `drive:${d.id}`, day: d.day, drive: { ...d, what: undefined } })),
    ...(sheet.odd || []).map((o) => ({ what: "odd", key: `odd:${o.row}:${o.day}:${o.why}`, day: o.day, odd: o })).filter((x) => !choices[x.key])]
    .sort((a, b) => b.day.localeCompare(a.day));
  const last = (kind) => (sheet.entries || []).filter((e) => e.kind === kind).map((e) => e.day).sort().at(-1) || "";
  return {
    now, today, years, ...y, look, cats: CATS, pick: PICK, rates, home: set.home === true, routes: routesConfigured(), bills,
    aside: all.aside.filter((e) => e.why === "same" && e.day.startsWith(y.year)).length,
    answers: Object.entries(said).map(([key, x]) => ({ key, ...x })).sort((a, b) => b.at - a.at).slice(0, 100),
    calendar: meta.calendar !== false, at: meta.at || 0,
    sheet: { on: sheetOn(env), from: sheet.from || "", at: sheet.at || 0, rows: sheet.entries?.length || 0, error: sheetOn(env) ? sheet.error || "" : "", through: { income: last("income"), cost: last("cost"), miles: last("miles") } },
  };
}

export async function handle(event) {
  const env = siteEnv(event), secret = env.ADMIN_SESSION_SECRET || "", owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!env.GOOGLE_CLIENT_ID || secret.length < 32 || !owner) return json(503, { error: "unconfigured" });
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "books", 90)) return json(429, { error: "slow_down" });
  const team = openStore("admin-team", { live: event.live }), people = withOwner(await team.get("people", { type: "json" }), owner);
  const s = sessionPerson(event, people, secret);
  if (!s) return json(401, { error: "signed_out" });
  if (s.person.role !== "owner") return json(403, { error: "owner_only" });
  if (await mustUnlock(event, s, env, secret, team)) return json(403, { error: "unlock" });
  if ((event.body || "").length > 4_500_000) return json(413, { error: "too_big" });
  let p;
  try { p = JSON.parse(event.body || "{}") || {}; } catch { return json(400, { error: "bad_json" }); }
  if (p.who && normEmail(p.who) !== s.email) return json(409, { error: "wrong_person" });
  try {
    return json(200, await act({ p, env, live: event.live, by: s.person.name || s.email, store: openStore("books", { live: event.live }), crew: openStore("crew", { live: event.live }), now: Date.now() }));
  } catch (e) {
    if (e instanceof Refused) return json(409, { error: e.code });
    if (e?.code === "busy") return json(409, { error: "busy" });
    console.error("books", String(p.action).slice(0, 30), wordsOf(e));
    return json(502, { error: "failed" });
  }
}

const ANSWERS = { same: ["same", "different"], twin: ["keep", "drop"], cat: PICK, tip: ["mine", "split", "theirs"], skip: ["yes"], rate: ["no"], odd: ["yes"], gap: ["no"] };

async function act({ p, env, live, by, store, crew, now }) {
  const today = dayOf(now), year = /^20\d\d$/.test(p.year || "") ? p.year : today.slice(0, 4);
  const show = () => view({ store, env, year, now });
  const goodDay = (d) => /^20\d\d-\d\d-\d\d$/.test(d || "") && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
  const amount = () => { const c = cents(p.amount); if (!c) throw new Refused("bad_amount"); return c; };
  const cat = () => { if (!PICK.includes(p.cat)) throw new Refused("pick_category"); return p.cat; };
  const entry = async (id) => { const l = await read(store, "ledger", {}); return Object.hasOwn(l, String(id)) ? l[id] : null; };
  switch (p.action) {
    case "view": return show();
    case "refresh": await refresh({ env, live, now, force: p.force === true }); return show();

    /** The owner's word on a "Check this". An empty value takes it back. */
    case "answer": {
      const key = String(p.key || ""), kind = key.split(":")[0], v = String(p.value || "");
      if (!Object.hasOwn(ANSWERS, kind) || !/^[\w:~.-]{4,500}$/.test(key) || (v && !ANSWERS[kind].includes(v))) throw new Refused("not_found");
      await changeBlob(store, "choices", (x) => { const next = { ...x }; if (v) next[key] = { v, label: clean(p.label, 100), at: now, by }; else delete next[key]; return next; });
      return show();
    }
    case "drive": {
      const all = await read(store, "drives", {}), d = Object.hasOwn(all, String(p.id)) ? all[p.id] : null;
      if (!d) throw new Refused("not_found");
      const miles = p.miles === undefined ? d.miles : Number(p.miles);
      if (p.yes && !(miles > 0 && miles <= 500)) throw new Refused("bad_miles");
      await record(store, [{ id: `drive:${d.id}`, src: "app", kind: "miles", day: d.day, miles: Math.round((miles || 0) * 10) / 10, note: "Drive for jobs", customer: d.names.join(", "), ...(d.team ? { team: true } : {}), ...(p.yes ? {} : { void: true }) }], now, by);
      await changeBlob(store, "drives", (x) => ({ ...x, [d.id]: { ...x[d.id], status: p.yes ? "yes" : "no" } }));
      return show();
    }

    // ---- costs typed in ----
    case "cost_save": {
      const id = p.id || `hand:${ID.test(p.tap || "") ? p.tap : newId()}`, had = await entry(id);
      if (!HAND.test(id) && had?.src !== "bill") throw new Refused("not_found");
      if (!goodDay(p.day) || p.day > today) throw new Refused("bad_day");
      const e = { ...(had?.bill ? { bill: had.bill } : {}), id, src: had?.src || "hand", kind: "cost", day: p.day, costCents: amount(), cat: cat(), note: clean(p.note, 200), ...(had?.photo ? { photo: true } : {}) };
      if (p.photo) {
        const buf = Buffer.from(String(p.photo), "base64");
        if (buf.length < 200 || buf.length > MAX_PHOTO_BYTES || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Refused("bad_photo");
        await crew.setJSON(photoKey(id), { mime: "image/jpeg", data: buf.toString("base64") });
        e.photo = true;
      }
      await record(store, [e], now, by);
      return show();
    }
    /** Out of every total. It stays in the records, marked. */
    case "cost_remove": {
      const had = await entry(p.id);
      if (!["hand", "bill"].includes(had?.src)) throw new Refused("not_found");
      const { log, madeAt, by: first, ...e } = had;
      await record(store, [{ ...e, void: true }], now, by);
      return show();
    }
    case "receipt": {
      const e = await entry(p.id), x = e?.photo && await crew.get(photoKey(e.id), { type: "json" });
      if (!x) throw new Refused("no_photo");
      return x;
    }
    case "bill_save": {
      const dayOfMonth = Number(p.dayOfMonth), note = clean(p.note, 120);
      if (!note) throw new Refused("fill_all");
      if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) throw new Refused("bad_day");
      const b = { note, costCents: amount(), cat: cat(), dayOfMonth, paused: p.paused === true }, id = p.id || (ID.test(p.tap || "") ? p.tap : newId());
      await changeBlob(store, "bills", (list) => {
        const had = (list || []).find((x) => x.id === id);
        if (p.id && !had) throw new Refused("not_found");
        // Starting again begins with the next one due: it doesn't go back for the months it was off.
        const next = had && !had.paused ? had.next : startMonth(b, today);
        return had ? list.map((x) => (x.id === id ? { ...x, ...b, next } : x)) : [...(list || []), { id, ...b, next, at: now, by }];
      });
      await refresh({ env, live, now, force: true });
      return show();
    }

    case "settings_save": {
      const rate = p.rate === undefined ? null : Number(p.rate);
      if (rate !== null && !(rate >= 1 && rate <= 200 && goodDay(p.from))) throw new Refused("bad_rate");
      await changeBlob(store, "settings", (x) => ({ ...x, ...(typeof p.home === "boolean" ? { home: p.home } : {}),
        ...(rate === null ? {} : { rates: [...(x?.rates || START_RATES).filter((r) => r.from !== p.from), { from: p.from, milli: Math.round(rate * 10) }].sort((a, b) => a.from.localeCompare(b.from)) }) }));
      return show();
    }
    /** The sheet's own CSV download, for when Google isn't connected. The file isn't kept, only the rows the books use. */
    case "sheet_csv": {
      const got = readCsv(String(p.csv || ""));
      if (got.error) throw new Refused(got.error);
      await changeBlob(store, "sheet", () => ({ entries: got.entries, odd: got.odd, from: "csv", at: now }));
      return show();
    }
    case "export": {
      const y = await show(), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month || "") && p.month.startsWith(y.year) ? p.month : "";
      return { name: `books-${month || y.year}.csv`, csv: csv(exportRows(y, month)) };
    }
    default: throw new Refused("unknown_action");
  }
}

const FROM = { app: "Team app", sheet: "Sheet", hand: "Typed in", bill: "Repeating bill" };
function exportRows(y, month) {
  const d = (c) => ((c || 0) / 100).toFixed(2), cats = Object.keys(CATS).filter((k) => y.total.costs[k]);
  const line = (name, t) => [name, d(t.inCents), d(t.salesCents), d(t.compCents), d(t.tipsCents), d(t.passCents), d(t.refundCents), d(t.costCents), d(t.profitCents), t.marginBp === null ? "" : (t.marginBp / 100).toFixed(1), d(t.taxCents), t.jobs, t.miles, ...cats.map((k) => d(t.costs[k]))];
  const list = y.entries.filter((e) => e.day.startsWith(month || y.year));
  return [
    ["Estimates, not a tax return. Miles are a cost worked out from a rate, not cash spent."],
    ["Month", "Money in", "Work, after refunds", "Card fees customers paid", "Your tips", "Helpers' tips, paid out in payroll", "Refunded", "Costs", "Profit", "Gross margin %", "Sales tax held", "Jobs", "Miles", ...cats.map((k) => CATS[k])],
    ...y.months.filter((m) => !month || m.month === month).map((m) => line(m.month, m)), ...(month ? [] : [line(y.year, y.total)]),
    [], ["Every entry"],
    ["Date", "What", "Who or what for", "Category", "From", "Sheet row", "Money in", "Costs", "Sales tax held", "Helper's cash tip (not counted)", "Miles", "Running total"],
    ...list.map((e) => [e.day, { income: "Money in", refund: "Refund", cost: "Cost", miles: e.team ? "Helper's drive" : "Drive" }[e.kind], [e.customer, e.note].filter(Boolean).join(", "), e.kind === "cost" ? CATS[e.cat] || CATS.none : "", FROM[e.src], e.row || "", d(e.inCents), d(e.outCents), d(e.taxCents), d(e.tipCashCents), e.miles || "", d(e.runCents)]),
  ];
}

export default teamRequest(handle);
