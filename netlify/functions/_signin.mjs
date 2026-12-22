/**
 * Customer sign-in: emailed one-time links and sessions
 * (docs/CUSTOMER-SIGNIN.md). Off unless config/signin.json `enabled` is true
 * and SIGNIN_SECRET, the booking email service and the calendar are set.
 *
 * The store (_store.mjs):
 *   link/<expiry>-<hash>       a link not used yet: { email }, then { used }
 *   session/<expiry>-<hash>    someone signed in: { email }
 *   limit/<day>/...            today's rate limits
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { SIGNIN, cincinnatiDay } from "./_pricing.mjs";
import { gcalConfigured } from "./_gcal.mjs";

export const SIGNIN_STORE = "customer-signin";
export const COOKIE = "__Host-ac-signin";
const SECRET_MIN = 32;

export function signinOn(env = process.env) {
  if (!SIGNIN.enabled) return false;
  const ready = String(env.SIGNIN_SECRET || "").length >= SECRET_MIN && Boolean(env.RESEND_API_KEY) && gcalConfigured();
  if (!ready) console.error("[signin] on, but SIGNIN_SECRET, RESEND_API_KEY or the calendar sign-in is missing or too short");
  return ready;
}

const mac = (what, env) => createHmac("sha256", env.SIGNIN_SECRET).update(what).digest("base64url");

/** `what` is "link" or "session": a token made for one is refused as the other. */
export function makeToken(what, ttlMs, { nowMs = Date.now(), env = process.env } = {}) {
  const id = randomBytes(32).toString("base64url");
  const exp = nowMs + ttlMs;
  return `${id}.${exp}.${mac(`${what}|${id}|${exp}`, env)}`;
}

/** Where a token's record is kept, or "" for one that is changed, expired or not ours. */
export function tokenKey(what, token, { nowMs = Date.now(), env = process.env } = {}) {
  const m = /^([A-Za-z0-9_-]{43})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(String(token ?? ""));
  if (!m) return "";
  const good = timingSafeEqual(Buffer.from(m[3]), Buffer.from(mac(`${what}|${m[1]}|${m[2]}`, env)));
  if (!good || Number(m[2]) <= nowMs) return "";
  return `${what}/${m[2]}-${mac(`key|${m[1]}`, env)}`;
}

/** One of today's `max` turns, each its own key written only if new, so a burst can't pass the limit. */
async function turn(s, name, max, nowMs, env) {
  const base = `limit/${cincinnatiDay(nowMs)}/${mac(name, env)}`;
  for (let n = 1; n <= max; n++) {
    if ((await s.set(`${base}/${n}`, "1", { onlyIfNew: true })).modified) return true;
  }
  return false;
}
export const ipTurn = (s, ip, { nowMs = Date.now(), env = process.env } = {}) => turn(s, `ip:${ip}`, SIGNIN.perIpPerDay, nowMs, env);
export const emailTurn = (s, email, { nowMs = Date.now(), env = process.env } = {}) => turn(s, `email:${email}`, SIGNIN.perEmailPerDay, nowMs, env);

/** The whole site's requests today. Counted, not claimed: a burst may pass it by a few. */
export async function siteTurn(s, { nowMs = Date.now() } = {}) {
  const base = `limit/${cincinnatiDay(nowMs)}/site/`;
  if ((await s.list({ prefix: base })).blobs.length >= SIGNIN.perDay) return false;
  await s.set(base + randomBytes(9).toString("base64url"), "1");
  return true;
}

/** Expired links and sessions, and earlier days' limits. */
export async function sweep(s, nowMs = Date.now()) {
  const today = `limit/${cincinnatiDay(nowMs)}/`;
  for (const { key } of (await s.list()).blobs) {
    const exp = /^(?:link|session)\/(\d+)-/.exec(key);
    if (exp ? Number(exp[1]) <= nowMs : !key.startsWith(today)) await s.delete(key);
  }
}

export async function newLink(s, email, opts = {}) {
  const token = makeToken("link", SIGNIN.linkMinutes * 60_000, opts);
  await s.setJSON(tokenKey("link", token, opts), { email });
  return token;
}

/** Uses a link up and starts a session: the session's token, or "" (changed, expired, used). */
export async function openLink(s, token, opts = {}) {
  const key = tokenKey("link", token, opts);
  const got = key ? await s.getWithMetadata(key, { type: "json" }) : null;
  if (!got?.data?.email) return "";
  // One conditional write: of two at once, only one gets in, and the address goes with it.
  const { modified } = await s.setJSON(key, { used: true }, { onlyIfMatch: got.etag });
  if (!modified) return "";
  const session = makeToken("session", SIGNIN.sessionDays * 86_400_000, opts);
  await s.setJSON(tokenKey("session", session, opts), { email: got.data.email });
  return session;
}

const cookieOf = (event) => {
  const all = String(event.headers?.cookie || "").split(/;\s*/);
  return all.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? "";
};
export const setCookie = (token) =>
  `${COOKIE}=${token}; Path=/; Max-Age=${token ? SIGNIN.sessionDays * 86_400 : 0}; HttpOnly; Secure; SameSite=Strict`;

/** Who is signed in on this request, or "". */
export async function signedIn(s, event, opts = {}) {
  const key = tokenKey("session", cookieOf(event), opts);
  return (key && (await s.get(key, { type: "json" }))?.email) || "";
}

export async function signOut(s, event) {
  const key = tokenKey("session", cookieOf(event));
  if (key) await s.delete(key);
}
