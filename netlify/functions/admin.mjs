import { AB_STORE, abView, changeState, countAll, endTest, loadState, rebuild } from "./_ab.mjs";
import { AB_TESTS, keepClock } from "./_pricing.mjs";
import { changeBlob, openStore } from "./_store.mjs";
import {
  PRE_AUTH_COOKIE, PRE_AUTH_MINUTES, ROLES, SESSION_COOKIE, SESSION_DAYS,
  cleanName, detailerIds, newSessionVersion, sessionPerson, teamRequest, cookieHeader, inviteEmail, isEmail, newTotpSecret, normEmail, otpauthUri,
  publicPerson, readCookie, readToken, seal, signToken, totpStep, unseal, verifyGoogle, withOwner,
} from "./_admin.mjs";
import { requestHost, siteUrl } from "./_giftcards.mjs";
import { LOCK_COOKIE, QUICK_COOKIE, lockKey, mustUnlock } from "./_lock.mjs";
import { sendMail } from "./_giftmail.mjs";
import { limited } from "./_ratelimit.mjs";

/**
 * The team portal (/admin, docs/ADMIN-PORTAL.md). One endpoint, one action
 * per request:
 *   config                 -> the Google client id for the sign-in button
 *   google  {credential}   -> step 1: Google says who you are; you must be on the list
 *   verify  {code}         -> step 2: the 6-digit code (first time: sets up the app)
 *   me | logout
 *   list | invite {name,email,role} | resend|remove|reset {email}   (owner only)
 *     reset clears someone's authenticator, so their next sign-in sets it up again
 *
 * Needs GOOGLE_CLIENT_ID, ADMIN_SESSION_SECRET (32+ characters) and
 * ADMIN_OWNER_EMAIL in Netlify; invites also use RESEND_API_KEY/RESEND_FROM.
 * Without the first three it answers 503 "unconfigured".
 */

const json = (status, body, cookies = []) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  multiValueHeaders: cookies.length ? { "Set-Cookie": cookies } : undefined,
  body: JSON.stringify(body),
});

const STORE = "admin-team";
const KEY = "people";
// Five wrong codes in a row locks that person's code step for 15 minutes.
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

async function loadPeople(store, owner) {
  return withOwner((await store.get(KEY, { type: "json" })) || {}, owner);
}

