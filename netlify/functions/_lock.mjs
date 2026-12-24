import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookieHeader, normEmail, readCookie, readToken, signToken } from "./_admin.mjs";

/**
 * The second lock, on the owner's pages (docs/OWNER-LOCK.md). Being signed in
 * (Google, then the authenticator app) isn't enough to open Books or Growth, or
 * to change who is on the team. Every unlock also takes a new authenticator code, a
 * texted code, the owner's own password and a face check on their phone.
 *
 * It's on when ADMIN_PHONES is set in Netlify: "one@gmail.com=5135550100, ...".
 * Anything in there turns it on, so a typing mistake shuts the pages, never
 * opens them. The face itself never leaves the phone: the site keeps a public
 * key and is told "the phone's owner was checked".
 *
 * One record a person, in the team store at lock/<hash of their address>:
 *   { pw: {salt, hash}, keys: [{id, pub, counter, rp, at}], lv, bad, sms, sends, ch, appStep, q: {keys, ch} }
 * `lv` changes with the password or a new phone, which shuts every open page.
 */
export const LOCK_COOKIE = "ac_lock", STEP_COOKIE = "ac_step", QUICK_COOKIE = "ac_quick", ADD_COOKIE = "ac_add";
export const OPEN_MINUTES = 30, STEP_MINUTES = 10, QUICK_HOURS = 12;

export const lockOn = (env) => Boolean(String(env.ADMIN_PHONES || "").trim());
export function phoneFor(env, email) {
  for (const part of String(env.ADMIN_PHONES || "").split(/[,;\n]/)) {
    const [who, n] = part.split("="), d = String(n || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (normEmail(who) === normEmail(email) && d.length === 10) return `+1${d}`;
  }
  return "";
}
export const lockKey = (email) => `lock/${crypto.createHash("sha256").update(normEmail(email)).digest("hex").slice(0, 32)}`;

/** What each way in asks for, in order. The next one is never accepted before the last. */
export const STEPS = {
  open: ["app", "text", "pw", "face"],
  setup: ["app", "text", "newpw", "newface"],
  addkey: ["app", "text", "pw", "newface"],
  newpw: ["app", "text", "face", "newpw"],
};

/** Signed with its own key, so none of these is ever a sign-in, and a sign-in is never one of these. */
const own = (secret) => `owner lock:${secret}`;
const same = (t, kind, s) => t?.t === kind && t.email === s.email && t.sv === (s.person.sv || "");
/** A signed cookie of one kind. The kind is inside it, so one can't be used as another. */
export const lockCookie = (name, kind, s, more, seconds, secret) => cookieHeader(name, signToken({ t: kind, email: s.email, sv: s.person.sv || "", ...more, exp: Date.now() + seconds * 1000 }, own(secret)), seconds);
export function readLock(event, name, kind, s, secret) {
  const t = readToken(readCookie(event, name), own(secret));
  return same(t, kind, s) ? t : null;
}

/** Milliseconds until this page shuts, or 0 if it isn't open. `store` is the team store. */
export async function openUntil(event, s, secret, store) {
  const t = readLock(event, LOCK_COOKIE, "open", s, secret);
  if (!t) return 0;
  const l = await store.get(lockKey(s.email), { type: "json" });
  return l?.lv && l.lv === t.lv ? t.exp : 0;
}
/** True when an owner has to unlock first. */
export const mustUnlock = async (event, s, env, secret, store) => lockOn(env) && !(await openUntil(event, s, secret, store));

/**
 * The day's work (clocking in and out, jobs, payments, gift cards) for everyone
 * on the team: one face check on their phone, good for 12 hours. Nothing is
 * read from storage for it, so it adds no wait. It never opens an owner's page.
 */
export const mustCheck = async (event, s, env, secret, store) => lockOn(env) && !readLock(event, QUICK_COOKIE, "quick", s, secret) && !(s.person.role === "owner" && await openUntil(event, s, secret, store));

// ---- the password ----
const scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 3, maxmem: 96 * 1024 * 1024 };
const plain = (pw) => String(pw).normalize("NFKC");
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString("base64url"), hash: (await scrypt(plain(pw), salt, 32, COST)).toString("base64url") };
}
export async function checkPassword(pw, kept) {
  if (typeof pw !== "string" || !pw || pw.length > 200 || !kept?.hash) return false;
  return crypto.timingSafeEqual(await scrypt(plain(pw), Buffer.from(kept.salt, "base64url"), 32, COST), Buffer.from(kept.hash, "base64url"));
}
/** Length is what counts. Their own address, the business name and one repeated letter are the first things tried. */
export function weakPassword(pw, email) {
  const p = plain(pw || "").toLowerCase();
  return p.length < 12 || p.length > 200 || new Set(p).size < 6 || p.includes(normEmail(email).split("@")[0]) || /513\s*auto\s*clean|password|12345678/.test(p);
}
