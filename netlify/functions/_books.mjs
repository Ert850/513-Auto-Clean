import crypto from "node:crypto";
import { dayOf as cincinnati } from "./_crew.mjs";
import { live, stampTax, taxIn } from "./_tax.mjs";

/**
 * The owner's books (docs/BOOKS.md): every formula, with no network in it, so
 * each one is tested on its own. Money is whole cents everywhere.
 *
 * An entry is one thing that happened on one day:
 *   { id, day, kind: "income" | "refund" | "cost" | "miles", src: "app" | "sheet" | "hand" | "bill",
 *     priceCents     the job before tax and tip, after any discount
 *     compCents      a card fee the customer paid on top
 *     tipOwnerCents, tipTeamCents (came through the business), tipCashCents (the helper kept it),
 *     taxCents, feeCents, costCents, cat, miles, team (a helper's drive), method, note, ref, customer, row }
 *
 * What counts:
 *   money in   price + card fee paid by the customer + tips that came through the business - refunds
 *   costs      every cost, card fees once, and the owner's miles times the rate that day
 *   profit     money in - costs
 *   never in   sales tax (held for the state), a cash tip a helper kept, a gift
 *              card being bought (it counts when it's used on a job)
 *
 * A helper's tip is theirs, not the owner's, and always has its own line. It
 * counts in because payroll pays it out again: the cost is inside the payroll
 * entry (owner, December 24). Counting only one side would be wrong by the tip.
 */
export const CATS = {
  cogs: "Job supplies", payroll: "Payroll", marketing: "Marketing", office: "Office and general", pros: "Hired help", repairs: "Repairs",
  fees: "Card and bank fees", equipment: "Equipment", travel: "Travel and meals", other: "One-off costs", miles: "Miles", none: "No category",
};
/** What the owner can pick. Miles come from drives, and "none" is what's still to pick. */
export const PICK = Object.keys(CATS).filter((k) => k !== "miles" && k !== "none");
/** The sheet's own names for them. */
const SHEET_CATS = {
  "cogs": "cogs", "payroll/benefits": "payroll", "marketing/advertising": "marketing", "general/administrative": "office", "professional services": "pros",
  "repairs/maintenance": "repairs", "financial expenses": "fees", "depreciation/amortization/equipment": "equipment", "travel/entertainment": "travel", "non-operating/extraordinary expenses": "other",
};

/** Business miles, in tenths of a cent, from each day on. irs.gov/tax-professionals/standard-mileage-rates, read December 24, 2026. */
export const IRS_RATES = [{ from: "2026-01-01", milli: 725 }, { from: "2026-07-01", milli: 760 }];
/** What's used until the owner says otherwise: the rate on their own sheet. A newer one is offered, never switched to. */
export const START_RATES = [IRS_RATES[0]];
export const rateOn = (day, rates = START_RATES) => (rates.filter((r) => r.from <= day).sort((a, b) => a.from.localeCompare(b.from)).at(-1) || rates[0]).milli;
/** Not rounded: a month of short drives is rounded once, when it's added up. */
export const milesCost = (miles, day, rates) => (miles * rateOn(day, rates)) / 10;

const N = (v) => Number(v) || 0;
const tipsOf = (e) => N(e.tipOwnerCents) + N(e.tipTeamCents) + N(e.tipCashCents);
export const dayGap = (a, b) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000;
export const shortHash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

// ---- the arithmetic -----------------------------------------------------------

