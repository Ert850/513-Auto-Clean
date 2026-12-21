/**
 * The customer's own email about a booking they started and did not finish
 * (owner, December 21: "a normal checkout unfinished cart type followup,
 * automatic, with a personal touch from the owner").
 *
 * cart-capture.mjs queues one when someone leaves with a name and an email;
 * cart-followup.mjs (every 2 minutes) sends it once it is due;
 * send-confirmation.mjs marks the address as booked, which stops it. The
 * numbers are config/followup.json; what may go in the email is
 * web/lib/booking/followup.ts.
 *
 * Off until all three are set in Netlify:
 *   FOLLOWUP_SECRET      signs the queue keys and the unsubscribe link
 *   MAIL_POSTAL_ADDRESS  the LLC's address, which CAN-SPAM requires in the email
 *   RESEND_API_KEY       the booking email service
 * The postal address lives only in Netlify: the repo is public.
 *
 * The store (_store.mjs), one entry per address under a keyed hash of it:
 *   pending/<key>   the queued email; the only place the address itself is kept
 *   sent/<key>      when one last went (or is going: written before sending)
 *   booked/<key>    when that address last booked
 *   optout/<key>    unsubscribed
 *   ip/<day>/<hash>/<n>, day/<day>/<key>   the daily limits
 */
import { createHmac } from "node:crypto";
import { FOLLOWUP, businessPhone, cincinnatiDay, finishLink, greetingName } from "./_pricing.mjs";
import { inTime } from "./_detailers.mjs";
import { lambdaStore } from "./_store.mjs";

export const FOLLOWUP_STORE = "cart-followup";
const MIN_MS = 60_000;
const QUIET_MS = FOLLOWUP.quietDays * 86_400_000;

export function followupConfigured(env = process.env) {
  return Boolean(env.FOLLOWUP_SECRET && env.MAIL_POSTAL_ADDRESS && env.RESEND_API_KEY);
}

const hash = (value, secret) => createHmac("sha256", String(secret)).update(String(value)).digest("hex").slice(0, 40);

/** A keyed hash of the address: the queue key and the unsubscribe token. Never the address itself. */
export function emailKey(email, secret = process.env.FOLLOWUP_SECRET) {
  return hash(String(email).trim().toLowerCase(), secret);
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
));

const recent = (at, nowMs) => Boolean(Number(at)) && nowMs - Number(at) < QUIET_MS;

/** Why this address gets nothing, or "". */
async function quiet(s, key, nowMs) {
  if (await s.get(`optout/${key}`)) return "opted_out";
  if (recent(await s.get(`booked/${key}`), nowMs)) return "booked";
  if (recent(await s.get(`sent/${key}`), nowMs)) return "recently_sent";
  return "";
}

/** One of this connection's emails for today. Each is its own key, written only if new, so a burst can't pass the limit. */
async function ipTurn(s, ip, nowMs, secret) {
  const base = `ip/${cincinnatiDay(nowMs)}/${hash(`ip:${ip}`, secret)}`;
  for (let n = 1; n <= FOLLOWUP.perIpPerDay; n++) {
    if ((await s.set(`${base}/${n}`, "1", { onlyIfNew: true })).modified) return true;
  }
  return false;
}

/** Queue one follow-up, or say why not. `c` is cart-capture's capture; `resume` the form's quote link. */
export async function queueFollowup(s, c, { resume = "", site, ip = "", nowMs = Date.now(), env = process.env } = {}) {
  if (!followupConfigured(env)) return "off";
  if (!c?.email) return "no_email";
  const key = emailKey(c.email, env.FOLLOWUP_SECRET);
  const why = await quiet(s, key, nowMs);
  if (why) return why;
  if (!(await s.get(`pending/${key}`)) && !(await ipTurn(s, ip || "unknown", nowMs, env.FOLLOWUP_SECRET))) return "limited";
  const name = greetingName(c.name);
  const { url, packageName } = finishLink(resume, { email: c.email, name, site, nowMs });
  await s.setJSON(`pending/${key}`, {
    name, email: c.email, packageName, link: url, site, due: nowMs + FOLLOWUP.delayMinutes * MIN_MS,
  });
  return "queued";
}

/** They are back in the form: hold it. Left again with nothing changed: the wait starts over. */
export async function holdFollowup(s, email, { again = false, nowMs = Date.now(), env = process.env } = {}) {
  if (!followupConfigured(env) || !email) return "off";
  const at = `pending/${emailKey(email, env.FOLLOWUP_SECRET)}`;
  const job = await s.get(at, { type: "json" });
  if (!job) return "none";
  if (!again) {
    await s.setJSON(at, { ...job, held: true });
    return "held";
  }
  await s.setJSON(at, { ...job, held: false, due: nowMs + FOLLOWUP.delayMinutes * MIN_MS });
  return "queued";
}

/** They booked: nothing queued, and nothing new for quietDays. Never throws into a booking. */
export async function markBooked(event, email, env = process.env) {
  try {
    if (!followupConfigured(env) || !email) return;
    const s = lambdaStore(FOLLOWUP_STORE, event);
    const key = emailKey(email, env.FOLLOWUP_SECRET);
    await inTime(Promise.all([s.set(`booked/${key}`, String(Date.now())), s.delete(`pending/${key}`)]));
  } catch (err) {
    console.error("[followup] mark booked failed", String(err?.message || err).slice(0, 120));
  }
}

/** Whether this unsubscribe link came from an email this site sent. */
export async function knownKey(s, key) {
  return /^[a-f0-9]{40}$/.test(String(key)) && Boolean((await s.get(`sent/${key}`)) || (await s.get(`optout/${key}`)));
}

