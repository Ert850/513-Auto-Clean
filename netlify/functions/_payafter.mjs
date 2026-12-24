import crypto from "node:crypto";
import { calendarOf, customerOnEvent } from "./_aftercare.mjs";
import { gcalRequest } from "./_gcal.mjs";
import { sendMail } from "./_giftmail.mjs";
import { ADDONS, SEED_CATALOG, cleanEmail } from "./_pricing.mjs";
import { SHELL, esc } from "./send-confirmation.mjs";
import { change } from "./_crewpay.mjs";
import { Refused, money } from "./_crew.mjs";
import { changeBlob } from "./_store.mjs";

/**
 * What the customer's page offers once they've paid (docs/DETAILER-APP.md): a
 * receipt by email, and one plain question for a Google review.
 *
 * The address they type is used for that one email. It is never saved, logged
 * or passed on. The booking's own address is read from the calendar here and
 * only ever leaves as j***@gmail.com.
 *
 *   review/<hash>   { at, ref, by, opened }   when this customer was last asked, in the store `crew`
 */
export const AFTER_MS = 24 * 3600_000; // how long the paid page still offers these
const MAX_SENDS = 3, SEND_GAP_MS = 15_000; // for one payment
const ASK_AGAIN_MS = 183 * 86_400_000;

// ---- what they paid for ------------------------------------------------------

const NAMES = new Set([...SEED_CATALOG.packages, ...ADDONS].map((x) => x.name.toLowerCase()));
/** The services on the job, by our own names only: a calendar can hold anything, and this page is for whoever has the link. */
export function whatFor(job) {
  const known = (job?.vehicles || []).flatMap((v) => v.work).flatMap((w) => {
    const plain = w.replace(/^\+\s*/, "");
    return NAMES.has(plain.toLowerCase()) ? [plain] : plain.split(/,| \+ /).map((x) => x.trim()).filter((x) => NAMES.has(x.toLowerCase()));
  });
  return [...new Set(known)].slice(0, 8);
}

// ---- the receipt ---------------------------------------------------------------

/** The booking's own address, live from the calendar. "" when there's none, or no answer. */
async function bookingEmail(env, ref) {
  const at = ref.indexOf(":"), calendarId = calendarOf(env, ref.slice(0, at));
  if (!calendarId) return "";
  const r = await gcalRequest("GET", calendarId, `/${encodeURIComponent(ref.slice(at + 1))}`, { signal: AbortSignal.timeout(4000) }).catch(() => null);
  return r?.ok ? cleanEmail(customerOnEvent(r.data).email) : "";
}
const COMMON = /^(gmail|yahoo|outlook|hotmail|icloud|aol|live|msn|me|proton|protonmail)\.[a-z.]+$/;
/** Enough to know it's theirs. A domain of their own would say who they are, so it's left out. */
export const masked = (e) => { const [who, host] = (e || "").split("@"); return host ? `${who[0]}***@${COMMON.test(host) ? host : "..."}` : ""; };

export const paymentOf = (rec, link) => rec.payments.find((p) => p.id === link.pay && !p.void);
export const METHOD_NAMES = { card: "Card", paypal: "PayPal", venmo: "Venmo" };
const usd = (c) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function receiptMail({ rec, pay, test }) {
  const day = new Date(pay.at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });
  const tax = pay.tax?.cents || 0, { due } = money(rec.job, rec);
  const row = (k, v, bold) => `<tr><td style="padding:6px 0;${bold ? "font-weight:800;border-top:1px solid #e2e4df" : ""}">${esc(k)}</td><td align="right" style="padding:6px 0;${bold ? "font-weight:800;border-top:1px solid #e2e4df" : ""}">${v}</td></tr>`;
  const inner = `${test ? "<p><b>This is a test. No money was taken.</b></p>" : ""}<p>Paid ${esc(day)} by ${esc(METHOD_NAMES[pay.method] || "card")}.</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse">
${pay.amountCents - tax ? row(whatFor(rec.job).join(", ") || "Auto detail", usd(pay.amountCents - tax)) : ""}${tax ? row(`Sales tax, ${(pay.tax.rateBp / 100).toFixed(2)}%`, usd(tax)) : ""}${pay.tipCents ? row("Tip", usd(pay.tipCents)) : ""}${row("Total paid", usd(pay.amountCents + pay.tipCents), true)}
</table>${due > 0 ? `<p>Still to pay: ${usd(due)}</p>` : ""}`;
  return { subject: `${test ? "TEST. " : ""}Your 513 Auto Clean receipt`, html: SHELL("Your receipt", inner, `${usd(pay.amountCents + pay.tipCents)}, paid ${day}`) };
}