const SUMS = ["inCents", "salesCents", "tipsCents", "passCents", "compCents", "refundCents", "taxCents", "teamCashCents", "miles", "teamMiles"];
/** What one entry adds to each total. Every total anywhere is a sum of these. */
export function parts(e, rates) {
  const isMiles = e.kind === "miles", costs = {}, add = (k, c) => { if (c) costs[k] = (costs[k] || 0) + c; };
  if (e.kind === "cost") add(CATS[e.cat] ? e.cat : "none", N(e.costCents));
  add("fees", N(e.feeCents));
  if (isMiles && !e.team) add("miles", milesCost(N(e.miles), e.day, rates));
  const salesCents = N(e.priceCents), compCents = N(e.compCents), tipsCents = N(e.tipOwnerCents), passCents = N(e.tipTeamCents);
  return { costs, inCents: salesCents + compCents + tipsCents + passCents, salesCents, compCents, tipsCents, passCents, refundCents: e.kind === "refund" ? -(salesCents + tipsCents + passCents) : 0, taxCents: N(e.taxCents), teamCashCents: N(e.tipCashCents), miles: isMiles && !e.team ? N(e.miles) : 0, teamMiles: isMiles && e.team ? N(e.miles) : 0 };
}
const costOf = (p) => Object.values(p.costs).reduce((n, c) => n + c, 0);

export function totals(entries, rates) {
  const t = { costs: {} }, jobs = new Set();
  for (const k of SUMS) t[k] = 0;
  for (const e of entries) {
    const p = parts(e, rates);
    for (const k of SUMS) t[k] += p[k];
    for (const [k, c] of Object.entries(p.costs)) t.costs[k] = (t.costs[k] || 0) + c;
    // A job paid in two goes is one job. A tip on its own isn't one.
    if (e.kind === "income" && N(e.priceCents)) jobs.add(e.ref || e.id);
  }
  for (const k in t.costs) t.costs[k] = Math.round(t.costs[k]);
  t.costCents = costOf(t);
  t.profitCents = t.inCents - t.costCents;
  t.miles = Math.round(t.miles * 10) / 10; t.teamMiles = Math.round(t.teamMiles * 10) / 10;
  t.jobs = jobs.size;
  // Of every dollar of work, what's left after job supplies. No work: there's no percent to show.
  t.marginBp = t.salesCents > 0 ? Math.round(((t.salesCents - (t.costs.cogs || 0)) * 10_000) / t.salesCents) : null;
  return t;
}

const ORDER = { income: 0, refund: 1, cost: 2, miles: 3 };
export const byDay = (a, b) => a.day.localeCompare(b.day) || ORDER[a.kind] - ORDER[b.kind] || a.id.localeCompare(b.id);

/** A year, month by month, with the running balance after each entry. `before`: the profit of every year before it. */
export function yearView(entries, year, rates) {
  const mine = entries.filter((e) => e.day.startsWith(`${year}-`)).sort(byDay);
  const before = totals(entries.filter((e) => e.day < `${year}-01-01`), rates).profitCents;
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    return { month, ...totals(mine.filter((e) => e.day.startsWith(month)), rates), runCents: before + totals(mine.filter((e) => e.day.slice(0, 7) <= month), rates).profitCents };
  });
  let at = before;
  const list = mine.map((e) => { const p = parts(e, rates), cost = costOf(p); at += p.inCents - cost; return { ...e, inCents: p.inCents, outCents: Math.round(cost), runCents: Math.round(at) }; });
  return { year, before, total: totals(mine, rates), months, entries: list };
}

// ---- from the jobs ------------------------------------------------------------

/** A refund's share of the price, the tax and the tip. They add up to it exactly: tax and tip in proportion, the price gets the rest. */
export function splitRefund(e, cents) {
  const all = N(e.priceCents) + N(e.taxCents) + tipsOf(e), back = Math.min(cents, all);
  const share = (x) => (all ? Math.round((N(x) * back) / all) : 0);
  const taxCents = share(e.taxCents), tipOwnerCents = share(e.tipOwnerCents), tipTeamCents = share(e.tipTeamCents), tipCashCents = share(e.tipCashCents);
  return { priceCents: -(back - taxCents - tipOwnerCents - tipTeamCents - tipCashCents), taxCents: -taxCents, tipOwnerCents: -tipOwnerCents, tipTeamCents: -tipTeamCents, tipCashCents: -tipCashCents };
}