/** Unsubscribe by the link's key. */
export async function optOut(s, key) {
  if (!(await knownKey(s, key))) return false;
  await s.set(`optout/${key}`, String(Date.now()));
  await s.delete(`pending/${key}`);
  return true;
}

/**
 * Elijah's words (owner, December 21: "thank you for supporting local and
 * considering our help for your vehicle", an about-the-owner feel). Plain,
 * short, no em-dashes, one link. Nothing in it was typed by a visitor except
 * a first name that passed greetingName().
 */
export function followupEmail({ name, packageName, link, site, key }, env = process.env) {
  const hi = name ? `Hi ${name},` : "Hi there,";
  const what = packageName ? `${/^[aeiou]/i.test(packageName) ? "an" : "a"} ${packageName}` : "a detail";
  const picks = packageName ? `Your picks are saved here for ${FOLLOWUP.linkDays} days` : "You can start again here";
  const button = packageName ? "Finish my booking" : "Book my detail";
  const unsub = `${site}/api/email-optout?k=${key}`;
  const phone = businessPhone(env.BUSINESS_PHONE);
  const subject = name ? `${name}, still want your car detailed?` : "Still want your car detailed?";
  const text = [
    hi,
    "",
    `It's Elijah, the owner of 513 Auto Clean. I saw you started booking ${what} but didn't get to finish. No pressure at all. I just wanted to make sure nothing on our end got in the way.`,
    "",
    `${picks}: ${link}`,
    "",
    "If you have a question about your car or the price, just reply to this email. It comes straight to me.",
    "",
    "Thanks for considering a local, student-run business for your car. It means a lot.",
    "",
    "Elijah Thacker",
    `Owner, 513 Auto Clean · ${phone.display}`,
    "",
    "--",
    `You're getting this one email because you started a booking at 513autoclean.com. Don't want emails like this? ${unsub}`,
    env.MAIL_POSTAL_ADDRESS,
  ].join("\n");
  const html =
    `<div style="font:15px/1.55 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b1b1b;max-width:520px">` +
    `<p>${esc(hi)}</p>` +
    `<p>It's Elijah, the owner of 513 Auto Clean. I saw you started booking ${esc(what)} but didn't get to finish. No pressure at all. I just wanted to make sure nothing on our end got in the way.</p>` +
    `<p>${picks}:</p>` +
    `<p><a href="${esc(link)}" style="display:inline-block;background:#E01A1A;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">${button}</a></p>` +
    `<p>If you have a question about your car or the price, just reply to this email. It comes straight to me.</p>` +
    `<p>Thanks for considering a local, student-run business for your car. It means a lot.</p>` +
    `<p>Elijah Thacker<br>Owner, 513 Auto Clean · <a href="tel:${phone.e164}" style="color:#1b1b1b">${phone.display}</a></p>` +
    `<p style="color:#777;font-size:12px;margin-top:28px">You're getting this one email because you started a booking at 513autoclean.com. ` +
    `<a href="${esc(unsub)}" style="color:#777">Don't email me about this again</a>.<br>${esc(env.MAIL_POSTAL_ADDRESS)}</p>` +
    `</div>`;
  return { subject, text, html, unsub };
}

/** Takes the right to email this address, in one conditional write: of two runs at once, only one gets it. */
async function claimSend(s, key, nowMs) {
  const had = await s.getWithMetadata(`sent/${key}`);
  if (recent(had?.data, nowMs)) return false;
  const { modified } = await s.set(`sent/${key}`, String(nowMs), had ? { onlyIfMatch: had.etag } : { onlyIfNew: true });
  return modified;
}

/** Yesterday's limits: only today's are ever read. */
async function clearOldLimits(s, today) {
  for (const prefix of ["ip/", "day/"]) {
    const { blobs } = await s.list({ prefix });
    for (const b of blobs) if (!b.key.startsWith(`${prefix}${today}/`)) await s.delete(b.key);
  }
}

/**
 * Send every queued email that is due. Returns counts for the log line.
 * `send(to, mail, id)` answers true when the email went; the id is the same
 * on a retry, so Resend never sends one twice.
 */
export async function sendDue(s, { nowMs = Date.now(), env = process.env, send }) {
  const out = { sent: 0, waiting: 0, failed: 0, expired: 0, capped: 0 };
  if (!followupConfigured(env)) return out;
  const today = cincinnatiDay(nowMs);
  await clearOldLimits(s, today);
  let sentToday = (await s.list({ prefix: `day/${today}/` })).blobs.length;
  const { blobs } = await s.list({ prefix: "pending/" });
  for (const b of blobs) {
    const key = b.key.slice("pending/".length);
    const job = await s.get(b.key, { type: "json" });
    if (!job) continue;
    if (nowMs > job.due + FOLLOWUP.expireMinutes * MIN_MS) { out.expired++; await s.delete(b.key); continue; }
    if (job.held || job.due > nowMs) { out.waiting++; continue; }
    if (await quiet(s, key, nowMs)) { await s.delete(b.key); continue; }
    if (sentToday >= FOLLOWUP.perDay) { out.capped++; continue; }
    if (!(await claimSend(s, key, nowMs))) continue;
    const ok = await send(job.email, followupEmail({ ...job, key }, env), `cart-followup/${key}/${job.due}`).catch(() => false);
    if (ok) {
      out.sent++;
      sentToday++;
      await s.set(`day/${today}/${key}`, "1");
      await s.delete(b.key);
    } else {
      // Still queued: the next run tries again, until it expires.
      out.failed++;
      await s.delete(`sent/${key}`);
    }
  }
  return out;
}