/** What the page may offer: whether receipts can go out at all, and the booking's address behind stars. */
export async function receiptOffer(env, rec, link) {
  if (!env.RESEND_API_KEY || !paymentOf(rec, link)) return null;
  return { left: MAX_SENDS - (link.receipts?.length || 0), to: masked(await bookingEmail(env, rec.ref)) };
}

/** Sends it once. Counted on the job before it goes, so two taps can't send two. */
export async function sendReceipt({ store, env, rec, link, email, booking, test, now }) {
  const pay = paymentOf(rec, link);
  if (!env.RESEND_API_KEY || !pay) throw new Refused("no_receipt");
  const to = booking === true ? await bookingEmail(env, rec.ref) : cleanEmail(email);
  if (!to) throw new Refused("bad_email");
  await change(store, rec.ref, link.id, (l) => {
    const sent = l.receipts || [];
    if (sent.length >= MAX_SENDS || sent.some((x) => now - x.at < SEND_GAP_MS)) throw new Refused("slow_down");
    l.receipts = [...sent, { at: now }];
  });
  if (await sendMail(env.RESEND_API_KEY, env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>", to, receiptMail({ rec, pay, test })) === "ok") return;
  // It never left, so it doesn't count.
  await change(store, rec.ref, link.id, (l) => { l.receipts = l.receipts.filter((x) => x.at !== now); });
  throw new Refused("not_sent");
}

// ---- the review ----------------------------------------------------------------

/**
 * Everyone is asked the same way, whatever they paid, tipped or said: at most
 * once in six months, and never again after they've opened the review page.
 * That's the closest we can tell to "has left one": Google doesn't say who did.
 */
const reviewKey = (rec) => `review/${crypto.createHash("sha256").update(rec.job?.phone || rec.ref).digest("hex")}`;
export async function mayAsk(store, rec, now) {
  const was = await store.get(reviewKey(rec), { type: "json" });
  return !was || (!was.opened && now - was.at >= ASK_AGAIN_MS);
}

/** The Google link if this page may show it. Writing that down is what stops the next ask. */
export async function reviewFor(store, rec, now) {
  const url = (await store.get("settings", { type: "json" }))?.reviewUrl;
  if (!url) return "";
  let ok;
  await changeBlob(store, reviewKey(rec), (was) => {
    // The same page loaded again still shows it. Asked by the detailer already: it doesn't.
    ok = was?.ref === rec.ref && was.by === "page" ? !was.opened : !was || (!was.opened && now - was.at >= ASK_AGAIN_MS);
    return ok && was?.ref !== rec.ref ? { at: now, ref: rec.ref, by: "page" } : was;
  });
  if (ok && !rec.asked) await changeBlob(store, `job/${rec.ref}`, (r) => { r.asked ||= { at: now, by: "page" }; return r; });
  return ok ? url : "";
}
export const reviewOpened = (store, rec) => changeBlob(store, reviewKey(rec), (was) => (was?.ref === rec.ref ? { ...was, opened: true } : was));
/** The detailer showed their own code. */
export const reviewShown = (store, rec, now) => changeBlob(store, reviewKey(rec), (was) => (was?.ref === rec.ref ? was : { at: now, ref: rec.ref, by: "crew", ...(was?.opened ? { opened: true } : {}) }));
