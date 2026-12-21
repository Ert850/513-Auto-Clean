/**
 * Sends the queued "you didn't finish your booking" emails once they are due
 * (_followup.mjs). Scheduled every 2 minutes in netlify.toml, so an email
 * goes 5 to 7 minutes after someone leaves. Does nothing while the
 * follow-up settings are unset.
 */
import { sendDue } from "./_followup.mjs";
import { redact } from "./send-confirmation.mjs";

async function viaResend(to, mail) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>",
      to: [to],
      reply_to: process.env.OWNER_EMAIL || "elijahthackerllc@gmail.com",
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      headers: { "List-Unsubscribe": `<${mail.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    }),
  });
  if (!res.ok) console.error("resend", res.status, redact(await res.text()).slice(0, 300));
  return res.ok;
}

export async function handler() {
  try {
    const out = await sendDue({ send: viaResend });
    if (out.sent || out.failed) console.log("[followup]", JSON.stringify(out));
  } catch (err) {
    console.error("[followup] run failed", String(err?.message || err).slice(0, 160));
  }
  return { statusCode: 200, body: "" };
}
