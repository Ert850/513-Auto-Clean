/**
 * The unsubscribe link in the unfinished-booking email (_followup.mjs).
 * Opening it only shows a button: mail scanners open every link in an email,
 * and a GET that unsubscribed did it for people who never asked (review,
 * December 21). The button and a mail app's own one-click unsubscribe
 * (List-Unsubscribe-Post) both POST, and that is what stops the emails.
 */
import { FOLLOWUP_STORE, knownKey, optOut } from "./_followup.mjs";
import { asRequest, openStore } from "./_store.mjs";

const page = (statusCode, inner) => ({
  statusCode,
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" },
  body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>513 Auto Clean</title>` +
    `<div style="font:16px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px">` +
    `${inner}<p><a href="/">513autoclean.com</a></p></div></html>`,
});

export async function optout(event) {
  const key = String(event?.queryStringParameters?.k || "");
  const post = event?.httpMethod === "POST";
  let ok = false;
  try {
    const store = openStore(FOLLOWUP_STORE, { live: event.live });
    ok = post ? await optOut(store, key) : await knownKey(store, key);
  } catch (err) {
    console.error("[followup] opt-out failed", String(err?.message || err).slice(0, 120));
  }
  if (!ok) return page(400, "<p>That link didn't work. Reply to the email and we'll take you off by hand.</p>");
  if (post) return page(200, "<p>Done. You won't get any more emails about unfinished bookings.</p>");
  return page(200, `<p>Stop emails about unfinished bookings?</p>` +
    `<form method="post" action="/api/email-optout?k=${key}"><button style="font:inherit;font-weight:600;padding:11px 18px;border:0;border-radius:8px;background:#E01A1A;color:#fff;cursor:pointer">Yes, stop them</button></form>`);
}

export default asRequest(optout);