function refundsOf(e, f, dayOf) {
  let back = 0, was = splitRefund(e, 0);
  return (f.refunds || []).map((x) => {
    back += x.cents;
    // Worked out on everything given back so far, so refunds in parts add up like one.
    const all = splitRefund(e, back), one = Object.fromEntries(Object.keys(all).map((k) => [k, all[k] - was[k]]));
    was = all;
    return { id: `refund:${e.ref}:${x.id}`, src: "app", kind: "refund", day: dayOf(x.at), ref: e.ref, customer: e.customer, note: e.note, method: e.method, of: e.id, ...(e.whoseTip ? { whoseTip: true } : {}), ...one };
  });
}

/**
 * Every payment on every job, as entries, by the day the money came in. A job
 * nobody has paid for gives nothing. A payment undone in the app comes back
 * with `void`, so an entry already written is taken out of the totals.
 *
 * `facts`: what Stripe and PayPal say about a payment ({ fee, refunds: [{ id, cents, at }] }).
 * `owners`: the person keys of owners, so a tip is theirs only when they did the work.
 * A helper's cash tip never comes through the business: they keep it.
 */
export function fromJobs({ recs, jobs, facts = {}, owners = new Set(), today, dayOf = cincinnati }) {
  const byRef = new Map(jobs.map((j) => [j.ref, j])), out = [], paid = new Set();
  for (const rec of recs) {
    const job = { ...(rec.job || {}), ...(byRef.get(rec.ref) || {}) };
    const r = stampTax({ ...rec, job, payments: (rec.payments || []).map((p) => ({ ...p })) });
    if (live(r).some((p) => p.amountCents)) paid.add(rec.ref);
    const who = Object.keys(rec.workers || {}), ownersIn = who.filter((k) => owners.has(k)).length;
    const mine = who.length ? ownersIn === who.length : job.cal === "owner", mixed = ownersIn > 0 && !mine;
    for (const p of r.payments) {
      const f = facts[p.id] || {}, tip = N(p.tipCents), tax = N(p.tax?.cents);
      const e = {
        id: `pay:${rec.ref}:${p.id}`, src: "app", kind: "income", day: dayOf(p.at), ref: rec.ref, customer: job.name || "", note: job.title || "", method: p.method,
        priceCents: p.amountCents - tax, taxCents: tax, tipOwnerCents: mine ? tip : 0, tipTeamCents: mine || p.method === "cash" ? 0 : tip, tipCashCents: !mine && p.method === "cash" ? tip : 0, feeCents: N(f.fee),
        ...(tip && mixed ? { whoseTip: true } : {}), ...(p.void ? { void: true } : {}),
      };
      out.push(e, ...(p.void ? [] : refundsOf(e, f, dayOf)));
    }
  }
  const recFor = new Map(recs.map((r) => [r.ref, r]));
  for (const j of jobs) {
    // Paid on the website: nothing to tap in the app. It counts on the job's day, as in the sales tax report.
    if (!j.paidOnline || j.root || j.part?.[0] > 1 || j.day > today) continue;
    const rec = recFor.get(j.ref), total = rec?.totalCents ?? j.totalCents, t = taxIn(j, rec);
    if (!total) continue;
    const f = facts[`online:${j.ref}`] || {}, e = { id: `online:${j.ref}`, src: "app", kind: "income", day: j.day, ref: j.ref, customer: j.name || "", note: j.title || "", method: "online", priceCents: total - t.cents, taxCents: t.cents, tipOwnerCents: 0, tipTeamCents: 0, feeCents: N(f.fee),
      // Marked as paid in the app too: counted there. A job that never happened stays until Stripe shows the money went back.
      ...(paid.has(j.ref) ? { void: true } : {}) };
    out.push(e, ...(e.void ? [] : refundsOf(e, f, dayOf)));
  }
  return out;
}

