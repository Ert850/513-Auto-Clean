import crypto from "node:crypto";
import { apiBase, token } from "./_paypal.mjs";
import { isLive } from "./_pricing.mjs";
import { Refused, cents, dayOf, money } from "./_crew.mjs";
import { changeBlob } from "./_store.mjs";
import { stampTax, taxIn } from "./_tax.mjs";

/**
 * The customer's code (docs/DETAILER-APP.md). The detailer's phone shows it,
 * the customer picks a tip and a way to pay on /pay (crew-pay.mjs) on their own
 * phone, and the job is paid only once Stripe or PayPal says so. This file is
 * the code itself and PayPal's side; Stripe's is in _cards.mjs.
 *
 * Each code is a link in the job's own record, so every change to it is the
 * same compare-and-set write as the payments beside it:
 *
 *   links: [{ id, at, until, by, amountCents, tipCents,
 *             tipSet, seen, way,           a tip was picked, the page was opened, what they're paying with
 *             tax: { cents, rateBp },      how much of it is sales tax, to show them
 *             orders: { paypal, venmo },   made at PayPal, nothing taken
 *             take: { order, n, at, by },  being captured: only one ever is
 *             off,                         turned off while being captured: never sent again
 *             no,                          the order PayPal declined, until they approve it again
 *             pending,                     captured, but the money isn't here yet
 *             end, paidAt, pay }]          paid, closed, expired, failed or check; the payment it became
 *
 * An approval moves no money by itself. It's captured only after `take` is
 * written, and that is refused once the code is closed, too old, or no longer
 * owed. So cash, a new code and a late approval can't both win.
 *
 * Stripe takes the money by itself, so its payment page is in the job's `cards`
 * with this link's id before anyone is sent there, and `take` is refused while
 * one is open. PayPal's approval closes Stripe's page first; if that was paid
 * after all, PayPal is never captured. A new tip closes both.
 */
export const OPEN_MS = 30 * 60_000; // how long the page offers to pay
export const GRACE_MS = 15 * 60_000; // an approval started in time still counts this much later
const HOLD_MS = 12_000; // someone else is capturing it right now: longer than one request takes
const SURE_MS = 60_000; // after this a capture PayPal shows no trace of never happened
export const SOURCES = ["paypal", "venmo"];
export const MIN_CENTS = 50; // Stripe's smallest payment
export const TIP_PICKS = [0, 15, 20, 25];
/** The most a tip can be: the price of the job, or this if that's more. Stops 23.50 typed as 2350. */
const TIP_ROOM = 100_00;
/** The price of the job before tax. With no price on it yet, what the code asks for. */
export const tipBase = (rec, l) => taxIn(rec.job, rec).priceCents ?? l.amountCents - (l.tax?.cents || 0);
export const tipMax = (base) => Math.max(base, TIP_ROOM);

const newId = () => crypto.randomBytes(8).toString("hex");
const log = (what, e) => console.error("crew paypal", what, String(e?.message || e).slice(0, 200));
const usd = (c) => (c / 100).toFixed(2);
export const total = (l) => l.amountCents + l.tipCents;

/**
 * Pretend money never marks a real job paid, and a test copy never takes real
 * money: the live site takes live keys only, anywhere else test keys only.
 * `...Mode` is what's in Netlify: "live", "test" or "".
 */
export const stripeMode = (env) => /^(?:sk|rk)_(live|test)_/.exec(env.STRIPE_SECRET_KEY || "")?.[1] || "";
export const stripeOn = (env, live) => isLive("onsiteStripe") && stripeMode(env) === (live ? "live" : "test");
export const paypalMode = (env) => (env.PAYPAL_CLIENT_ID && env.PAYPAL_CLIENT_SECRET && apiBase(env) ? (env.PAYPAL_ENV === "live" ? "live" : "test") : "");
export const paypalOn = (env, live) => isLive("onsitePaypal") && paypalMode(env) === (live ? "live" : "test");
/** Every way the page offers, in order. Stripe is first; without it PayPal is. */
export const waysToPay = (env, live) => [...(stripeOn(env, live) ? ["card"] : []), ...(paypalOn(env, live) ? SOURCES : [])];

export const linkKey = (t) => `paylink/${crypto.createHash("sha256").update(t).digest("hex")}`;
export const validToken = (t) => typeof t === "string" && /^[A-Za-z0-9_-]{22}$/.test(t);
export function newLink({ amountCents, tipCents, tipSet, tax, by, now }) {
  return { t: crypto.randomBytes(16).toString("base64url"), link: { id: newId(), at: now, until: now + OPEN_MS, by, amountCents, tipCents, ...(tipSet ? { tipSet } : {}), ...(tax?.cents ? { tax } : {}), orders: {} } };
}

