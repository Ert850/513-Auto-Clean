import Stripe from "stripe";
import { changeBlob } from "./_store.mjs";
import { withCard } from "./_giftlock.mjs";

/**
 * Stripe payments on a job nobody has seen the end of. The customer can pay
 * after the screen that showed the code is gone, and a gift card can be taken
 * from while the phone loses its signal. Asked whenever the job is read, and
 * every 10 minutes (crew-sync.mjs) while `cards/<ref>` says one is waiting.
 */
export const stripeFor = (env) => new Stripe(env.STRIPE_SECRET_KEY, { maxNetworkRetries: 1, timeout: 9000 });
const log = (e) => console.error("crew card", String(e?.type || e?.message || e).slice(0, 120));

/** `rec` brought up to date. `cancel` also closes a code that's still open; `all` also asks about a gift card used seconds ago. */
export async function settle({ store, giftStore, env, rec, cancel = false, all = false, now = Date.now() }) {
  const old = (g) => now - g.at > 45_000;
  const cards = (rec?.cards || []).filter((c) => !c.end), gifts = (rec?.giftWait || []).filter((g) => all || old(g));
  if (!(cards.length || gifts.length) || !env.STRIPE_SECRET_KEY) return rec;
  const stripe = stripeFor(env);
  const ends = (await Promise.all(cards.map(async (c) => {
    try {
      let cs = await stripe.checkout.sessions.retrieve(c.id);
      if (cancel && cs.status === "open" && cs.payment_status !== "paid") cs = await stripe.checkout.sessions.expire(c.id).catch(() => stripe.checkout.sessions.retrieve(c.id));
      return cs.payment_status === "paid" ? { cs, end: "paid" } : cs.status === "expired" ? { cs, end: "expired" } : null;
    } catch (e) { log(e); return null; }
  }))).filter(Boolean);
  const took = (await Promise.all(gifts.map(async (g) => {
    try { return { g, cents: await withCard(giftStore, g.pi, () => stripe.paymentIntents.retrieve(g.pi), async (pi, book) => book.used(g.req)) }; } catch (e) { log(e); return null; }
  }))).filter((x) => x && (x.cents || old(x.g))); // a new one with no answer yet stays waiting
  if (!ends.length && !took.length) return rec;
  const next = await changeBlob(store, `job/${rec.ref}`, (r) => {
    for (const { cs, end } of ends) {
      const c = r.cards.find((x) => x.id === cs.id);
      if (c) c.end = end;
      if (end !== "paid" || r.payments.some((x) => x.id === cs.id)) continue;
      const tipCents = Number(cs.metadata?.tipCents) || 0;
      r.payments.push({ id: cs.id, method: "card", amountCents: cs.amount_total - tipCents, tipCents, note: "", at: now, by: c?.by || "", proof: "stripe" });
    }
    for (const { g, cents } of took) giftDone(r, g, cents);
    return r;
  });
  if (!(next.cards || []).some((c) => !c.end) && !(next.giftWait || []).length) await store.delete(`cards/${rec.ref}`);
  return next;
}

/** Writes a gift card payment down, or drops the note of one that never went through. */
export function giftDone(r, g, cents) {
  r.giftWait = (r.giftWait || []).filter((x) => x.id !== g.id);
  if (cents && !r.payments.some((x) => x.id === g.id)) r.payments.push({ id: g.id, method: "gift", amountCents: cents, tipCents: 0, note: `Card ending ${g.last4}`, at: g.at, by: g.by, proof: "stripe" });
}
