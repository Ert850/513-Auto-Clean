import Stripe from "stripe";
import { cincinnatiDay } from "./_pricing.mjs";
import { GIFT_KIND, appendLog, cardFromMeta, codeFor, codeHash, dollars, giftSecret, isExpired, requestHost, sameSecret, sendDeadline, sendRefusal, siteUrl } from "./_giftcards.mjs";
import { buyerEmail, recipientEmail, sendMail } from "./_giftmail.mjs";
import { mustCheck, mustUnlock } from "./_lock.mjs";
import { limited } from "./_ratelimit.mjs";
import { normEmail, readCookie, SESSION_COOKIE, sessionPerson, teamRequest, withOwner } from "./_admin.mjs";
import { openStore, siteEnv } from "./_store.mjs";
import { withCard } from "./_giftlock.mjs";

/**
 * Elijah's gift card tool (/gift-admin): look a card up by its code, take an
 * amount off it when a detail is paid with it, void it, or resend it.
 *
 * Behind the team app's sign-in, owners only (docs/DETAILER-APP.md). The older
 * GIFT_ADMIN_KEY (a long secret only Elijah has; compared in constant time)
 * still works while it's set; delete it in Netlify once the sign-in is on. Every change is written to the card's payment in Stripe with the
 * day, the amount and the note, so the history can't quietly drift from the
 * money. Each change carries the page's own request id, kept on the card
 * (gift_last_req): a double tap, or a retry after a lost answer, takes the
 * amount once.
 *
 * Before any change the card is read again by id, not from the search result:
 * search can trail a change by a minute. Stripe has no compare-and-set, so two
 * devices changing the SAME card in the same second could still race; this is
 * a one-person tool and the page says so (validation pass 1).
 */

const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  body: JSON.stringify(body),
});

const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The card's payment, found by its code, or by the Stripe payment id (pi_...):
 * a buyer who lost the card has no code, but Elijah can find the payment in
 * Stripe by their email and paste its id here (validation pass 3).
 */
export async function findCard(stripe, code, secret) {
  if (typeof code === "string" && /^pi_[A-Za-z0-9]{8,64}$/.test(code.trim())) {
    try {
      const pi = await stripe.paymentIntents.retrieve(code.trim());
      return pi?.metadata?.kind === GIFT_KIND && pi.metadata.gift_code_hash ? { pi } : { error: "not_found" };
    } catch {
      return { error: "not_found" };
    }
  }
  const hash = codeHash(code, secret);
  if (!hash) return { error: "bad_code" };
  const found = await stripe.paymentIntents.search({ query: `metadata['gift_code_hash']:'${hash}'`, limit: 2 });
  const pi = found.data.find((p) => p.metadata?.kind === GIFT_KIND && p.metadata?.gift_code_hash === hash);
  return pi ? { pi } : { error: "not_found" };
}

/** Takes an amount off a card already checked by the caller. Used here and by the team app (crew.mjs). */
export function takeOff(stripe, pi, { amountCents, note = "", requestId, day }) {
  const card = cardFromMeta(pi.metadata);
  const balance = card.balanceCents - amountCents;
  return stripe.paymentIntents.update(pi.id, { metadata: {
    gift_balance_cents: String(balance),
    gift_status: balance === 0 ? "used" : "active",
    gift_log: appendLog(card.log, `${day} used ${dollars(amountCents)}${note ? ` (${note})` : ""}, left ${dollars(balance)}`),
    gift_last_req: requestId,
  } });
}

const view = (pi) => {
  const c = cardFromMeta(pi.metadata);
  return { ...c, expired: isExpired(c, cincinnatiDay(Date.now())), last4: pi.metadata.gift_last4 || "", issued: pi.metadata.gift_issued || "", toEmail: pi.metadata.gift_to_email || "", deliver: pi.metadata.gift_deliver || "" };
};

/** Signed in to the team app as an owner: "" when not, or which check is needed first (docs/OWNER-LOCK.md). Using a card is the day's work; cancelling or resending one isn't. */
async function ownerSignedIn(event, action, env = process.env) {
  const sealed = env.ADMIN_SESSION_SECRET || "", owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!readCookie(event, SESSION_COOKIE) || sealed.length < 32 || !owner) return "";
  const store = openStore("admin-team", { live: event.live }), s = sessionPerson(event, withOwner(await store.get("people", { type: "json" }), owner), sealed);
  if (s?.person.role !== "owner") return "";
  if (action === "lookup" || action === "redeem") return await mustCheck(event, s, env, sealed, store) ? "quick" : "yes";
  return await mustUnlock(event, s, env, sealed, store) ? "unlock" : "yes";
}

