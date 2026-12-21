/**
 * The unsubscribe link in the unfinished-booking email (_followup.mjs).
 * GET from the email's link shows a short page; POST is the one-click
 * List-Unsubscribe that mail apps send. Either way that address gets no more
 * of these emails.
 */
import { optOut } from "./_followup.mjs";

const page = (msg) => ({
  statusCode: 200,
  headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>513 Auto Clean</title>` +
    `<div style="font:16px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px">` +
    `<p>${msg}</p><p><a href="/">513autoclean.com</a></p></div>`,
});

export async function handler(event) {
  const key = String(event?.queryStringParameters?.k || "");
  const ok = await optOut(key).catch(() => false);
  if (event?.httpMethod === "POST") return { statusCode: ok ? 200 : 400, body: "" };
  return page(ok ? "Done. You won't get any more emails about unfinished bookings." : "That link didn't work. Reply to the email and we'll take you off by hand.");
}
