/**
 * A pretend Stripe for the demo (server.mjs): the payment page _cards.mjs asks
 * for, and what the customer does on it. It never touches the network and no
 * money exists in it.
 */
import { GIFT_KIND, codeFor, codeHash } from "../../netlify/functions/_giftcards.mjs";

const sessions = (globalThis.__demoStripe ||= new Map());
const usd = (c) => `$${(c / 100).toFixed(2)}`;
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** One $120 gift card. Its code is at /codes. */
const SECRET = (process.env.GIFT_CODE_SECRET ||= "demo ".repeat(8));
export const demoGift = codeFor("demo", SECRET);
const card = (globalThis.__demoGift ||= { id: "pi_demogift1", amount: 12000, metadata: { kind: GIFT_KIND, gift_code_hash: codeHash(demoGift, SECRET), gift_value_cents: "12000", gift_balance_cents: "12000", gift_status: "active", gift_last4: demoGift.slice(-4) } });

export default class Stripe {
  checkout = { sessions: {
    create: async (o) => {
      const id = `cs_test_demo${sessions.size + 1}`;
      sessions.set(id, { id, url: `https://checkout.stripe.com/c/pay/${id}`, metadata: o.metadata, line_items: o.line_items, success_url: o.success_url, cancel_url: o.cancel_url, amount_total: o.line_items.reduce((n, l) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open" });
      return { ...sessions.get(id) };
    },
    retrieve: async (id, o) => {
      const s = { ...sessions.get(id) };
      if (o?.expand && s.payment_status === "paid") s.payment_intent = { latest_charge: { balance_transaction: { fee: Math.round(s.amount_total * 0.029) + 30 } } };
      return s;
    },
    expire: async (id) => {
      const s = sessions.get(id);
      if (s.status !== "open") throw new Error("not open");
      s.status = "expired";
      return { ...s };
    },
  } };
  paymentIntents = { search: async ({ query }) => ({ data: query.includes(card.metadata.gift_code_hash) ? [card] : [] }), retrieve: async () => structuredClone(card), update: async (_, o) => { Object.assign(card.metadata, o.metadata); return structuredClone(card); } };
}

/** `do`: pay or decline. Without it, the page itself. `here` turns the real site's address into this computer's. */
export function stripePage(id, how, here) {
  const s = sessions.get(id);
  if (!s) return { code: 404, body: "No such payment" };
  if (how === "pay" && s.status === "open") Object.assign(s, { status: "complete", payment_status: "paid" });
  if (how === "pay" && s.payment_status === "paid") return { code: 302, to: here(s.success_url) };
  const b = (label, to, main) => `<a href="${esc(to)}" style="display:block;padding:15px;border-radius:12px;margin-top:10px;text-align:center;font-weight:650;text-decoration:none;${main ? "background:#635bff;color:#fff" : "background:#eceef3;color:#1a1f36"}">${label}</a>`;
  const at = `/demo-stripe?cs=${id}`;
  return { code: 200, body: `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pretend Stripe</title><body style="margin:0;padding:28px 22px;font:17px/1.4 system-ui;color:#1a1f36;background:#fff"><main style="max-width:24rem;margin:auto">
<p style="background:#fff3cd;border-radius:10px;padding:10px 14px;margin:0 0 20px"><b>Pretend Stripe.</b> No real money.</p>
<p style="margin:0;color:#697386">513 Auto Clean</p><h1 style="margin:2px 0 16px;font-size:36px">${usd(s.amount_total)}</h1>
${s.line_items.map((l) => `<p style="display:flex;justify-content:space-between;margin:6px 0"><span>${esc(l.price_data.product_data.name)}</span><span>${usd(l.price_data.unit_amount)}</span></p>`).join("")}
${how === "decline" ? '<p role="alert" style="color:#c0123c;font-weight:600">Your card was declined. Try a different card.</p>' : ""}
${s.status === "open" ? b("Pay", `${at}&do=pay`, true) + b("Pay with a card that’s declined", `${at}&do=decline`) + b("Go back", here(s.cancel_url || s.success_url)) : `<p>This payment page is ${s.status === "expired" ? "closed" : "finished"}.</p>`}
</main></body></html>` };
}
