import crypto from "node:crypto";
import { parseDetailers } from "./_pricing.mjs";
import { asRequest } from "./_store.mjs";

/**
 * The team portal's building blocks (/admin, docs/ADMIN-PORTAL.md):
 * Google sign-in checked on the server, a 6-digit authenticator code (TOTP,
 * RFC 6238: Google Authenticator, Microsoft Authenticator, Duo Mobile and any
 * other standard app read the same QR code) as the second step, signed cookies, and the approved list.
 *
 * Nothing here is customer data. The approved list lives in a Netlify Blobs
 * store; each person's authenticator secret is encrypted with a key derived
 * from ADMIN_SESSION_SECRET, so the store alone can't produce codes.
 */

export const ROLES = ["owner", "detailer"];
export const SESSION_DAYS = 30;
export const PRE_AUTH_MINUTES = 10;
export const SESSION_COOKIE = "ac_admin";
export const PRE_AUTH_COOKIE = "ac_admin_pre";
const ISSUER = "513 Auto Clean";

// ---- small helpers -------------------------------------------------------

export const normEmail = (e) => (typeof e === "string" ? e.trim().toLowerCase() : "");
export const isEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(e || "");
export const cleanName = (n) => (typeof n === "string" ? n.replace(/[<>"]/g, "").trim().slice(0, 60) : "");

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const fromB64url = (s) => Buffer.from(s, "base64url");

function key(secret, purpose) {
  return crypto.createHash("sha256").update(`${purpose}:${secret}`).digest();
}

// ---- signed tokens (cookies) ---------------------------------------------

/** `payload.sig`, HMAC-SHA256 over the JSON payload. `exp` is ms since epoch. */
export function signToken(payload, secret) {
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(crypto.createHmac("sha256", key(secret, "cookie")).update(body).digest());
  return `${body}.${sig}`;
}

export function readToken(token, secret, now = Date.now()) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const want = crypto.createHmac("sha256", key(secret, "cookie")).update(body).digest();
  const got = fromB64url(sig || "");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(fromB64url(body).toString("utf8"));
    return p && typeof p.exp === "number" && p.exp > now ? p : null;
  } catch {
    return null;
  }
}

export function cookieHeader(name, value, maxAgeSec) {
  return `${name}=${value}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Strict`;
}

export function readCookie(event, name) {
  const raw = event?.headers?.cookie || event?.headers?.Cookie || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

// ---- encryption of authenticator secrets ----------------------------------

export function seal(text, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(secret, "totp"), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `${b64url(iv)}.${b64url(c.getAuthTag())}.${b64url(enc)}`;
}

export function unseal(sealed, secret) {
  try {
    const [iv, tag, enc] = sealed.split(".").map(fromB64url);
    const d = crypto.createDecipheriv("aes-256-gcm", key(secret, "totp"), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ---- TOTP (what Google Authenticator and every other app uses) ------------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function newTotpSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function b32decode(s) {
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    bits += v.toString(2).padStart(5, "0");
  }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}

export function totpAt(secret, unixSec) {
  const k = b32decode(secret);
  if (!k) return null;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(unixSec / 30)));
  const h = crypto.createHmac("sha1", k).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/** Which 30-second step a code is for: now or one either side (phone clocks drift). 0 when it's none of them. */
export function totpStep(secret, code, now = Date.now()) {
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return 0;
  const t = Math.floor(now / 30_000);
  return [t - 1, t, t + 1].find((n) => totpAt(secret, n * 30) === c) || 0;
}
export const checkTotp = (secret, code, now) => totpStep(secret, code, now) > 0;

export function otpauthUri(secret, email) {
  const label = encodeURIComponent(`${ISSUER}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=30`;
}

// ---- Google sign-in ---------------------------------------------------------

/**
 * Checks a Google ID token with Google's tokeninfo endpoint. Accepts it only
 * for this site's client id, from Google, unexpired, with a verified email.
 * Only the basic sign-in scopes are used, so the OAuth app needs no review.
 */
export async function verifyGoogle(credential, clientId, fetchImpl = fetch) {
  if (typeof credential !== "string" || credential.length > 4096 || !clientId) return null;
  const res = await fetchImpl(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const t = await res.json();
  const okIss = t.iss === "accounts.google.com" || t.iss === "https://accounts.google.com";
  const okExp = Number(t.exp) * 1000 > Date.now();
  const okMail = t.email_verified === true || t.email_verified === "true";
  if (t.aud !== clientId || !okIss || !okExp || !okMail) return null;
  return { email: normEmail(t.email), name: cleanName(t.name || "") };
}

// ---- the approved list ------------------------------------------------------

/**
 * `{ [email]: { name, role, status, invitedAt, invitedBy, totp, pending } }`.
 * The owner in ADMIN_OWNER_EMAIL is always on it, so the portal can never
 * lock its owner out, and that entry can't be removed or demoted.
 */
export function withOwner(people, ownerEmail) {
  const list = { ...(people || {}) };
  const owner = normEmail(ownerEmail);
  if (owner) list[owner] = { name: "Owner", status: "invited", ...list[owner], role: "owner" };
  return list;
}

export function publicPerson(email, p, ownerEmail = "") {
  return { email, name: p.name || "", role: p.role, detailerId: p.detailerId || "", status: p.totp ? "active" : "invited", invitedAt: p.invitedAt || "", fixed: email === normEmail(ownerEmail) };
}

export function inviteEmail({ name, inviter, role, link }) {
  const first = name.split(" ")[0] || "there";
  const what = role === "owner" ? "the owner tools" : "your jobs and the detailer guides";
  return {
    subject: "You're invited to the 513 Auto Clean team portal",
    html: `<p>Hi ${first},</p>
<p>${inviter} added you to the 513 Auto Clean team portal, where you'll find ${what}. Setting it up takes about two minutes:</p>
<ol>
<li>On your phone, get an authenticator app if you don't have one: <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Duo Mobile</b> all work (free on the App Store and Google Play).</li>
<li>Open <a href="${link}">${link}</a> and tap <b>Sign in with Google</b>. Use this Gmail address.</li>
<li>Scan the QR code the page shows with the app, then type the 6-digit code it gives you.</li>
</ol>
<p>After that, signing in is your Google account plus the 6-digit code, and it remembers you for ${SESSION_DAYS} days.</p>
<p>Questions? Just reply to this email.</p>`,
  };
}

// ---- who is signed in -------------------------------------------------------

/**
 * A new one each time someone sets up their authenticator, and carried in
 * their cookie. Without it, a cookie from before "Reset code" worked again as
 * soon as the person set their code up (a lost phone stayed signed in).
 */
export const newSessionVersion = () => crypto.randomBytes(9).toString("base64url");

/** `{ email, person }` for a session cookie that still counts, else null. */
export function sessionPerson(event, people, secret) {
  const s = readToken(readCookie(event, SESSION_COOKIE), secret);
  // Only a finished sign-in: not the cookie between Google and the code, and not one of the lock's.
  if (s?.stage || s?.t) return null;
  const person = s && Object.hasOwn(people, s.email) ? people[s.email] : null;
  if (!person?.totp || (person.sv || "") !== (s.sv || "")) return null;
  return { email: s.email, person };
}

/** The ids in the DETAILERS setting that have a bookings calendar. */
export function detailerIds(env = process.env) {
  return parseDetailers(env.DETAILERS).crew.filter((d) => !d.owner && d.bookingsCalendarId).map((d) => d.id);
}

/**
 * The default export for a team function. Like asRequest, and it keeps each
 * Set-Cookie on its own line. A POST that says it came from another site is
 * refused before anything runs.
 */
export function teamRequest(handle) {
  return async (req, context) => {
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return new Response('{"error":"wrong_site"}', { status: 403 });
    let cookies = [];
    const res = await asRequest(async (event) => {
      const r = await handle(event);
      cookies = r.multiValueHeaders?.["Set-Cookie"] || [];
      return r;
    })(req, context);
    for (const c of cookies) res.headers.append("Set-Cookie", c);
    return res;
  };
}
