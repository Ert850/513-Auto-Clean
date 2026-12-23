/**
 * /api/booking-change: a customer picks another time for their booking, and
 * the owner says yes or no in the team app (_changes.mjs). Nothing here
 * writes to a calendar.
 *
 *   POST { action: "times", ... }              free starts for this booking
 *   POST { action: "ask", toMs, note, ... }    keeps the request
 *   POST { action: "keep", ... }               takes it back
 *
 * Whose booking, one of two ways:
 *   id                              one of the signed-in customer's own (My bookings)
 *   key, phone, slot, detailer      the one just made in this browser (the
 *                                   booking form's last screen), as booking-followup.mjs
 */
import { usPhone } from "./cart-capture.mjs";
import { requestHost, siteUrl } from "./_giftcards.mjs";
import { gcalConfigured } from "./_gcal.mjs";
import { limited } from "./_ratelimit.mjs";
import { SIGNIN_STORE, signedIn, signinOn } from "./_signin.mjs";
import { CHANGES_STORE, NoChange, askChange, bookingOfEmail, bookingOfKey, dropChange, readChange, shownChange, timesFor } from "./_changes.mjs";
import { asRequest, openStore } from "./_store.mjs";

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});
const STATUS = { too_many: 429, time_taken: 409, busy: 409, bad_time: 400, unread: 503 };

function fromOurPage(event) {
  try { return new URL(event.headers.origin).host === event.headers.host; } catch { return false; }
}

async function whose(event, p) {
  if (p.id !== undefined) {
    if (!signinOn()) return null;
    const email = await signedIn(openStore(SIGNIN_STORE, { live: event.live }), event);
    return email ? bookingOfEmail(email, p.id) : null;
  }
  const key = String(p.key ?? ""), phone = usPhone(p.phone), slot = Number(p.slot);
  if (!/^[\w-]{6,120}$/.test(key) || !phone || !Number.isFinite(slot)) return null;
  return bookingOfKey({ key, phone, slot, detailer: String(p.detailer ?? "").slice(0, 40) });
}

export async function bookingChange(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (!fromOurPage(event)) return json(403, { error: "origin" });
  if (limited(event, "booking-change", 12)) return json(429, { error: "slow_down" });
  if (!gcalConfigured()) return json(503, { error: "unread" });
  let p;
  try { p = JSON.parse(event.body || "{}") ?? {}; } catch { return json(400, { error: "bad_json" }); }
  if (!["times", "ask", "keep"].includes(p.action)) return json(400, { error: "bad_request" });

  try {
    const booking = await whose(event, p);
    // One answer for every miss, so it says nothing about which part was wrong.
    if (!booking) return json(404, { error: "call_us" });
    const store = openStore(CHANGES_STORE, { live: event.live });
    if (p.action === "keep") {
      await dropChange(store, booking.id);
      return json(200, { change: null });
    }
    if (p.action === "times") {
      const startMs = Date.parse(booking.ev.start?.dateTime ?? "");
      const [times, rec] = await Promise.all([timesFor(booking), readChange(store, booking.id)]);
      return json(200, { startMs, times, change: shownChange(rec, startMs) });
    }
    const note = String(p.note ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, 300);
    const change = await askChange(store, booking, { toMs: Number(p.toMs), note }, { site: siteUrl(process.env, requestHost(event)) });
    console.log("[change] ask=ok");
    return json(200, { change });
  } catch (e) {
    if (e instanceof NoChange) return json(STATUS[e.code] || 404, { error: e.code });
    if (e?.code === "busy") return json(409, { error: "busy" });
    console.error("[change] failed", String(e?.message || e).slice(0, 120));
    return json(503, { error: "unread" });
  }
}

export default asRequest(bookingChange);