/** Tests call this; Netlify calls the default export at the bottom (_store.mjs says why). */
export async function handle(event) {
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  // Tight: this is the one endpoint where guessing is the attack.
  if (limited(event, "gift-admin", 20)) return json(429, { error: "slow_down" });
  const key = siteEnv(event).STRIPE_SECRET_KEY;
  const secret = giftSecret();
  const adminKey = process.env.GIFT_ADMIN_KEY;
  if (!key || !secret) return json(503, { error: "unconfigured" });

  let p;
  try {
    p = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "bad_json" });
  }
  const keyOk = adminKey?.length >= 16 && sameSecret(p?.key, adminKey);
  const who = keyOk ? "yes" : await ownerSignedIn(event, p?.action);
  if (who === "unlock" || who === "quick") return json(403, { error: who });
  if (!who) return json(401, { error: "wrong_key" });

  const stripe = new Stripe(key);
  try {
    const hit = await findCard(stripe, p.code, secret);
    if (hit.error) return json(hit.error === "bad_code" ? 400 : 404, { error: hit.error });
    const read = () => stripe.paymentIntents.retrieve(hit.pi.id);
    if (p.action === "lookup") return json(200, { card: view(await read()) });
    if (!REQUEST_ID.test(p.requestId || "")) return json(400, { error: "bad_request_id" });
    return await withCard(openStore("gift-locks", { live: event.live }), hit.pi.id, read, async (pi, book) => {
    const card = cardFromMeta(pi.metadata);
    const day = cincinnatiDay(Date.now());
    const note = typeof p.note === "string" ? p.note.replace(/[;\u0000-\u001f]+/g, " ").trim().slice(0, 60) : "";

    // Already done (the answer to the first try was lost): say so, change nothing.
    if (pi.metadata.gift_last_req === p.requestId || book.used(p.requestId)) return json(200, { card: view(pi), repeated: true });
    // No Stripe idempotency key: Stripe would replay a failed answer for 24
    // hours (validation pass 2). gift_last_req above stops a change twice.
    const req = { gift_last_req: p.requestId };

    if (p.action === "redeem") {
      const amount = p.amountCents;
      if (!Number.isInteger(amount) || amount <= 0) return json(400, { error: "bad_amount" });
      if (card.status !== "active") return json(409, { error: "not_active", card: view(pi) });
      if (isExpired(card, day)) return json(409, { error: "expired", card: view(pi) });
      if (amount > card.balanceCents) return json(409, { error: "too_much", card: view(pi) });
      const updated = await book.spend(p.requestId, amount, () => takeOff(stripe, pi, { amountCents: amount, note, requestId: p.requestId, day }));
      return json(200, { card: view(updated) });
    }

    if (p.action === "void") {
      const metadata = { gift_status: "void", gift_balance_cents: "0", gift_log: appendLog(card.log, `${day} voided${note ? ` (${note})` : ""}`), ...req };
      const updated = await stripe.paymentIntents.update(pi.id, { metadata });
      return json(200, { card: view(updated) });
    }

    if (p.action === "resend") {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey) return json(503, { error: "no_email" });
      const session = await stripe.checkout.sessions.retrieve(pi.metadata.gift_session);
      const code = codeFor(session.id, secret);
      const link = `${siteUrl(process.env, requestHost(event))}/gift-certificate#s=${encodeURIComponent(session.id)}`;
      const toRecipient = p.to === "recipient";
      const to = toRecipient ? pi.metadata.gift_to_email : session.customer_details?.email;
      if (!to) return json(400, { error: "no_address" });
      // Where it's going is said from its delivery state, as in the webhook (pass 3).
      const deliver = toRecipient ? "sent" : pi.metadata.gift_deliver || "none";
      const shown = { ...card, sendOn: deliver === "pending" ? card.sendOn : "" };
      const msg = toRecipient
        ? recipientEmail({ card: shown, code, link })
        : buyerEmail({ card: shown, code, link, payCents: Number(pi.metadata.gift_pay_cents) || pi.amount, toEmail: pi.metadata.gift_to_email || "", deliver, sendBy: sendRefusal(session, pi.metadata, Date.now()) === null ? sendDeadline(session) : null });
      const from = process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>";
      if ((await sendMail(apiKey, from, to, msg)) !== "ok") return json(502, { error: "email_failed" });
      const metadata = { gift_log: appendLog(card.log, `${day} resent to the ${toRecipient ? "recipient" : "buyer"}`), ...req };
      // Sent to them now: the scheduled run must not send it again.
      if (toRecipient) Object.assign(metadata, { gift_deliver: "sent", gift_mail_to: "1" });
      const updated = await stripe.paymentIntents.update(pi.id, { metadata });
      return json(200, { card: view(updated) });
    }

    return json(400, { error: "bad_action" });
    });
  } catch (err) {
    if (err?.code === "busy") return json(429, { error: "slow_down" });
    console.error("gift-admin", err?.type, String(err?.message || "").slice(0, 200));
    return json(502, { error: "stripe" });
  }
}

export default teamRequest(handle);
