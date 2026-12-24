import { SALES_TAX, placeFor, taxOn, taxPlace } from "./_pricing.mjs";

/**
 * Sales tax on a job in the team app (docs/SALES-TAX.md). Rates and the
 * address rules are in web/lib/pricing/tax.ts and config/sales-tax.json, the
 * same ones the booking site uses. No network here, so every rule is tested.
 *
 * Where a job's tax comes from, first match:
 *   "app"     worked out here, because the owner switched that state on (rec.tax)
 *   "booked"  the booking's own "Sales tax" line. Already in the total, never added again
 *   "none"    no tax in the price
 *
 * A tip is never part of it. Each payment keeps its own share, so a job paid
 * half in cash and half by card has the right tax on each and the shares add
 * up to the job's tax exactly. A gift card is a way to pay: the job's tax is
 * the same with one or without.
 */
export const STATES = Object.keys(SALES_TAX.states);
export const live = (r) => (r?.payments || []).filter((p) => !p.void);
const totalOf = (job, rec) => rec?.totalCents ?? job?.totalCents ?? null;

/** The place the owner picked for this job, or the one its address gives. */
export function placeOf(job, rec) {
  const p = rec?.taxPlace && taxPlace(rec.taxPlace.state, rec.taxPlace.county, job?.day || "");
  return p || placeFor(job?.address, job?.day || "");
}

/** The tax inside a job's total. */
export function taxIn(job, rec) {
  const total = totalOf(job, rec), place = placeOf(job, rec), at = { state: place.state, county: place.county };
  if (total && rec?.tax?.totalCents === total) return { kind: "app", cents: rec.tax.taxCents, rateBp: rec.tax.rateBp, priceCents: total - rec.tax.taxCents, ...at };
  if (total && job?.tax && total === job.totalCents) return { kind: "booked", cents: job.tax.cents, rateBp: job.tax.rateBp, priceCents: total - job.tax.cents, ...at };
  return { kind: "none", cents: 0, rateBp: 0, priceCents: total, ...at };
}

/** How much of the next `amountCents` toward the job is tax. */
export function taxShare(job, rec, amountCents) {
  const total = totalOf(job, rec), t = taxIn(job, rec);
  if (!t.cents || !(amountCents > 0)) return 0;
  const before = live(rec), paid = before.reduce((n, p) => n + p.amountCents, 0), had = before.reduce((n, p) => n + (p.tax?.cents || 0), 0);
  return Math.min(amountCents, Math.max(0, Math.round((t.cents * Math.min(paid + amountCents, total)) / total) - had));
}

/** Writes each payment's share on it. `again` starts over, after the owner changed the job's tax. */
export function stampTax(r, again = false) {
  const done = { ...r, payments: [] };
  for (const p of r.payments) {
    if (!p.void && (again || !p.tax)) {
      const t = taxIn(r.job, r);
      p.tax = { cents: taxShare(r.job, done, p.amountCents), rateBp: t.rateBp, state: t.state, county: t.county, kind: t.kind };
    }
    done.payments.push(p);
  }
  return r;
}

// ---- the owner's switches ----------------------------------------------------

/** settings.tax: { OH: { on, exterior, interior, at, by } }. Nothing saved is off. */
export const taxOnFor = (set, state) => Boolean(set?.[state]?.on);
const anyOn = (set) => STATES.some((s) => taxOnFor(set, s));

/** What kind of work a job is, from its packages, or its title when none are listed. Unclear counts as both. */
export function kindsOf(job) {
  const found = new Set(), listed = (job?.vehicles || []).flatMap((v) => v.work);
  for (const w of listed.length ? listed : [job?.title]) {
    const inside = /interior|seat|carpet|upholster|odor|ozone|pet hair|stain|leather/i.test(w), outside = /exterior|wash|wax|polish|paint|ceramic|coating|headlight|glass|water spot|wheel|clay/i.test(w);
    if (inside || !outside) found.add("interior");
    if (outside || !inside) found.add("exterior");
  }
  return [...found];
}

/** The rate for a price typed in the app, or why there isn't one. Off, or not taxed: 0 and no reason. */
export function rateFor(job, rec, set) {
  const place = placeOf(job, rec), at = { state: place.state, county: place.county, rateBp: 0, why: "" };
  if (!anyOn(set)) return at;
  if (place.state && !taxOnFor(set, place.state)) return at;
  if (place.problem) return { ...at, why: place.problem };
  const taxed = kindsOf(job).map((k) => set[place.state][k] === true);
  if (taxed.every(Boolean)) return { ...at, rateBp: place.rateBp };
  return taxed.some(Boolean) ? { ...at, why: "mixed" } : at;
}

