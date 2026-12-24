import Stripe from "stripe";
import { changeBlob } from "./_store.mjs";
import { withCard } from "./_giftlock.mjs";
import { GRACE_MS, change, linkIn, openLinks, owed, settlePaypal, tellOwner, total } from "./_crewpay.mjs";
import { money } from "./_crew.mjs";
import { stampTax } from "./_tax.mjs";

/**
 * Payments on a job nobody has seen the end of: Stripe's here, PayPal's in
 * _crewpay.mjs. The customer can pay
 * after the screen that showed the code is gone, and a gift card can be taken
 * from while the phone loses its signal. Asked whenever the job is read, and
 * every 10 minutes (crew-sync.mjs) while `cards/<ref>` says one is waiting.
 */
export const stripeFor = (env) => new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 1, timeout: 9000 });
const log = (e) => console.error("crew card", String(e?.type || e?.message || e).slice(0, 120));

/** A payment somewhere that this job still has to hear about. */
export const waiting = (r) => Boolean(r && ((r.cards || []).some((c) => !c.end) || r.giftWait?.length || openLinks(r).length));

/** `rec` brought up to date. `cancel` also closes a code that's still open; `all` also asks about a gift card used seconds ago. */
export async function settle({ now = Date.now(), ...o }) {
  let rec = await settlePaypal({ ...o, now, closeCards: (rec) => settleStripe({ ...o, now, rec, cancel: true }), rec: await settleStripe({ ...o, now }) });
  // Its code was closed just now, so its payment page closes too.
  if (stray(rec, now)) rec = await settleStripe({ ...o, now, rec });
  if (rec !== o.rec && !waiting(rec)) await o.store.delete(`cards/${rec.ref}`);
  return rec;
}

/** A payment page whose code is closed, or was up too long. */
const dead = (r, c, now) => { const l = c.link && linkIn(r, c.link); return Boolean(l && (l.end || l.off || now > l.until + GRACE_MS)); };
const stray = (r, now) => (r?.cards || []).some((c) => !c.end && dead(r, c, now));

/** A payment page at Stripe for a job: the detail, its sales tax and the tip on their own lines. */
export const makeSession = (env, { ref, amountCents, tipCents, tax, now, more }) => {
  const line = (name, c) => ({ quantity: 1, price_data: { currency: "usd", unit_amount: c, product_data: { name } } });
  const taxCents = tax?.cents || 0, metadata = { kind: "onsite", job: ref.slice(0, 500), amountCents, tipCents };
  return stripeFor(env).checkout.sessions.create({
    mode: "payment",
    line_items: [amountCents - taxCents && line("513 Auto Clean detail", amountCents - taxCents), taxCents && line(`Sales tax, ${(tax.rateBp / 100).toFixed(2)}%`, taxCents), tipCents && line("Tip", tipCents)].filter(Boolean),
    metadata,
    payment_intent_data: { metadata },
    expires_at: Math.floor(now / 1000) + 31 * 60,
    ...more,
  });
};
/** Closes one nobody may pay on. If that fails, its own half hour ends it. */
export const dropSession = (env, id) => stripeFor(env).checkout.sessions.expire(id).catch(log);

/**
 * Stripe's page for the customer's code. Nobody is sent there until it's on the
 * job, and only one is open at a time: a double tap, a second tab or coming
 * back from Stripe gets the same one. No `url` means the code can't be paid now.
 */
export async function startCard({ store, env, rec, link, back, now }) {
  const can = (l, r) => !l.end && !l.take && owed(r, l) && !r.giftWait?.length && now <= l.until;
  const mine = (r) => r.cards?.find((c) => !c.end && c.link === link.id);
  if (!can(link, rec)) return { rec };
  if (mine(rec)) return { rec: link.way === "card" ? rec : await change(store, rec.ref, link.id, (l) => { l.way = "card"; }), url: mine(rec).url };
  // Cards only, with Apple Pay and Google Pay: nothing that finishes days later.
  const cs = await makeSession(env, { ref: rec.ref, amountCents: link.amountCents, tipCents: link.tipCents, tax: link.tax, now, more: { payment_method_types: ["card"], success_url: `${back}&r=ok`, cancel_url: `${back}&r=back` } });
  let next;
  try {
    next = await change(store, rec.ref, link.id, (l, r) => {
      if (!can(l, r) || total(l) !== total(link) || r.cards?.some((c) => !c.end)) return;
      (r.cards ||= []).push({ id: cs.id, at: now, by: l.by, link: l.id, url: cs.url });
      l.way = "card";
      delete l.declined;
    });
  } catch (e) { await dropSession(env, cs.id); throw e; }
  const got = mine(next);
  if (got?.id !== cs.id) await dropSession(env, cs.id);
  await store.setJSON(`cards/${rec.ref}`, { at: now }); // crew-sync may have cleared it in between
  return { rec: next, url: total(linkIn(next, link.id)) === total(link) ? got?.url : undefined };
}
/** Closes Stripe's page and leaves the code up, for a new tip. If it was paid, that's on the record. */
export const closeCards = (o) => settleStripe({ ...o, cancel: true });

