/**
 * /api/my-bookings: a customer signs in with a link sent to their email and
 * sees their own bookings (docs/CUSTOMER-SIGNIN.md; _signin.mjs).
 *
 *   POST { action: "link", email }   emails a link, if that address has booked
 *   POST { action: "open", token }   uses the link up, sets the session cookie
 *   POST { action: "out" }           ends the session
 *   GET                              the signed-in customer's bookings, and any new time they asked for (booking-change.mjs)
 *
 * Which bookings come back is decided by the session alone: no request can
 * name an email or a booking. "link" answers the same for every address, and
 * looks it up only after answering.
 */
import { ownerAddress } from "./_giftmail.mjs";
import { SIGNIN, bookingsFor, cleanEmail } from "./_pricing.mjs";
import { requestHost, siteUrl } from "./_giftcards.mjs";
import { CHANGES_STORE, bookedEvents, readChange, shownChange } from "./_changes.mjs";
import { limited } from "./_ratelimit.mjs";
import { SHELL, send } from "./send-confirmation.mjs";
import { SIGNIN_STORE, emailTurn, ipTurn, newLink, openLink, setCookie, signOut, signedIn, signinOn, siteTurn, sweep } from "./_signin.mjs";
import { asRequest, openStore } from "./_store.mjs";

const DAY = 86_400_000;
const READ_MS = 8_000;
const AHEAD_DAYS = 365;

const json = (statusCode, body, headers = {}) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  body: JSON.stringify(body),
});
const log = (line) => console.log(`[signin] ${line}`);

/** This address's bookings on every detailer's calendar. One calendar unread throws: never a partial list. */
async function readBookings(email) {
  const nowMs = Date.now();
  const all = await bookedEvents(nowMs - SIGNIN.pastMonths * 30.5 * DAY, nowMs + AHEAD_DAYS * DAY, AbortSignal.timeout(READ_MS));
  const ids = new Map(all.map((x) => [x.ev, x.id]));
  return bookingsFor([...ids.keys()], email, { nowMs, idOf: (e) => ids.get(e) });
}

export function linkEmail(url) {
  return {
    subject: "Your sign-in link, 513 Auto Clean",
    html: SHELL(
      "See your bookings",
      `<p style="margin:0 0 14px">You asked to see your bookings with us. Press the button to sign in.</p>
<p style="margin:0 0 14px"><a href="${url}" style="display:inline-block;background:#E01A1A;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Sign in</a></p>
<p style="margin:0">The link works once, for ${SIGNIN.linkMinutes} minutes. If you didn't ask for it, you can ignore this email.</p>`,
      `It works once, for ${SIGNIN.linkMinutes} minutes.`,
    ),
  };
}

/** After the reply has gone: nothing here can show in it, or in how long it took. */
async function sendLink(store, email, site) {
  try {
    await sweep(store);
    if (!(await emailTurn(store, email))) return log("link=limited");
    let mine;
    try {
      mine = await readBookings(email);
    } catch (err) {
      return console.error("[signin] link=unread", String(err?.message || err).slice(0, 120));
    }
    if (!mine.upcoming.length && !mine.past.length) return log("link=unknown");
    const url = `${site}/my-bookings#t=${await newLink(store, email)}`;
    const from = process.env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>";
    const owner = ownerAddress();
    log(`link=${(await send(process.env.RESEND_API_KEY, from, email, linkEmail(url), owner)) ? "sent" : "failed"}`);
  } catch (err) {
    console.error("[signin] link=failed", String(err?.message || err).slice(0, 120));
  }
}

/** Only our own page may POST: a browser always says where a POST comes from. */
function fromOurPage(event) {
  try {
    return new URL(event.headers.origin).host === event.headers.host;
  } catch {
    return false;
  }
}

export async function myBookings(event) {
  if (!signinOn()) return json(404, { error: "off" });
  if (limited(event, "my-bookings", 30)) return json(429, { error: "slow_down" });
  const store = openStore(SIGNIN_STORE, { live: event.live });
  const site = siteUrl(process.env, requestHost(event));

  if (event.httpMethod === "GET") {
    const email = await signedIn(store, event);
    if (!email) return json(401, { error: "signed_out" });
    try {
      const mine = await readBookings(email);
      const changes = openStore(CHANGES_STORE, { live: event.live });
      await Promise.all(mine.upcoming.map(async (b) => { b.change = shownChange(await readChange(changes, b.id), b.startMs); }));
      log("list=ok");
      return json(200, { email, ...mine });
    } catch (err) {
      console.error("[signin] list=unread", String(err?.message || err).slice(0, 120));
      return json(503, { error: "unread", email });
    }
  }
  if (event.httpMethod !== "POST") return json(405, { error: "GET or POST only" });
  if (!fromOurPage(event)) return json(403, { error: "origin" });

  let body;
  try {
    body = JSON.parse(event.body || "{}") ?? {};
  } catch {
    return json(400, { error: "bad_json" });
  }

  if (body.action === "link") {
    const email = cleanEmail(body.email);
    if (!email) return json(400, { error: "bad_email" });
    if (!(await ipTurn(store, event.headers["x-nf-client-connection-ip"] || "unknown"))) return json(429, { error: "too_many" });
    if (!(await siteTurn(store))) return json(503, { error: "busy" });
    const work = sendLink(store, email, site);
    // Netlify keeps the function running for it. Anywhere without waitUntil, sending comes first.
    if (event.waitUntil) event.waitUntil(work);
    else await work;
    return json(200, { ok: true });
  }
  if (body.action === "open") {
    const session = await openLink(store, body.token);
    log(`open=${session ? "ok" : "refused"}`);
    return session ? json(200, { ok: true }, { "Set-Cookie": setCookie(session) }) : json(400, { error: "link" });
  }
  if (body.action === "out") {
    await signOut(store, event);
    return json(200, { ok: true }, { "Set-Cookie": setCookie("") });
  }
  return json(400, { error: "bad_request" });
}

export default asRequest(myBookings);
