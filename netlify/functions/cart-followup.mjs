/**
 * Sends the queued "you didn't finish your booking" emails once they are due
 * (_followup.mjs). Scheduled every 2 minutes in netlify.toml, on the
 * published site only. On a Deploy Preview it runs only by hand (Run now in
 * Netlify), on the preview's own queue. Does nothing while the follow-up
 * settings are unset.
 *
 * A default export, not `handler`: see _store.mjs.
 */
import { FOLLOWUP_STORE, sendDue } from "./_followup.mjs";
import { openStore } from "./_store.mjs";
import { redact } from "./send-confirmation.mjs";

async function viaResend(to, mail, id) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": id },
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

export default async (_req, context) => {
  try {
    const out = await sendDue(openStore(FOLLOWUP_STORE, { live: context?.deploy?.context === "production" }), { send: viaResend });
    if (out.sent || out.failed || out.expired || out.capped) console.log("[followup]", JSON.stringify(out));
  } catch (err) {
    console.error("[followup] run failed", String(err?.message || err).slice(0, 160));
  }
  return new Response(null, { status: 204 });
};
