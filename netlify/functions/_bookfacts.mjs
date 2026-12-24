import { stripeFor } from "./_cards.mjs";
import { apiBase, token } from "./_paypal.mjs";

/**
 * What Stripe and PayPal kept, and what went back to the customer, for each
 * payment they confirmed. Looks only: nothing here can move money.
 *
 *   { [payment id, or online:<job>]: { at, fee?, refunds?: [{ id, cents, at }] } }
 *
 * A payment is asked about again twice a day for 120 days, because a refund
 * can come later. One that can't be read keeps what was known before.
 */
const AGAIN_MS = 12 * 3600_000, OLD_MS = 120 * 86_400_000;
const toCents = (v) => Math.round(Number(v) * 100) || 0;
const fromIntent = (pi) => {
  const c = pi?.latest_charge;
  if (!c || typeof c !== "object") return null;
  return { ...(c.balance_transaction?.fee >= 0 ? { fee: c.balance_transaction.fee } : {}), refunds: (c.refunds?.data || []).filter((r) => r.status === "succeeded").map((r) => ({ id: r.id, cents: r.amount, at: r.created * 1000 })).sort((a, b) => a.at - b.at) };
};
const MORE = ["latest_charge.balance_transaction", "latest_charge.refunds"];

async function stripeCode(stripe, id) {
  return fromIntent((await stripe.checkout.sessions.retrieve(id, { expand: MORE.map((x) => `payment_intent.${x}`) })).payment_intent);
}
/** Paid on the website: the payment holds the time and the total, not the job. Two that fit is no answer. */
async function stripeOnline(stripe, j) {
  const { data } = await stripe.paymentIntents.search({ query: `status:'succeeded' AND metadata['slot']:'${new Date(j.startMs).toISOString()}'`, limit: 5, expand: MORE.map((x) => `data.${x}`) });
  const hit = data.filter((x) => x.amount === j.totalCents);
  return hit.length === 1 ? fromIntent(hit[0]) : null;
}
async function paypal(env, bearer, id) {
  const get = async (path) => { const r = await fetch(`${apiBase(env)}${path}`, { headers: { Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(7000) }); if (!r.ok) throw new Error(`paypal ${r.status}`); return r.json(); };
  const c = await get(`/v2/payments/captures/${encodeURIComponent(id)}`), fee = c.seller_receivable_breakdown?.paypal_fee?.value, out = { ...(fee === undefined ? {} : { fee: toCents(fee) }), refunds: [] };
  if (!/REFUNDED/.test(c.status)) return out;
  const order = c.supplementary_data?.related_ids?.order_id;
  if (!order) throw new Error("paypal refund with no order");
  out.refunds = ((await get(`/v2/checkout/orders/${encodeURIComponent(order)}`)).purchase_units || []).flatMap((u) => u.payments?.refunds || []).filter((r) => r.status === "COMPLETED").map((r) => ({ id: r.id, cents: toCents(r.amount.value), at: Date.parse(r.create_time) })).sort((a, b) => a.at - b.at);
  return out;
}

export async function learn({ env, recs, jobs, facts, now, today, stop }) {
  const next = { ...facts }, due = (id, at) => !facts[id] || (now - facts[id].at > AGAIN_MS && now - at < OLD_MS), todo = [];
  let bearer = null;
  const stripe = env.STRIPE_SECRET_KEY ? stripeFor(env) : null;
  for (const p of recs.flatMap((r) => r.payments || [])) {
    if (p.void || !due(p.id, p.at)) continue;
    if (p.proof === "stripe" && stripe) todo.push([p.id, () => stripeCode(stripe, p.id)]);
    if (p.proof === "paypal" && apiBase(env)) todo.push([p.id, async () => paypal(env, await (bearer ||= token(env, AbortSignal.timeout(7000))), p.id)]);
  }
  for (const j of jobs) if (stripe && j.paidOnline && !j.root && j.totalCents && j.day <= today && due(`online:${j.ref}`, j.startMs)) todo.push([`online:${j.ref}`, () => stripeOnline(stripe, j)]);
  todo.sort(([a], [b]) => (facts[a]?.at || 0) - (facts[b]?.at || 0));
  for (let i = 0; i < todo.length && Date.now() < stop; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async ([id, ask]) => {
      try { next[id] = { ...facts[id], ...await ask(), at: now }; } catch (e) { console.error("books fee", String(e?.type || e?.message || e).slice(0, 80)); next[id] = { ...facts[id], at: now }; }
    }));
  }
  return next;
}