/** What Stripe kept, when it says so. The books work without it. */
async function feeOf(stripe, id) {
  try {
    const cs = await stripe.checkout.sessions.retrieve(id, { expand: ["payment_intent.latest_charge.balance_transaction"] });
    const fee = cs.payment_intent?.latest_charge?.balance_transaction?.fee;
    return Number.isInteger(fee) ? { feeCents: fee } : {};
  } catch (e) { log(e); return {}; }
}

async function settleStripe({ store, giftStore, env, rec, cancel = false, all = false, now }) {
  const old = (g) => now - g.at > 45_000;
  const cards = (rec?.cards || []).filter((c) => !c.end), gifts = (rec?.giftWait || []).filter((g) => all || old(g));
  if (!(cards.length || gifts.length) || !env.STRIPE_SECRET_KEY) return rec;
  const stripe = stripeFor(env);
  const ends = (await Promise.all(cards.map(async (c) => {
    try {
      let cs = await stripe.checkout.sessions.retrieve(c.id);
      if ((cancel || dead(rec, c, now)) && cs.status === "open" && cs.payment_status !== "paid") cs = await stripe.checkout.sessions.expire(c.id).catch(() => stripe.checkout.sessions.retrieve(c.id));
      return cs.payment_status === "paid" ? { cs, end: "paid", fee: await feeOf(stripe, c.id) } : cs.status === "expired" ? { cs, end: "expired" } : null;
    } catch (e) { log(e); return null; }
  }))).filter(Boolean);
  const took = (await Promise.all(gifts.map(async (g) => {
    try { return { g, cents: await withCard(giftStore, g.pi, () => stripe.paymentIntents.retrieve(g.pi), async (pi, book) => book.used(g.req)) }; } catch (e) { log(e); return null; }
  }))).filter((x) => x && (x.cents || old(x.g))); // a new one with no answer yet stays waiting
  if (!ends.length && !took.length) return rec;
  let paid;
  const next = await changeBlob(store, `job/${rec.ref}`, (r) => {
    paid = [];
    for (const { cs, end, fee } of ends) {
      const c = r.cards.find((x) => x.id === cs.id);
      if (c) c.end = end;
      if (end !== "paid" || r.payments.some((x) => x.id === cs.id)) continue;
      const tipCents = Number(cs.metadata?.tipCents) || 0;
      r.payments.push({ id: cs.id, method: "card", amountCents: cs.amount_total - tipCents, tipCents, note: "", at: now, by: c?.by || "", proof: "stripe", ...fee });
      stampTax(r);
      const l = c?.link && linkIn(r, c.link);
      paid.push({ id: cs.id, by: c?.by || "", cents: cs.amount_total, job: cs.amount_total > tipCents, late: Boolean(l?.end) });
      if (l && !l.take) Object.assign(l, { end: "paid", paidAt: now, pay: cs.id });
    }
    for (const { g, cents } of took) giftDone(r, g, cents);
    return r;
  });
  const m = money(next.job, next);
  for (const x of paid) {
    const twice = x.job && (next.job?.paidOnline || (m.total !== null && m.paid > m.total)), usd = (x.cents / 100).toFixed(2);
    if (twice) await tellOwner(store, next, x, `Paid twice. A card payment of $${usd} went through after this job was paid another way. Refund it in Stripe.`, now);
    else if (x.late) await tellOwner(store, next, x, `A card payment of $${usd} went through after its code was closed. It's counted on the job. Check that nothing else was collected.`, now);
  }
  return next;
}

/** Writes a gift card payment down, or drops the note of one that never went through. */
export function giftDone(r, g, cents) {
  r.giftWait = (r.giftWait || []).filter((x) => x.id !== g.id);
  if (!cents || r.payments.some((x) => x.id === g.id)) return;
  r.payments.push({ id: g.id, method: "gift", amountCents: cents, tipCents: 0, note: `Card ending ${g.last4}`, at: g.at, by: g.by, proof: "stripe" });
  stampTax(r);
}