const KEEP = ["day", "kind", "priceCents", "compCents", "taxCents", "tipOwnerCents", "tipTeamCents", "tipCashCents", "feeCents", "costCents", "cat", "miles", "method", "note", "customer", "whoseTip", "photo", "void"];
/**
 * Writes entries into the ledger ({ id: entry }). The same ones again change
 * nothing. One that's different now is changed, and what it said before stays
 * in its `log`. Returns null when there's nothing to write.
 */
export function merge(ledger, entries, now, by = "") {
  const next = { ...ledger };
  let n = 0;
  for (const e of entries) {
    const had = next[e.id];
    if (!had) { if (!e.void) { next[e.id] = { ...e, madeAt: now, ...(by ? { by } : {}) }; n++; } continue; }
    const was = {};
    for (const k of KEEP) if ((had[k] || 0) !== (e[k] || 0)) was[k] = had[k] ?? null;
    if (!Object.keys(was).length) continue;
    const { log = [], madeAt, by: first } = had, learned = Object.keys(was).join() === "feeCents" && !had.feeCents;
    next[e.id] = { ...e, madeAt, ...(first ? { by: first } : {}), log: learned ? log : [...log, { at: now, by, was }] }; // hearing the fee isn't a correction
    if (!e.void) delete next[e.id].void;
    n++;
  }
  return n ? next : null;
}

// ---- repeating bills ----------------------------------------------------------

