/**
 * The customer's own email about a booking they started and did not finish
 * (owner, December 21: "a normal checkout unfinished cart type followup,
 * automatic, with a personal touch from the owner").
 *
 * cart-capture.mjs queues one when someone leaves with a name and an email;
 * cart-followup.mjs (every 2 minutes) sends it once it is `FOLLOWUP_DELAY_MS`
 * old; send-confirmation.mjs cancels it when the same email books. One email
 * per address per `RESEND_GAP_DAYS`, never after an unsubscribe.
 *
 * Off, byte for byte, until all three are set in Netlify:
 *   FOLLOWUP_SECRET      signs the queue keys and the unsubscribe link
 *   MAIL_POSTAL_ADDRESS  the LLC's address, which CAN-SPAM requires in the email
 *   RESEND_API_KEY       the booking email service
 * The postal address lives only in Netlify: the repo is public.
 */
import { createHmac } from "node:crypto";
import { getStore } from "@netlify/blobs";

export const FOLLOWUP_DELAY_MS = 5 * 60 * 1000;
export const RESEND_GAP_DAYS = 30;
const DAY_MS = 86_400_000;

export function followupConfigured(env = process.env) {
  return Boolean(env.FOLLOWUP_SECRET && env.MAIL_POSTAL_ADDRESS && env.RESEND_API_KEY);
}

/** A keyed hash of the address: the queue key and the unsubscribe token. Never the address itself. */
export function emailKey(email, secret = process.env.FOLLOWUP_SECRET) {
  return createHmac("sha256", String(secret)).update(String(email).trim().toLowerCase()).digest("hex").slice(0, 40);
}

function store() {
  return getStore({ name: "cart-followup", consistency: "strong" });
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/** Only a link back to this site reopens the form; anything else is dropped. */
export function safeResume(raw, site) {
  try {
    const u = new URL(String(raw || ""));
    return u.origin === new URL(site).origin ? u.toString() : "";
  } catch {
    return "";
  }
}

/** First word of the name they typed, for "Hi Sarah". */
export function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0].slice(0, 40);
}

/**
 * Queue one follow-up. Returns why nothing was queued, or "queued".
 * `c` is cart-capture's capture (name, email); `site` this deploy's address.
 */
export async function queueFollowup(c, { resume = "", picked = "", site, nowMs = Date.now(), env = process.env } = {}) {
  if (!followupConfigured(env)) return "off";
  if (!c?.email) return "no_email";
  const key = emailKey(c.email, env.FOLLOWUP_SECRET);
  const s = store();
  if (await s.get(`optout/${key}`)) return "opted_out";
  const last = Number(await s.get(`sent/${key}`)) || 0;
  if (last && nowMs - last < RESEND_GAP_DAYS * DAY_MS) return "recently_sent";
  await s.setJSON(`pending/${key}`, {
    name: firstName(c.name),
    email: c.email,
    picked: String(picked || "").slice(0, 80),
    resume: safeResume(resume, site),
    site,
    due: nowMs + FOLLOWUP_DELAY_MS,
  });
  return "queued";
}

/** They booked: no "you didn't finish" email. Never throws into a booking. */
export async function cancelFollowup(email, env = process.env) {
  try {
    if (!followupConfigured(env) || !email) return;
    await store().delete(`pending/${emailKey(email, env.FOLLOWUP_SECRET)}`);
  } catch (err) {
    console.error("[followup] cancel failed", String(err?.message || err).slice(0, 120));
  }
}

/** Unsubscribe by the link's key. */
export async function optOut(key) {
  if (!/^[a-f0-9]{40}$/.test(String(key))) return false;
  const s = store();
  await s.set(`optout/${key}`, String(Date.now()));
  await s.delete(`pending/${key}`);
  return true;
}

/**
 * Elijah's words (owner, December 21: "thank you for supporting local and
 * considering our help for your vehicle", an about-the-owner feel). Plain,
 * short, no em-dashes, one link.
 */
export function followupEmail({ name, picked, resume, site, key }, env = process.env) {
  const hi = name ? `Hi ${name},` : "Hi there,";
  const what = picked ? `a ${picked}` : "a detail";
  const link = resume || `${site}/book`;
  const unsub = `${site}/api/email-optout?k=${key}`;
  const phone = "(513) 279-2915";
  const subject = name ? `${name}, still want your car detailed?` : "Still want your car detailed?";
  const text = [
    hi,
    "",
    `It's Elijah, the owner of 513 Auto Clean. I saw you started booking ${what} but didn't get to finish. No pressure at all. I just wanted to make sure nothing on our end got in the way.`,
    "",
    `Your picks are saved here: ${link}`,
    "",
    "If you have a question about your car or the price, just reply to this email. It comes straight to me.",
    "",
    "Thanks for considering a local, student-run business for your car. It means a lot.",
    "",
    "Elijah Thacker",
    `Owner, 513 Auto Clean · ${phone}`,
    "",
    "--",
    `You're getting this one email because you started a booking at 513autoclean.com. Don't want emails like this? ${unsub}`,
    env.MAIL_POSTAL_ADDRESS,
  ].join("\n");
  const html =
    `<div style="font:15px/1.55 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b1b1b;max-width:520px">` +
    `<p>${esc(hi)}</p>` +
    `<p>It's Elijah, the owner of 513 Auto Clean. I saw you started booking ${esc(what)} but didn't get to finish. No pressure at all. I just wanted to make sure nothing on our end got in the way.</p>` +
    `<p><a href="${esc(link)}" style="display:inline-block;background:#E01A1A;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Finish my booking</a></p>` +
    `<p>If you have a question about your car or the price, just reply to this email. It comes straight to me.</p>` +
    `<p>Thanks for considering a local, student-run business for your car. It means a lot.</p>` +
    `<p>Elijah Thacker<br>Owner, 513 Auto Clean · <a href="tel:+15132792915" style="color:#1b1b1b">${phone}</a></p>` +
    `<p style="color:#777;font-size:12px;margin-top:28px">You're getting this one email because you started a booking at 513autoclean.com. ` +
    `<a href="${esc(unsub)}" style="color:#777">Don't email me about this again</a>.<br>${esc(env.MAIL_POSTAL_ADDRESS)}</p>` +
    `</div>`;
  return { subject, text, html, unsub };
}

/** Send every queued email that is due. Returns counts for the log line. */
export async function sendDue({ nowMs = Date.now(), env = process.env, send } = {}) {
  const out = { sent: 0, waiting: 0, failed: 0 };
  if (!followupConfigured(env)) return out;
  const s = store();
  const { blobs } = await s.list({ prefix: "pending/" });
  for (const b of blobs) {
    const key = b.key.slice("pending/".length);
    const job = await s.get(b.key, { type: "json" }).catch(() => null);
    if (!job) continue;
    if (job.due > nowMs) { out.waiting++; continue; }
    // Claimed before sending, so a slow run and the next one can't both send it.
    await s.delete(b.key);
    if (await s.get(`optout/${key}`)) continue;
    const mail = followupEmail({ ...job, key }, env);
    const ok = await send(job.email, mail).catch(() => false);
    if (ok) { out.sent++; await s.set(`sent/${key}`, String(nowMs)); } else out.failed++;
  }
  return out;
}