/** Tests call this; Netlify calls the default export at the bottom (_store.mjs says why). */
export async function handle(event) {
  const env = process.env;
  const secret = env.ADMIN_SESSION_SECRET || "";
  const owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!env.GOOGLE_CLIENT_ID || secret.length < 32 || !owner) return json(503, { error: "unconfigured" });
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "admin", 30)) return json(429, { error: "slow_down" });

  let p;
  try { p = JSON.parse(event.body || "{}"); } catch { return json(400, { error: "bad_json" }); }
  const action = p?.action;
  if (action === "config") return json(200, { clientId: env.GOOGLE_CLIENT_ID });

  const store = openStore(STORE, { live: event.live });
  let people = await loadPeople(store, owner);
  /**
   * Every change is made to the list as it is at that moment, one person at a
   * time, so a sign-in in progress can't bring back someone just removed.
   * `fn` gets the person, or null if they're gone, and the whole list.
   */
  const edit = async (email, fn) => {
    let r;
    people = await changeBlob(store, KEY, (all) => { const x = withOwner(all || {}, owner); r = fn(x[email] || null, x); return x; });
    return r;
  };

  // ---- step 1: Google ----
  if (action === "google") {
    const who = await verifyGoogle(p.credential, env.GOOGLE_CLIENT_ID);
    if (!who) return json(401, { error: "google_failed" });
    const totp = newTotpSecret();
    const exp = Date.now() + PRE_AUTH_MINUTES * 60_000;
    const r = await edit(who.email, (person) => {
      if (!person) return null;
      if (!person.name || person.name === "Owner") person.name = who.name || person.name;
      if (!person.totp) person.pending = seal(totp, secret);
      return { name: person.name, stage: person.totp ? "code" : "enroll" };
    });
    if (!r) return json(403, { error: "not_on_list", email: who.email });
    const cookie = [cookieHeader(PRE_AUTH_COOKIE, signToken({ email: who.email, stage: r.stage, exp }, secret), PRE_AUTH_MINUTES * 60)];
    if (r.stage === "code") return json(200, { step: "code", name: r.name }, cookie);
    return json(200, { step: "enroll", name: r.name, uri: otpauthUri(totp, who.email), key: totp.replace(/(.{4})/g, "$1 ").trim() }, cookie);
  }

  // ---- step 2: the 6-digit code ----
  if (action === "verify") {
    const pre = readToken(readCookie(event, PRE_AUTH_COOKIE), secret);
    if (!pre || !["code", "enroll"].includes(pre.stage)) return json(401, { error: "start_over" });
    // Checked and counted in one step, so guesses sent together each count.
    const r = await edit(pre.email, (person) => {
      if (!person) return { status: 403, error: "not_on_list" };
      if ((person.lockUntil || 0) > Date.now()) return { status: 429, error: "locked" };
      const sealed = pre.stage === "enroll" ? person.pending : person.totp;
      const totp = sealed && unseal(sealed, secret);
      const step = totp ? totpStep(totp, p.code) : 0;
      if (!step) {
        person.fails = (person.fails || 0) + 1;
        if (person.fails >= MAX_FAILS) { person.lockUntil = Date.now() + LOCK_MS; person.fails = 0; }
        return { status: 401, error: person.lockUntil > Date.now() ? "locked" : "wrong_code" };
      }
      delete person.fails; delete person.lockUntil;
      person.codeStep = step; // the lock wants a later one (lock.mjs)
      if (pre.stage === "enroll") { person.totp = person.pending; delete person.pending; person.sv = newSessionVersion(); person.activeAt = new Date().toISOString(); }
      return { person };
    });
    if (r.error) return json(r.status, { error: r.error });
    const { person } = r;
    const session = signToken({ email: pre.email, sv: person.sv || "", exp: Date.now() + SESSION_DAYS * 86_400_000 }, secret);
    return json(200, { ok: true, me: publicPerson(pre.email, person, owner) },
      [cookieHeader(SESSION_COOKIE, session, SESSION_DAYS * 86_400), cookieHeader(PRE_AUTH_COOKIE, "", 0)]);
  }

  if (action === "logout") return json(200, { ok: true }, [cookieHeader(SESSION_COOKIE, "", 0), cookieHeader(LOCK_COOKIE, "", 0), cookieHeader(QUICK_COOKIE, "", 0)]);

  // ---- everything below needs a session from someone still on the list ----
  const s = sessionPerson(event, people, secret);
  const me = s?.person;
  if (!me) return json(401, { error: "signed_out" }, [cookieHeader(SESSION_COOKIE, "", 0)]);
  if (action === "me") return json(200, { me: publicPerson(s.email, me, owner) });
  if (me.role !== "owner") return json(403, { error: "owner_only" });
  // Looking is fine. Changing who is on the team, or what the site shows, takes the second lock (docs/OWNER-LOCK.md).
  if (action !== "list" && action !== "tests" && await mustUnlock(event, s, env, secret, store)) return json(403, { error: "unlock" });

  const link = `${siteUrl(env, requestHost(event))}/admin`;
  const invite = async (email, x) => {
    if (!env.RESEND_API_KEY) return false;
    const msg = inviteEmail({ name: x.name, role: x.role, inviter: me.name || "The owner", link });
    return (await sendMail(env.RESEND_API_KEY, env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>", email, msg)) === "ok";
  };
  const list = () => Object.entries(people).map(([e, x]) => publicPerson(e, x, owner)).sort((a, b) => a.name.localeCompare(b.name));

  // The website tests (docs/AB-TESTING.md): see them, end one by hand, pause them all.
  if (["tests", "tests_end", "tests_pause"].includes(action)) {
    const ab = openStore(AB_STORE, { live: event.live });
    if (action === "tests_end") {
      const s = await loadState(ab), t = AB_TESTS.find((x) => x.id === p.id);
      if (!t || s.current?.id !== t.id || !(p.winner in t.versions)) return json(409, { error: "test_over" });
      await endTest(ab, t.id, { winner: p.winner, why: "owner" }, await countAll(ab, t), Date.now());
    }
    if (action === "tests_pause") await changeState(ab, (s) => keepClock(AB_TESTS, { ...s, paused: p.paused === true, rev: s.rev + 1 }, Date.now()));
    // Only the live site is ever rebuilt from here, never by a preview.
    if (action !== "tests" && event.live) await rebuild("website test").catch(() => false);
    return json(200, await abView(ab, { preview: !event.live }));
  }

  if (action === "list") return json(200, { people: list(), calendars: detailerIds(env) });

  if (action === "invite") {
    const email = normEmail(p.email);
    const name = cleanName(p.name);
    const role = ROLES.includes(p.role) ? p.role : "";
    if (!name || !isEmail(email) || !role) return json(400, { error: "fill_all" });
    if (people[email]) return json(409, { error: "already_on_list" });
    const added = await edit(email, (x, all) => { if (x) return false; all[email] = { name, role, ...(detailerIds(env).includes(p.detailerId) ? { detailerId: p.detailerId } : {}), invitedAt: new Date().toISOString(), invitedBy: s.email }; return true; });
    if (!added) return json(409, { error: "already_on_list" });
    return json(200, { ok: true, emailed: await invite(email, people[email]), people: list() });
  }

  const target = normEmail(p.email);
  if (!people[target]) return json(404, { error: "not_found" });
  if (target === owner && action === "remove") return json(400, { error: "owner_fixed" });
  if (target === s.email && action !== "resend" && action !== "calendar") return json(400, { error: "not_yourself" });

  if (action === "resend") return json(200, { ok: true, emailed: await invite(target, people[target]), people: list() });
  if (action === "remove") { await edit(target, (x, all) => { delete all[target]; }); await store.delete(lockKey(target)); return json(200, { ok: true, people: list() }); }
  if (action === "reset") { await edit(target, (x) => { if (x) { delete x.totp; delete x.pending; delete x.sv; } }); await store.delete(lockKey(target)); return json(200, { ok: true, people: list() }); }

  // Whose bookings calendar this person's jobs come from (an id in DETAILERS).
  if (action === "calendar") {
    if (p.detailerId && !detailerIds(env).includes(p.detailerId)) return json(400, { error: "no_calendar" });
    await edit(target, (x) => { if (!x) return; if (p.detailerId) x.detailerId = p.detailerId; else delete x.detailerId; });
    return json(200, { ok: true, people: list() });
  }

  return json(400, { error: "unknown_action" });
}

export default teamRequest(handle);