const lastDay = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
export const billDay = (bill, month) => `${month}-${String(Math.min(bill.dayOfMonth, lastDay(month))).padStart(2, "0")}`;
export const nextMonth = (m) => (m.endsWith("-12") ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 5)}${String(Number(m.slice(5)) + 1).padStart(2, "0")}`);
/** What's come round since last time. A paused one adds nothing, and starting it again doesn't go back for the months it missed. */
export function billsDue(bills, today) {
  const entries = [], next = bills.map((b) => {
    let m = b.next;
    while (!b.paused && billDay(b, m) <= today) {
      entries.push({ id: `bill:${b.id}:${m}`, src: "bill", kind: "cost", day: billDay(b, m), costCents: b.costCents, cat: b.cat, note: b.note, bill: b.id });
      m = nextMonth(m);
    }
    return m === b.next ? b : { ...b, next: m };
  });
  return { entries, bills: next };
}
/** The first month a bill is added in, starting from today. */
export const startMonth = (bill, today) => { const m = today.slice(0, 7); return billDay(bill, m) >= today ? m : nextMonth(m); };

// ---- the accounting sheet -----------------------------------------------------

/**
 * The columns used, by letter, and the words their top cell must have. The
 * rest is never asked for: it holds receipts, screenshots and addresses. `why`
 * has names in it, so it's looked at once for card fees and not kept.
 */
export const COLS = {
  business: ["B", /^category/i], type: ["C", /^type/i], day: ["E", /^date/i], cost: ["H", /^cost/i], why: ["I", /^purpose/i], price: ["M", /^job cost/i],
  miles: ["Q", /^distance/i], tip: ["U", /^tip/i], tax: ["V", /^sales tax/i], who: ["W", /^who/i], taxed: ["Y", /^sales tax/i], cat: ["AK", /^type/i], received: ["AM", /^math check/i],
  discount: ["AR", /^discount calc/i], tipTeam: ["AU", /employee non-cash tip/i], tipCash: ["AV", /employee cash tip/i], tipOwner: ["AW", /^owner tip/i], comp: ["AX", /^card fee comp/i], fee: ["AY", /^card fee/i],
};
export const colIndex = (letters) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const FEE_ROW = /^(venmo|paypal|zelle|square|stripe|cash app)\b.*\bfee\b/i;

/** Cents from "$1,234.50", "-$3.20", "($3.20)" or 12.5. Null if it isn't a number. Empty is 0. */
export function moneyIn(v) {
  const s = String(v ?? "").trim();
  if (!s) return 0;
  const m = s.replace(/[$,\s]/g, "").replace(/^\((.*)\)$/, "-$1");
  return /^-?(\d+(\.\d*)?|\.\d+)(e-\d+)?$/i.test(m) ? Math.sign(Number(m)) * Math.round(Math.abs(Number(m)) * 100 + 1e-6) : null;
}
/** "1/31/2026" or "2026-01-31" as YYYY-MM-DD, or "" when it isn't a real day. */
export function dayIn(v) {
  const s = String(v ?? "").trim(), us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/), iso = s.match(/^(\d{4})-(\d\d)-(\d\d)\b/);
  const [y, m, d] = us ? [us[3], us[1], us[2]] : iso ? iso.slice(1) : [];
  if (!y) return "";
  const day = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, t = Date.parse(`${day}T12:00:00Z`);
  return t && new Date(t).toISOString().slice(0, 10) === day ? day : "";
}

/**
 * The sheet's rows as entries. `cell(rowIndex, key)` reads one, row 0 being the
 * headings. A row that's only half filled in is listed in `odd`, never guessed.
 */
export function readRows({ rows, cell, business }) {
  for (const [k, [, words]] of Object.entries(COLS)) if (!words.test(String(cell(0, k) ?? "").trim())) return { error: "wrong_tab" };
  const entries = [], odd = [], seen = new Map();
  for (let i = 1; i < rows; i++) {
    const g = (k) => String(cell(i, k) ?? "").trim(), type = g("type").toLowerCase(), day = dayIn(g("day")), row = i + 1;
    if (!type && !g("day") && !g("cost") && !g("price")) continue;
    if (g("business").toLowerCase() !== business.toLowerCase()) { if (!g("business")) odd.push({ row, day, why: "business" }); continue; }
    if (!day) { odd.push({ row, day, why: "day" }); continue; }
    const bad = [], $ = (k) => { const c = moneyIn(g(k)); if (c === null) bad.push(k); return c || 0; }, base = { src: "sheet", day, row };
    let e = null;
    if (type === "income") {
      const price = $("price"), off = $("discount"), typed = $("tax"), tip = $("tip"), helper = g("who").toLowerCase() !== "owner";
      const team = $("tipTeam"), cash = $("tipCash"), own = $("tipOwner") || (team || cash || helper ? 0 : tip);
      // The sheet works tax out at 7% of the price before the discount. A figure someone typed is kept.
      const tax = !price || /^(no$|exempt)/i.test(g("taxed")) ? 0 : off && Math.abs(typed - Math.round(price * 0.07)) <= 1 ? Math.round((price - off) * 0.07) : typed;
      e = { ...base, kind: "income", priceCents: price - off, compCents: $("comp"), feeCents: $("fee"), taxCents: tax, tipOwnerCents: own, tipTeamCents: team || (own || cash ? 0 : tip), tipCashCents: cash }; // a tip nobody split goes to whoever did the job
      const got = $("received"), adds = e.priceCents + tax + tip + e.compCents;
      // A cash tip the helper kept may be in what was received, or not.
      if (!bad.length && got && Math.abs(got - adds) > 5 && Math.abs(got - (adds - cash)) > 5) odd.push({ row, day, why: "total", gotCents: got, addsCents: adds });
      // More than half the price as a tip is often part of the price.
      if (!bad.length && price && tip > price / 2) odd.push({ row, day, why: "tip", gotCents: tip, addsCents: price });
      if (!price && !tipsOf(e)) e = null;
    } else if (type === "expense") {
      const costCents = $("cost");
      if (costCents) e = { ...base, kind: "cost", costCents, cat: FEE_ROW.test(g("why")) ? "fees" : SHEET_CATS[g("cat").toLowerCase()] || "none" };
    } else if (type === "mileage") {
      const miles = Number(g("miles").replace(/,/g, ""));
      if (miles > 0 && miles < 2000) e = { ...base, kind: "miles", miles, ...(g("who").toLowerCase() === "owner" ? {} : { team: true }) };
    }
    if (!e || bad.length) { odd.push({ row, day, why: ["income", "expense", "mileage"].includes(type) ? "amount" : "type" }); continue; }
    // A row is known by what it says, not where it is, so sorting the sheet loses nothing the owner decided.
    const say = JSON.stringify([e.kind, day, e.priceCents, e.costCents, e.miles, tipsOf(e), e.cat]), n = seen.get(say) || 0;
    seen.set(say, n + 1);
    entries.push({ id: `sheet:${shortHash(`${say}#${n}`)}`, ...e });
  }
  return { entries, odd };
}

/** A spreadsheet's own CSV download. Quotes, commas and line breaks inside a cell are fine. */
export function csvTable(text) {
  const out = [[]], s = String(text).replace(/^\ufeff/, "");
  let cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === "," || c === "\n") { out.at(-1).push(cell.replace(/\r$/, "")); cell = ""; if (c === "\n") out.push([]); }
    else cell += c;
  }
  out.at(-1).push(cell.replace(/\r$/, ""));
  return out;
}

// ---- once, not twice ----------------------------------------------------------

/** App entries that are one thing on the sheet: a job's payments together, anything else on its own. */
function groups(entries) {
  const out = new Map();
  for (const e of entries) {
    if (e.kind === "refund") continue;
    const id = e.kind === "income" ? `job:${e.ref}` : e.id;
    const g = out.get(id) || { id, kind: e.kind, days: [], priceCents: 0, tipCents: 0, taxCents: 0, costCents: 0, feeCents: 0, miles: 0, src: e.src, note: e.customer || e.note || "" };
    g.days.push(e.day); g.priceCents += N(e.priceCents); g.taxCents += N(e.taxCents); g.tipCents += tipsOf(e); g.feeCents += N(e.feeCents); g.costCents += N(e.costCents); g.miles += N(e.miles);
    out.set(id, g);
  }
  return [...out.values()];
}

/** How alike a sheet row and an app entry are: 2 the same thing, 1 maybe, 0 no. */
function alike(row, g) {
  const gap = Math.min(...g.days.map((d) => dayGap(d, row.day)));
  if (row.kind === "income") {
    if (gap > 3) return 0;
    const tip = tipsOf(row), all = row.priceCents + N(row.taxCents) + tip, gAll = g.priceCents + g.taxCents + g.tipCents;
    if (!row.priceCents) return tip && tip === g.tipCents && gap <= 1 ? 1 : 0;
    if (row.priceCents === g.priceCents) return gap <= 1 && (tip === g.tipCents || all === gAll) ? 2 : 1;
    return all === gAll || (gap <= 1 && Math.abs(row.priceCents - g.priceCents) <= g.priceCents * 0.05) ? 1 : 0;
  }
  if (row.kind === "cost") return row.costCents === g.costCents && gap <= 5 ? 1 : 0;
  return gap === 0 ? 1 : 0; // miles: the sheet may hold one row for the day or one per drive
}

/**
 * Puts the app's entries and the sheet's together, each thing once.
 *
 * A sure pair counts as the app's. A maybe is left out and shown to the owner,
 * so nothing is ever doubled while it waits: `choices[key]` is "same" or
 * "different". Two rows on the sheet that look the same both count, because
 * they usually are two, and the owner can drop one ("drop").
 */
export function combine({ app, sheet = [], choices = {} }) {
  const tipped = (e) => {
    const c = e.whoseTip && choices[`tip:${e.id}`], all = tipsOf(e);
    return c ? { ...e, whoseTip: false, tipCashCents: 0, tipOwnerCents: c === "mine" ? all : c === "split" ? Math.ceil(all / 2) : 0, tipTeamCents: c === "mine" ? 0 : c === "split" ? Math.floor(all / 2) : all } : e;
  };
  const mine = app.filter((e) => !e.void).map(tipped), look = [], aside = [], gs = groups(mine);
  const fees = mine.filter((e) => N(e.feeCents) > 0);
  const could = sheet.map((row) => ({ row, hits: gs.filter((g) => g.kind === row.kind).map((g) => ({ g, n: alike(row, g), key: `same:${row.id}~${g.id}` })).filter((x) => x.n && choices[x.key] !== "different") }));
  const claims = new Map();
  for (const { hits } of could) for (const x of hits) if (x.n === 2) claims.set(x.g.id, (claims.get(x.g.id) || 0) + 1);
  const kept = [];
  for (const { row, hits } of could) {
    const picked = hits.find((x) => choices[x.key] === "same"), sure = hits.filter((x) => x.n === 2);
    if (picked || (sure.length === 1 && claims.get(sure[0].g.id) === 1)) {
      const { g } = picked || sure[0];
      aside.push({ ...row, why: "same", as: g.id });
      // The app doesn't know the card fee on this one, and the sheet does.
      if (N(row.feeCents) && !g.feeCents) kept.push({ id: `fee:${row.id}`, src: "sheet", kind: "cost", day: row.day, row: row.row, cat: "fees", costCents: row.feeCents });
      continue;
    }
    // A fee typed as its own row, for a payment whose fee the app already has.
    if (row.kind === "cost" && row.cat === "fees" && fees.some((e) => e.feeCents === row.costCents && dayGap(e.day, row.day) <= 3)) { aside.push({ ...row, why: "same" }); continue; }
    const maybe = hits.sort((a, b) => b.n - a.n || Math.min(...a.g.days.map((d) => dayGap(d, row.day))) - Math.min(...b.g.days.map((d) => dayGap(d, row.day))))[0];
    if (maybe) { aside.push({ ...row, why: "ask" }); look.push({ what: "same", key: maybe.key, day: row.day, row, other: { ...maybe.g, day: maybe.g.days[0] } }); continue; }
    kept.push(row);
  }
  const twins = new Map(), counted = [];
  for (const row of [...kept].sort(byDay)) {
    const k = JSON.stringify([row.kind, row.day, row.priceCents, row.costCents, row.miles, tipsOf(row)]);
    const first = twins.get(k);
    if (first && choices[`twin:${row.id}`] === "drop") { aside.push({ ...row, why: "dropped" }); continue; }
    // Two drives the same length on one day are there and back.
    if (first && row.kind !== "miles" && !choices[`twin:${row.id}`]) look.push({ what: "twin", key: `twin:${row.id}`, day: row.day, row, other: first });
    if (!first) twins.set(k, row);
    counted.push(row);
  }
  const all = [...mine, ...counted].map((e) => (e.kind === "cost" && !PICK.includes(e.cat) && PICK.includes(choices[`cat:${e.id}`]) ? { ...e, cat: choices[`cat:${e.id}`] } : e)).sort(byDay);
  for (const e of all) {
    if (e.kind === "cost" && !PICK.includes(e.cat)) look.push({ what: "cat", key: `cat:${e.id}`, day: e.day, row: e });
    if (e.whoseTip) look.push({ what: "tip", key: `tip:${e.id}`, day: e.day, row: e });
  }
  return { entries: all, aside, look };
}

/** Jobs from the last 60 days that are over and have a price, with nothing marked as paid. */
export function openJobs({ jobs, recs, today }) {
  const recFor = new Map(recs.map((r) => [r.ref, r]));
  return jobs.filter((j) => {
    const rec = recFor.get(j.ref);
    return !(j.root || j.part?.[0] > 1 || j.paidOnline || j.day >= today || dayGap(j.day, today) > 60 || live(rec).length || /^(cant|owner)$/.test(rec?.outcome || "")) && (rec?.totalCents ?? j.totalCents);
  }).map((j) => { const rec = recFor.get(j.ref), all = rec?.totalCents ?? j.totalCents; return { ref: j.ref, day: j.day, customer: j.name || "", note: j.title || "", allCents: all, priceCents: all - taxIn(j, rec).cents }; });
}
/** The ones that aren't on the sheet either. */
export function unpaid({ open, entries, aside = [], choices = {} }) {
  const have = new Set(entries.map((e) => e.ref).filter(Boolean)), rows = [...entries, ...aside].filter((e) => e.src === "sheet" && e.kind === "income");
  return open.filter((j) => !have.has(j.ref) && !choices[`skip:${j.ref}`] && !rows.some((r) => dayGap(r.day, j.day) <= 3 && [j.priceCents, j.allCents].some((x) => Math.abs(r.priceCents - x) <= 100)))
    .map((j) => ({ what: "unpaid", key: `skip:${j.ref}`, day: j.day, row: j }));
}
/** A cost that's the same every month, with a month in the middle that hasn't got it: the row may have been forgotten. */
export function gaps(entries, choices = {}) {
  const same = new Map(), look = [], num = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
  for (const e of entries) if (e.kind === "cost" && N(e.costCents)) { const k = `${e.cat}:${e.costCents}`; same.set(k, [...(same.get(k) || []), e]); }
  for (const [k, list] of same) {
    const by = new Map(list.map((e) => [e.day.slice(0, 7), e])), months = [...by.keys()].sort(), span = num(months.at(-1)) - num(months[0]) + 1;
    if (months.length < 3 || months.length * 2 < span) continue;
    for (let m = nextMonth(months[0]); m < months.at(-1); m = nextMonth(m)) {
      const row = by.get(months.filter((x) => x < m).at(-1)), key = `gap:${m}:${k}`;
      if (!by.has(m) && !choices[key]) look.push({ what: "gap", key, day: `${m}-${String(Math.min(Number(row.day.slice(8)), lastDay(m))).padStart(2, "0")}`, row, times: months.length });
    }
  }
  return look;
}
/** A mileage rate the owner hasn't said yes or no to: a newer one we know of, or a new year with none. */
export function rateNews({ rates, choices = {}, today }) {
  const last = rates.map((r) => r.from).sort().at(-1), next = IRS_RATES.filter((r) => r.from <= today && r.from > last).at(-1), year = today.slice(0, 4);
  if (next && !choices[`rate:${next.from}`]) return [{ what: "rate", key: `rate:${next.from}`, day: next.from, from: next.from, milli: next.milli, nowMilli: rateOn(today, rates) }];
  return last < `${year}-01-01` && !choices[`rate:${year}`] ? [{ what: "rate", key: `rate:${year}`, day: `${year}-01-01`, from: `${year}-01-01`, nowMilli: rateOn(today, rates) }] : [];
}

// ---- drives -------------------------------------------------------------------

/** Where each person's jobs were on a day, in order: what there is to measure. */
export function driveDays({ jobs, recs, today, from }) {
  const recFor = new Map(recs.map((r) => [r.ref, r])), days = new Map();
  for (const j of [...jobs].sort((a, b) => a.startMs - b.startMs)) {
    if (j.day >= today || j.day < from || !j.address) continue;
    const rec = recFor.get(j.root || j.ref), d = (j.root ? rec?.parts?.[j.ref] : rec) || {};
    // Only jobs that happened: finished in the app, or paid.
    if (/^(cant|owner)$/.test(d.outcome || "") || !(/done$/.test(d.outcome || "") || j.paidOnline || live(rec).length)) continue;
    const k = `${j.day}:${j.cal}`;
    if (!days.has(k)) days.set(k, { id: k, day: j.day, cal: j.cal, stops: [] });
    const x = days.get(k);
    if (x.stops.at(-1)?.address !== j.address) x.stops.push({ address: j.address, name: j.name || "" });
  }
  return [...days.values()];
}
