import { MIN_CENTS, SOURCES, TIP_PICKS, change, linkKey, makeOrder, setTip, stateOf, tipBase, tipMax, total, validToken, waysToPay } from "./_crewpay.mjs";
import { closeCards, settle, startCard } from "./_cards.mjs";
import { Refused, money, workDone } from "./_crew.mjs";
import { requestHost, siteUrl } from "./_giftcards.mjs";
import { AFTER_MS, paymentOf, receiptOffer, reviewFor, reviewOpened, sendReceipt, whatFor } from "./_payafter.mjs";
import { limited } from "./_ratelimit.mjs";
import { asRequest, changeBlob, openStore, siteEnv } from "./_store.mjs";
import { queueSync } from "./_sync.mjs";

/**
 * The customer's side of a code (pay.html, _crewpay.mjs). The token in the link
 * is all it takes and all it opens: the services, the amount, the sales tax and
 * tip in it, and whether it's paid. Never a name, an address, a full email or
 * who the detailer is.
 *
 *   POST { t, action: "look", approved?, back? }            -> { state, ... }   approved: PayPal just told the page yes. back: they left Stripe's page
 *   POST { t, action: "tip", pct | tip: "12.50" }           -> { state, ... }
 *   POST { t, action: "card" }                              -> { url }          Stripe's own payment page
 *   POST { t, action: "order", source: "paypal"|"venmo" }   -> { id }
 *   POST { t, action: "receipt", email | booking: true }    -> { ok }           once paid
 *   POST { t, action: "review" }                            -> { ok }           they opened the review page
 *
 * `look` also finishes a payment they've made or approved, so the page after
 * Stripe or PayPal, a reload, a second tab and the detailer's own screen all do
 * the same thing. The address Stripe sends them back to is never proof.
 */
const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  body: JSON.stringify(body),
});

export async function handle(event) {
  const env = siteEnv(event);
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "crew-pay", 90)) return json(429, { error: "slow_down" });
  const ways = waysToPay(env, event.live);
  if (!ways.length) return json(503, { error: "off" });
  let p;
  try { p = JSON.parse(event.body || "{}"); } catch { return json(400, { error: "bad_json" }); }
  if (!validToken(p?.t)) return json(404, { state: "gone" });
  const now = Date.now();
  try {
    const store = openStore("crew", { live: event.live });
    const at = await store.get(linkKey(p.t), { type: "json" });
    const had = at && await store.get(`job/${at.ref}`, { type: "json" });
    const mine = (r) => r.links.find((l) => l.id === at.id);
    if (!had?.links || !mine(had)) return json(404, { state: "gone" });

    let rec = had;
    const o = { store, giftStore: openStore("gift-locks", { live: event.live }), env, now };
    const news = async () => {
      if (rec.payments.length > had.payments.length && workDone(rec) && money(rec.job, rec).due === 0) {
        await queueSync(store, changeBlob, env, { ...rec.job, id: rec.ref.slice(rec.ref.indexOf(":") + 1) }, { stage: "paid" }, now).catch((e) => console.error("crew sync", String(e?.message || e).slice(0, 120)));
      }
    };
    if (!mine(had).end || had.cards?.some((c) => !c.end && c.link === at.id)) {
      rec = await settle({ ...o, rec: had, approved: p.approved === true ? at.id : "" });
      await news();
    }
    const answer = (r) => {
      const l = mine(r), state = stateOf(l, now), all = money(r.job, r).total, base = tipBase(r, l);
      const said = { state, amountCents: l.amountCents, tipCents: l.tipCents, ...(l.tax ? { tax: l.tax } : {}), ...(event.live ? {} : { test: true }) };
      if (state === "paid") said.what = whatFor(r.job);
      if (state !== "open") return said;
      return {
        ...said, what: whatFor(r.job), tipSet: Boolean(l.tipSet), declined: Boolean(l.declined), methods: ways,
        ...(all > l.amountCents ? { ofCents: all } : {}), // a part of the job, or only a tip
        tips: TIP_PICKS.map((pct) => ({ pct, cents: Math.round((base * pct) / 100) })), tipMax: tipMax(base),
        ...(ways.includes("paypal") ? { clientId: env.PAYPAL_CLIENT_ID } : {}),
      };
    };
    const l = mine(rec), paidNow = l.end === "paid" && now - (l.paidAt || 0) < AFTER_MS;
    /** Once it's paid: how, and what they can still do. Neither offer may ever hide that it's paid. */
    const after = async () => {
      const quiet = (what) => (e) => { console.error("crew-pay", what, String(e?.message || e).slice(0, 120)); return null; };
      const [receipt, review] = await Promise.all([receiptOffer(env, rec, l).catch(quiet("receipt")), reviewFor(store, rec, now).catch(quiet("review"))]);
      return { method: paymentOf(rec, l)?.method || "", ...(receipt ? { receipt } : {}), ...(review ? { review } : {}) };
    };

    if (p.action === "look") {
      if (stateOf(l, now) === "open" && (!l.seen || (p.back === true && l.way === "card"))) rec = await change(store, rec.ref, at.id, (x) => { x.seen = true; if (p.back === true && x.way === "card") delete x.way; });
      return json(200, { ...answer(rec), ...(paidNow ? await after() : {}) });
    }
    if (p.action === "receipt" || p.action === "review") {
      if (!paidNow) return json(409, { error: "no_receipt" });
      if (p.action === "review") { await reviewOpened(store, rec); return json(200, { ok: true }); }
      if (limited(event, "crew-receipt", 6)) return json(429, { error: "slow_down" });
      await sendReceipt({ store, env, rec, link: l, email: p.email, booking: p.booking, test: !event.live, now });
      return json(200, { ok: true });
    }
    const known = p.action === "tip" || (p.action === "card" && ways.includes("card")) || (p.action === "order" && SOURCES.includes(p.source) && ways.includes(p.source));
    if (!known) return json(400, { error: "unknown_action" });
    if (stateOf(l, now) !== "open") return json(409, answer(rec));
    if (p.action === "tip") {
      // A payment page already open has the old total on it.
      if (rec.cards?.some((c) => !c.end)) { rec = await closeCards({ ...o, rec }); await news(); }
      if (stateOf(mine(rec), now) !== "open") return json(409, answer(rec));
      const set = await setTip({ store, rec, link: mine(rec), pct: p.pct, tip: p.tip });
      if (!set.rec) return json(400, { error: "bad_tip" });
      return json(set.ok ? 200 : 409, answer(set.rec));
    }
    if (total(l) < MIN_CENTS) return json(409, { ...answer(rec), error: "too_small" });
    if (p.action === "card") {
      const card = await startCard({ store, env, rec, link: l, back: `${siteUrl(env, requestHost(event))}/pay?t=${p.t}`, now });
      return card.url ? json(200, { url: card.url }) : json(409, answer(card.rec));
    }
    const made = await makeOrder({ store, env, rec, link: l, source: p.source, now });
    return made.id ? json(200, { id: made.id }) : json(409, answer(made.rec));
  } catch (e) {
    if (e instanceof Refused) return json(e.code === "slow_down" ? 429 : 409, { error: e.code });
    if (e?.code === "busy") return json(409, { error: "busy" });
    console.error("crew-pay", p?.action, String(e?.message || e).slice(0, 200));
    return json(502, { error: "failed" });
  }
}

export default asRequest(handle);
