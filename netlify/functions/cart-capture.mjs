/**
 * A checkout left part way (owner, November 10, round 15: "capture now, send
 * via GHL later").
 *
 * The booking form calls this once, when someone who has typed their name and
 * a phone number or email at the top of the checkout leaves without booking
 * (they close the form, or the page). It emails the owner what they had
 * picked. With the GoHighLevel feed on (_ghl.mjs), the person also gets the
 * "unfinished booking" tag there, which makes the owner a task. Nothing about
 * texts or offers is passed on: they never reached Confirm.
 *
 * Disclosed in the privacy policy (capability `checkoutFollowUp`), and the
 * form only calls this while that capability is live.
 *
 * This email's only recipient is the owner's own address. The customer's own
 * email (_followup.mjs) goes to the address typed here, so it carries nothing
 * else that was typed, and has its own limits.
 *
 * A default export, not `handler`: see _store.mjs.
 */
import { limited } from "./_ratelimit.mjs";
import { redact } from "./send-confirmation.mjs";
import { FOLLOWUP_STORE, holdFollowup, queueFollowup } from "./_followup.mjs";
import { asRequest, openStore, siteEnv } from "./_store.mjs";
import { siteUrl, requestHost } from "./_giftcards.mjs";
import { FEED_STORE, GHL_TIMEOUT_MS, feedNew, ghlOn, leadNote } from "./_ghl.mjs";

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  };
}

function text(v, max) {
  return String(v ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .trim()
    .slice(0, max);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

/** Ten US digits, or "" when it is not a phone number. */
export function usPhone(raw) {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d.length === 10 && !/^[01]/.test(d) ? d : "";
}

export function validEmail(raw) {
  const e = text(raw, 120);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : "";
}

/** What the owner needs to follow up, or null when there is no way to reach them. */
export function captureFrom(payload) {
  const name = text(payload?.contact?.name, 80);
  const phone = usPhone(payload?.contact?.phone);
  const email = validEmail(payload?.contact?.email);
  if (!name || (!phone && !email)) return null;
  return {
    name,
    phone,
    email,
    picked: text(payload?.summary, 1200),
    left: text(payload?.reason, 40),
    source: text(payload?.source, 120),
    heard: text(payload?.heard, 70).replace(/\s+/g, " "),
  };
}

function ownerEmail(c) {
  const phoneLine = c.phone
    ? `<a href="tel:+1${c.phone}">(${c.phone.slice(0, 3)}) ${c.phone.slice(3, 6)}-${c.phone.slice(6)}</a>`
    : "none given";
  return {
    subject: `Unfinished booking: ${c.name}`,
    html:
      `<p><strong>${esc(c.name)}</strong> started a booking and left without finishing.</p>` +
      `<p>Phone: ${phoneLine}<br>Email: ${c.email ? esc(c.email) : "none given"}</p>` +
      (c.picked ? `<p><strong>What they had picked</strong></p><pre style="font:inherit;white-space:pre-wrap">${esc(c.picked)}</pre>` : "") +
      (c.heard ? `<p>Heard about us: ${esc(c.heard)}</p>` : "") +
      (c.source ? `<p>Arrived through: ${esc(c.source)}</p>` : "") +
      `<p style="color:#666">One follow-up only. They have not agreed to marketing messages.</p>`,
  };
}

export async function capture(event) {
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "bad_json" });
  }

  // Coming back and leaving again send no email, so they have their own, higher
  // limit: sharing one lost a hold, or the capture itself, after a few quick
  // opens and closes.
  const again = payload?.reopened === true || payload?.again === true;
  if (again ? limited(event, "cart-capture-again", 30) : limited(event, "cart-capture", 4)) return json(429, { error: "slow_down" });

  const failed = (err) => { console.error("[followup] queue failed", String(err?.message || err).slice(0, 120)); return "failed"; };
  const queue = () => openStore(FOLLOWUP_STORE, { live: event.live });

  // Back in the form, or left again with the same picks: only the customer's
  // email is held or started over. Elijah already has this one.
  if (again) {
    const followup = await (async () => holdFollowup(queue(), validEmail(payload?.contact?.email), { again: payload.again === true }))().catch(failed);
    return json(200, { captured: false, reason: "seen", followup });
  }

  const capture = captureFrom(payload);
  if (!capture) return json(200, { captured: false, reason: "no_contact" });

  // The customer's own "you didn't finish" email (_followup.mjs). Off until
  // its settings are in Netlify; never in the way of Elijah's email. The form
  // says noEmail for someone who has just booked, or left to ask a question.
  const followup = payload?.noEmail === true ? "not_wanted" : await (async () => queueFollowup(queue(), capture, {
    resume: payload?.resume, site: siteUrl(process.env, requestHost(event)), ip: event.headers?.["x-nf-client-connection-ip"],
  }))().catch(failed);

  // After the reply, so leaving the page is never slower for it.
  if (ghlOn() && payload?.noEmail !== true) {
    const lead = (async () => feedNew(openStore(FEED_STORE, { live: event.live }), siteEnv(event), leadNote({
      what: "unfinished", name: capture.name, phone: capture.phone, email: capture.email, asked: capture.picked, source: "Website booking, not finished",
    }), { signal: AbortSignal.timeout(GHL_TIMEOUT_MS) }))().catch((e) => console.error("[ghl] unfinished", String(e?.name || "failed")));
    await (event.after ? event.after(lead) : lead);
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return json(200, { captured: false, reason: "unconfigured" });
  const from = process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>";
  const owner = process.env.OWNER_EMAIL || "elijahthackerllc@gmail.com";

  const { subject, html } = ownerEmail(capture);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [owner], subject, html, ...(capture.email ? { reply_to: capture.email } : {}) }),
  });
  if (!res.ok) {
    console.error("resend", res.status, redact(await res.text()).slice(0, 300));
    return json(200, { captured: false, reason: "send_failed" });
  }
  return json(200, { captured: true, followup });
}

export default asRequest(capture);