export const openLinks = (r) => (r?.links || []).filter((l) => !l.end);
/** Turns off every code nobody is being charged on. One being charged is never sent to PayPal again. */
export const closeLinks = (r) => { for (const l of openLinks(r)) { if (l.take) l.off = true; else l.end = "closed"; } };
/** Refuses another way to pay while PayPal may be taking the money, or has it and is holding it. */
export function stillPaying(r) {
  if (openLinks(r).some((l) => l.pending)) throw new Refused("paypal_pending");
  if (openLinks(r).some((l) => l.take)) throw new Refused("busy");
}
export const owed = (r, l) => { const { due } = money(r.job, r); return due === null || l.amountCents <= due; };

/** What the customer's page and the detailer's screen are told. */
export function stateOf(l, now) {
  if (l.end) return { paid: "paid", failed: "problem", check: "problem", expired: "expired" }[l.end] || "closed";
  return l.pending ? "pending" : l.take ? "working" : now > l.until ? "expired" : "open";
}
/** What the customer is doing, for the detailer's screen. */
export const stepOf = (l) => (l.declined ? "declined" : l.way || (!l.seen ? "scan" : l.tipSet ? "choose" : "tip"));

// ---- PayPal ------------------------------------------------------------------

let kept = null;
async function access(env) {
  const who = `${env.PAYPAL_ENV}:${env.PAYPAL_CLIENT_ID}`;
  if (kept?.who !== who || kept.until < Date.now()) kept = { who, until: Date.now() + 30 * 60_000, token: await token(env, AbortSignal.timeout(6000)) };
  return kept.token;
}
async function ask(env, method, path, { body, requestId } = {}) {
  const send = async () => fetch(`${apiBase(env)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await access(env)}`, "Content-Type": "application/json", Prefer: "return=representation", ...(requestId ? { "PayPal-Request-Id": requestId } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  let r = await send();
  if (r.status === 401) { kept = null; r = await send(); }
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data, issue: data?.details?.[0]?.issue || data?.name || "" };
}
const rightMoney = (a, l) => a?.currency_code === "USD" && a.value === usd(total(l));
/** Only an order made for this very code, at this very price. */
const fits = (o, l) => o?.purchase_units?.length === 1 && o.purchase_units[0].custom_id === l.id && rightMoney(o.purchase_units[0].amount, l);
const captureIn = (o) => { const all = o?.purchase_units?.[0]?.payments?.captures || []; return all.find((c) => c.status === "COMPLETED" || c.status === "PENDING") || all.at(-1) || null; };

export const change = (store, ref, id, fn) => changeBlob(store, `job/${ref}`, (r) => { fn(r.links.find((l) => l.id === id), r); return r; });
/** What PayPal kept, when it says so. */
const fee = (v) => (/^\d+(\.\d+)?$/.test(v ?? "") ? { feeCents: Math.round(Number(v) * 100) } : {});
export const linkIn = (r, id) => r?.links?.find((l) => l.id === id);

/**
 * The tip they picked: a share of the price before tax, or their own amount.
 * Worked out here. Anything started for the old total is dropped, and nothing
 * is changed while money may be moving. No `rec`: that tip can't be taken.
 */
export async function setTip({ store, rec, link, pct, tip }) {
  const base = tipBase(rec, link);
  const tipCents = TIP_PICKS.includes(pct) ? Math.round((base * pct) / 100) : typeof tip === "string" ? cents(tip) : null;
  if (tipCents === null || tipCents > tipMax(base)) return {};
  let ok;
  const next = await change(store, rec.ref, link.id, (l, r) => {
    ok = false;
    if (l.end || l.take || r.cards?.some((c) => !c.end)) return;
    if (l.tipCents !== tipCents) { l.tipCents = tipCents; l.orders = {}; delete l.no; }
    l.tipSet = ok = true;
    delete l.way; delete l.declined;
  });
  return { rec: next, ok };
}

/** Starts a payment at PayPal for the button they tapped. The amount is the code's, never the browser's. */
export async function makeOrder({ store, env, rec, link, source, now }) {
  if (!owed(rec, link)) return { rec: await change(store, rec.ref, link.id, (l, r) => { if (!l.end && !l.take && !owed(r, l)) l.end = "closed"; }) };
  if (link.way !== source) {
    rec = await change(store, rec.ref, link.id, (l) => { l.way = source; delete l.declined; });
    link = linkIn(rec, link.id);
  }
  if (link.orders[source]) return { rec, id: link.end || link.take ? undefined : link.orders[source] };
  const r = await ask(env, "POST", "/v2/checkout/orders", {
    // A double tap or a try sent again gets the same order back.
    requestId: `crew-${link.id}-${source}-${link.made || 0}-${total(link)}`,
    body: {
      intent: "CAPTURE",
      purchase_units: [{ amount: { currency_code: "USD", value: usd(total(link)) }, description: "513 Auto Clean detail", custom_id: link.id, soft_descriptor: "513AUTOCLEAN" }],
      payment_source: { [source]: { experience_context: { brand_name: "513 Auto Clean", shipping_preference: "NO_SHIPPING", ...(source === "paypal" ? { user_action: "PAY_NOW", payment_method_preference: "IMMEDIATE_PAYMENT_REQUIRED" } : {}) } } },
    },
  });
  if (!r.ok || !/^[A-Z0-9]{8,32}$/.test(r.data?.id || "")) throw new Error(`create ${r.status} ${r.issue}`);
  const next = await change(store, rec.ref, link.id, (l) => { if (!l.end && !l.take && !l.orders[source] && total(l) === total(link)) { l.orders[source] = r.data.id; l.made = (l.made || 0) + 1; } });
  // Closed, or another tip picked, while PayPal was answering: the order is left to run out, and nobody is sent to it.
  const l = linkIn(next, link.id);
  return { rec: next, id: l.end || l.take || total(l) !== total(link) ? undefined : l.orders[source] };
}

// ---- finishing ---------------------------------------------------------------

/** Every open code on a job, brought up to date. `cancel` first turns off the ones nobody is being charged on. `closeCards` closes Stripe's page (_cards.mjs). */
export async function settlePaypal({ store, env, rec, cancel = false, approved = "", closeCards, now }) {
  if (cancel && openLinks(rec).some((l) => !l.take)) rec = await changeBlob(store, `job/${rec.ref}`, (r) => { closeLinks(r); return r; });
  for (const { id, take, orders } of openLinks(rec)) {
    if (!apiBase(env) && (take || Object.keys(orders).length)) continue; // only PayPal knows, and it can't be asked
    try { rec = await settleLink({ store, env, rec, id, approved: approved === id, closeCards, now }); } catch (e) {
      log("settle", e);
      // It may have stopped after `take` was written: never answer "open" while money may be moving.
      rec = await store.get(`job/${rec.ref}`, { type: "json" });
    }
  }
  return rec;
}

/** Something about the money the owner has to look at: on their "Needs you" list. */
export async function tellOwner(store, rec, l, words, now) {
  const id = crypto.createHash("sha256").update(l.id).digest("hex").slice(0, 16);
  await store.setJSON(`report/${dayOf(now)}/${id}`, { id, type: "other", words, at: now, by: l.by, person: "", ref: rec.ref, job: rec.job ? `${rec.job.name}, ${rec.job.day}` : "", done: false });
}

async function settleLink({ store, env, rec, id, approved, closeCards, now }) {
  const edit = (fn) => change(store, rec.ref, id, fn);
  const get = async (order) => {
    const r = await ask(env, "GET", `/v2/checkout/orders/${order}`);
    if (!r.ok && r.status !== 404) throw new Error(`order ${r.status} ${r.issue}`);
    return r.ok ? r.data : null;
  };
  let link = linkIn(rec, id);

  if (link.pending) {
    const r = await ask(env, "GET", `/v2/payments/captures/${link.pending}`);
    if (!r.ok) throw new Error(`capture ${r.status} ${r.issue}`);
    return r.data.status === "PENDING" ? rec : write(r.data);
  }

  const mine = newId();
  let order, taken = false;
  if (link.take) {
    if (now - link.take.at < HOLD_MS) return rec;
    order = await get(link.take.order);
  } else {
    if (!owed(rec, link)) return edit((l, r) => { if (!l.end && !l.take && !owed(r, l)) l.end = "closed"; });
    for (const [source, x] of Object.entries(link.orders)) {
      const o = await get(x);
      if (!o) rec = await edit((l) => { if (!l.take && l.orders[source] === x) delete l.orders[source]; });
      // Money PayPal already has for this code is written down, however it was taken.
      else if (fits(o, link) && ["COMPLETED", "PENDING", "PARTIALLY_REFUNDED"].includes(captureIn(o)?.status)) { order = o; taken = true; break; }
      // Declined once: not again until they say yes again, on the page or by a new approval.
      else if (o.status === "APPROVED" && fits(o, link) && (link.no !== x || approved)) order ||= o;
      else if (o.status !== "APPROVED" && link.no === x) rec = await edit((l) => { if (l.no === x) delete l.no; });
    }
    const inTime = now <= link.until + GRACE_MS;
    if (!order || !(inTime || taken)) return inTime ? rec : edit((l) => { if (!l.end && !l.take) l.end = "expired"; });
    if (!taken && rec.cards?.some((c) => !c.end)) {
      rec = await closeCards(rec);
      if (linkIn(rec, id).end) return rec;
    }
    rec = await edit((l, r) => {
      if (l.end || l.take || !Object.values(l.orders).includes(order.id) || (!taken && (!owed(r, l) || r.giftWait?.length || r.cards?.some((c) => !c.end)))) return;
      l.tries = (l.tries || 0) + 1;
      l.take = { order: order.id, n: l.tries, at: now, by: mine };
      delete l.declined; delete l.no;
    });
    link = linkIn(rec, id);
    if (link.take?.by !== mine) return rec;
  }

  // Lets go of an approval that took no money. Only of the try it was asked about.
  const { n, by } = link.take;
  const release = (fn) => edit((l) => { if (l.take?.n === n && l.take.by === by && !l.pending && !l.end) { delete l.take; fn?.(l); if (l.off) l.end = "closed"; } });
  let cap = captureIn(order);
  if (!cap) {
    if (order?.status !== "APPROVED") return release();
    // The answer was lost and they've paid another way since: never sent again, and dropped once PayPal surely never took it.
    if (by !== mine && (link.off || !owed(rec, link))) return now - link.take.at > SURE_MS ? release((l) => { l.end = "closed"; }) : rec;
    // The same try keeps its id, so sending it again can't take the money twice.
    const r = await ask(env, "POST", `/v2/checkout/orders/${order.id}/capture`, { requestId: `crew-${id}-${n}` });
    if (r.ok) cap = captureIn(r.data);
    else if (r.issue === "ORDER_ALREADY_CAPTURED") cap = captureIn(await get(order.id));
    // A plain no, once the order itself shows nothing was taken. Anything else, nobody knows yet, and the next look asks again.
    else if (r.status >= 400 && r.status < 500 && ![408, 409, 429].includes(r.status) && r.issue !== "PREVIOUS_REQUEST_IN_PROGRESS") {
      log("capture", `${r.status} ${r.issue}`);
      const after = await get(order.id);
      cap = captureIn(after);
      if (!cap) return release((l) => { l.declined = true; if (after?.status === "APPROVED") l.no = order.id; });
    }
    if (!cap) throw new Error(`capture ${r.status} ${r.issue}`);
  }
  return write(cap);

  async function write(c) {
    const l = linkIn(rec, id);
    if (c.status === "PENDING") return edit((x) => { if (!x.end) x.pending = c.id; });
    if (c.status === "COMPLETED" || c.status === "PARTIALLY_REFUNDED") {
      if (!rightMoney(c.amount, l) || (c.custom_id && c.custom_id !== id)) {
        await tellOwner(store, rec, l, `PayPal took a payment that doesn't match this job. It isn't counted here. Look it up in PayPal: ${c.id}`, now);
        return edit((x) => { x.end = "check"; });
      }
      const next = await edit((x, r) => {
        Object.assign(x, { end: "paid", paidAt: now, pay: c.id });
        delete x.pending;
        if (r.payments.some((p) => p.id === c.id)) return;
        r.payments.push({ id: c.id, method: SOURCES.find((s) => x.orders[s] === x.take?.order) || "paypal", amountCents: x.amountCents, tipCents: x.tipCents, note: "", at: now, by: x.by, proof: "paypal", ...fee(c.seller_receivable_breakdown?.paypal_fee?.value) });
        stampTax(r);
      });
      const m = money(next.job, next);
      if (l.amountCents && (next.job?.paidOnline || (m.total !== null && m.paid > m.total))) await tellOwner(store, next, l, `Paid twice. A PayPal or Venmo payment of $${usd(total(l))} went through after this job was paid another way. Refund it in PayPal.`, now);
      return next;
    }
    if (l.pending) {
      await tellOwner(store, rec, l, `A PayPal payment of $${usd(total(l))} was pending and didn't clear. Collect it another way.`, now);
      return edit((x) => { x.end = "failed"; });
    }
    // Declined: that order is used up. The next try starts a new one.
    return release((x) => { for (const s of SOURCES) if (x.orders[s] === order.id) delete x.orders[s]; x.declined = true; });
  }
}