/** A price before tax becomes the job's total. */
export function priced(priceCents, rateBp) {
  const taxCents = taxOn(priceCents, rateBp);
  return { totalCents: priceCents + taxCents, taxCents, rateBp };
}
/** The tax already inside a total. */
export function within(totalCents, rateBp) {
  return { totalCents, taxCents: totalCents - Math.round((totalCents * 10_000) / (10_000 + rateBp)), rateBp };
}

/**
 * What the app shows. `check`: a state is on and this price has no tax the app
 * can vouch for, so the owner looks. It's never worked out by a guess.
 */
export function taxView(job, rec, set) {
  const t = taxIn(job, rec), next = rateFor(job, rec, set);
  const settled = t.kind !== "none" || t.priceCents === null || job?.paidOnline || (!next.rateBp && !next.why);
  return { kind: t.kind, cents: t.cents, rateBp: t.rateBp, priceCents: t.priceCents, state: t.state, county: t.county, next: { rateBp: next.rateBp, why: next.why }, check: settled ? "" : next.why || "no_tax_line" };
}

// ---- the month, for a return -------------------------------------------------

export const placeName = (state, county) => (!state ? "Place not worked out" : county ? `${county[0].toUpperCase()}${county.slice(1)} County` : `${SALES_TAX.states[state].name}, whole state`);

/**
 * Sales and tax by place for one month, by the day the money came in.
 * `jobs`: the month's calendar jobs, which hold what was booked online and
 * never touched here. `recs`: every job record. Tips stay out of sales.
 */
export function monthTax({ recs, jobs, inMonth, dayOf, today }) {
  const byRef = new Map(jobs.map((j) => [j.ref, j])), seen = new Set(), lines = [], open = [], look = [];
  const name = (j) => ({ ref: j.ref, customer: j.name || "", title: j.title || "", day: j.day });
  let tips = 0;
  for (const rec of recs) {
    const cal = byRef.get(rec.ref), job = { ...(rec.job || {}), ...(cal || {}) };
    const r = stampTax({ ...rec, job, payments: (rec.payments || []).map((p) => ({ ...p })) });
    if (live(r).some((p) => p.amountCents)) seen.add(rec.ref);
    for (const p of live(r)) {
      const day = dayOf(p.at);
      if (!inMonth(day)) continue;
      tips += p.tipCents;
      if (p.amountCents) lines.push({ ...name(job), day, method: p.method, amountCents: p.amountCents, tax: p.tax });
    }
  }
  const recFor = new Map(recs.map((r) => [r.ref, r]));
  for (const j of jobs) {
    if (j.root || j.part?.[0] > 1 || !inMonth(j.day) || j.day > today) continue;
    const rec = recFor.get(j.ref), t = taxIn(j, rec), tax = { cents: t.cents, rateBp: t.rateBp, state: t.state, county: t.county, kind: t.kind }, total = totalOf(j, rec);
    if (!total || seen.has(j.ref)) continue;
    if (j.paidOnline) lines.push({ ...name(j), method: "online", amountCents: total, tax });
    else if (!/^(cant|owner)$/.test(rec?.outcome || "")) open.push({ ...name(j), amountCents: total, tax });
  }
  lines.sort((a, b) => a.day.localeCompare(b.day));
  for (const l of [...lines, ...open]) {
    const rec = recFor.get(l.ref), job = byRef.get(l.ref) || rec?.job;
    // A booking whose price was typed over: the tax inside the new price isn't known.
    const problem = job?.tax && l.tax.kind === "none" ? "price_changed" : job ? placeOf(job, rec).problem : "no_zip";
    if (problem && !look.some((x) => x.ref === l.ref)) look.push({ ref: l.ref, customer: l.customer, day: l.day, why: problem });
  }
  const places = new Map();
  for (const l of lines) {
    const k = `${l.tax.state}:${l.tax.county || ""}`;
    const g = places.get(k) || { state: l.tax.state, county: l.tax.county, name: placeName(l.tax.state, l.tax.county), rates: [], salesCents: 0, taxableCents: 0, untaxedCents: 0, taxCents: 0, methods: {} };
    const sale = l.amountCents - l.tax.cents;
    g.salesCents += sale; g.taxCents += l.tax.cents;
    g[l.tax.rateBp ? "taxableCents" : "untaxedCents"] += sale;
    if (l.tax.rateBp && !g.rates.includes(l.tax.rateBp)) g.rates.push(l.tax.rateBp);
    const m = (g.methods[l.method] ||= { salesCents: 0, taxCents: 0 });
    m.salesCents += sale; m.taxCents += l.tax.cents;
    places.set(k, g);
  }
  const order = [...STATES, ""];
  const list = [...places.values()].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || b.salesCents - a.salesCents);
  const sum = (k) => list.reduce((n, g) => n + g[k], 0);
  return { places: list, salesCents: sum("salesCents"), taxableCents: sum("taxableCents"), untaxedCents: sum("untaxedCents"), taxCents: sum("taxCents"), tipsCents: tips, lines, open, look };
}
