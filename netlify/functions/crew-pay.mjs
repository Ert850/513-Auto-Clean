import { SOURCES, linkKey, makeOrder, paypalOn, stateOf, validToken } from "./_crewpay.mjs";
import { settle } from "./_cards.mjs";
import { money, workDone } from "./_crew.mjs";
import { limited } from "./_ratelimit.mjs";
import { asRequest, changeBlob, openStore, siteEnv } from "./_store.mjs";
import { queueSync } from "./_sync.mjs";

/**
 * The customer's side of a PayPal or Venmo code (pay.html, _crewpay.mjs). The
 * token in the link is all it takes and all it opens: an amount, the sales tax
 * and tip in it, and whether it's paid. Never the job, a name, an address or who the detailer is.
 *
 *   POST { t, action: "look", approved? }                   -> { state, ... }   approved: PayPal just told the page yes
 *   POST { t, action: "order", source: "paypal"|"venmo" }   -> { id }
 *
 * `look` also finishes a payment they've approved, so the page after PayPal, a
 * reload, a second tab and the detailer's own screen all do the same thing.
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
  if (!paypalOn(env, event.live)) return json(503, { error: "off" });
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
    if (!mine(had).end) {
      rec = await settle({ store, giftStore: openStore("gift-locks", { live: event.live }), env, rec: had, approved: p.approved === true ? at.id : "", now });
      if (rec.payments.length > had.payments.length && workDone(rec) && money(rec.job, rec).due === 0) {
        await queueSync(store, changeBlob, env, { ...rec.job, id: rec.ref.slice(rec.ref.indexOf(":") + 1) }, { stage: "paid" }, now).catch((e) => console.error("crew sync", String(e?.message || e).slice(0, 120)));
      }
    }
    const answer = (r) => {
      const l = mine(r), state = stateOf(l, now);
      return { state, amountCents: l.amountCents, tipCents: l.tipCents, ...(l.tax ? { tax: l.tax } : {}), ...(state === "open" ? { clientId: env.PAYPAL_CLIENT_ID, declined: Boolean(l.declined) } : {}) };
    };
    if (p.action === "look") return json(200, answer(rec));
    if (p.action !== "order" || !SOURCES.includes(p.source)) return json(400, { error: "unknown_action" });
    if (stateOf(mine(rec), now) !== "open") return json(409, answer(rec));
    const made = await makeOrder({ store, env, rec, link: mine(rec), source: p.source, now });
    return made.id ? json(200, { id: made.id }) : json(409, answer(made.rec));
  } catch (e) {
    console.error("crew-pay", p?.action, String(e?.message || e).slice(0, 200));
    return json(502, { error: "failed" });
  }
}

export default asRequest(handle);
