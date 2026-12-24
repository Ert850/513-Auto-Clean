import crypto from "node:crypto";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { cookieHeader, newSessionVersion, normEmail, sessionPerson, teamRequest, totpStep, unseal, withOwner } from "./_admin.mjs";
import { ADD_COOKIE, LOCK_COOKIE, OPEN_MINUTES, QUICK_COOKIE, QUICK_HOURS, STEPS, STEP_COOKIE, STEP_MINUTES, checkPassword, hashPassword, lockCookie, lockKey, lockOn, openUntil, phoneFor, readLock, weakPassword } from "./_lock.mjs";
import { requestHost } from "./_giftcards.mjs";
import { client } from "./_ghl.mjs";
import { limited } from "./_ratelimit.mjs";
import { changeBlob, openStore, siteEnv } from "./_store.mjs";

/**
 * Unlocking the owner's pages (docs/OWNER-LOCK.md, _lock.mjs). One POST
 * endpoint for owners who are already signed in:
 *   state | close
 *   start {mode}                 open, addkey (a new phone) or newpw (forgot it)
 *   text_send                    texts a code to the number in Netlify
 *   app {code} | text {code} | pw {password} | newpw {password}
 *   face_options | face {response}
 * And for everyone on the team, the one quick check before the day's work:
 *   quick                        what this phone can do, with the face check ready to go
 *   quick_face {response}        opens it
 *   quick_code {code}            the authenticator instead: a first time, a computer, or a face check that won't work
 *   quick_add {response}         saves this phone's face check, right after a code
 * Each answer says which step is next. The steps done so far are in a signed
 * cookie that lasts ten minutes, and only the next one is ever accepted.
 */
const json = (status, body, cookies = []) => ({
  statusCode: status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  multiValueHeaders: cookies.length ? { "Set-Cookie": cookies } : undefined, body: JSON.stringify(body),
});
const MINUTE = 60_000, TRIES = 5, SHUT_MS = 15 * MINUTE;
// Never 401: the page takes that as signed out and leaves.
class No extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status; } }

/** The phone checks the face. A computer shows a code to scan with the phone, and its own sign-in isn't taken. */
const onPhone = (event) => /iPhone|iPad|Android/i.test(event.headers?.["user-agent"] || "");

export async function handle(event) {
  const env = siteEnv(event), secret = env.ADMIN_SESSION_SECRET || "", owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!env.GOOGLE_CLIENT_ID || secret.length < 32 || !owner) return json(503, { error: "unconfigured" });
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "lock", 30)) return json(429, { error: "slow_down" });
  const store = openStore("admin-team", { live: event.live });
  const s = sessionPerson(event, withOwner(await store.get("people", { type: "json" }), owner), secret);
  if (!s) return json(401, { error: "signed_out" });
  let p;
  try { p = JSON.parse(event.body || "{}") || {}; } catch { return json(400, { error: "bad_json" }); }
  const quick = /^quick(_|$)/.test(p.action);
  if (!quick && s.person.role !== "owner") return json(403, { error: "owner_only" });
  if (p.who && normEmail(p.who) !== s.email) return json(409, { error: "wrong_person" });
  try {
    return await (quick ? quickly : act)({ p, event, env, secret, store, s });
  } catch (e) {
    if (e instanceof No) return json(e.status, { error: e.code });
    if (e?.code === "busy") return json(409, { error: "busy" });
    console.error("lock", String(p.action).slice(0, 20), String(e?.message || e).slice(0, 160));
    return json(502, { error: "failed" });
  }
}

const site = (event) => { const host = requestHost(event), rp = host.split(":")[0].replace(/^www\./, ""); return { host, rp, origin: `${rp === "localhost" ? "http" : "https"}://${host}` }; };
const changing = (store, key, fn) => changeBlob(store, key, (x) => { const l = structuredClone(x || {}); fn(l); return l; });
/** Counted before it's checked, so guesses sent together each count. Each kind has its own count. */
async function tryOnce(change, step) {
  if (!await change((l) => {
    const b = { ...l.bad?.[step] };
    if (b.until > Date.now()) return false;
    if (b.until) { delete b.until; b.n = 0; }
    b.n = (b.n || 0) + 1;
    if (b.n >= TRIES) b.until = Date.now() + SHUT_MS;
    l.bad = { ...l.bad, [step]: b };
    return true;
  })) throw new No("locked", 429);
}
/** An authenticator code works once, in either lock, and never if it's the one they signed in with. */
async function codeWorks(change, s, code, secret) {
  const totp = unseal(s.person.totp, secret), hit = totp ? totpStep(totp, code) : 0;
  return hit > (s.person.codeStep || 0) && change((l) => { if ((l.appStep || 0) >= hit) return false; l.appStep = hit; delete l.bad?.app; return true; });
}
const keptKey = (c, rp) => ({ id: c.id, pub: Buffer.from(c.publicKey).toString("base64url"), counter: c.counter, rp, at: Date.now() });
const publicKey = (k) => ({ id: k.id, publicKey: new Uint8Array(Buffer.from(k.pub, "base64url")), counter: k.counter });

/** The one check before the day's work. Its phones are kept apart: one added here never opens an owner's page. */
async function quickly({ p, event, env, secret, store, s }) {
  if (!lockOn(env)) return json(200, { open: true });
  const key = lockKey(s.email), { rp, origin } = site(event), here = onPhone(event);
  let rec = (await store.get(key, { type: "json" })) || {};
  const change = async (fn) => { let out; rec = await changing(store, key, (l) => { out = fn(l); }); return out; };
  // An owner's phone from the full lock works here too.
  const mine = () => [...(rec.q?.keys || []), ...(rec.keys || [])].filter((k) => k.rp === rp);
  const ask = (kind, v) => change((l) => { l.q = { ...l.q, ch: { v, kind, exp: Date.now() + 5 * MINUTE } }; });
  const open = (more = {}, cookies = []) => json(200, { open: true, ...more }, [lockCookie(QUICK_COOKIE, "quick", s, {}, QUICK_HOURS * 3600, secret), ...cookies]);
  /** What the phone signed, checked against the question it was asked. Used up first, so it can't be sent twice. */
  const answered = async (kind) => {
    const ch = rec.q?.ch, response = p.response;
    const fresh = ch && await change((l) => { if (l.q?.ch?.v !== ch.v) return false; delete l.q.ch; return true; });
    if (!fresh || ch.kind !== kind || ch.exp < Date.now() || !response?.response) throw new No("face_failed", 403);
    return { response, expectedChallenge: ch.v, expectedOrigin: origin, expectedRPID: rp, requireUserVerification: true };
  };

  switch (p.action) {
    case "quick": {
      if (!here || !mine().length) return json(200, { way: "code", here });
      const options = await generateAuthenticationOptions({ rpID: rp, allowCredentials: mine().map((k) => ({ id: k.id, transports: ["internal"] })), userVerification: "required" });
      await ask("get", options.challenge);
      return json(200, { way: "face", here, options });
    }
    case "quick_face": {
      const want = await answered("get"), k = mine().find((x) => x.id === want.response.id);
      const r = k && await verifyAuthenticationResponse({ ...want, credential: publicKey(k) }).catch(() => null);
      if (!r?.verified) throw new No("face_failed", 403);
      await change((l) => { for (const x of [...(l.q?.keys || []), ...(l.keys || [])]) if (x.id === k.id) x.counter = r.authenticationInfo.newCounter; });
      return open();
    }
    case "quick_code": {
      await tryOnce(change, "app");
      if (!await codeWorks(change, s, p.code, secret)) throw new No("wrong_code", 403);
      if (!here) return open();
      const options = await generateRegistrationOptions({
        rpName: "513 Auto Clean", rpID: rp, userName: s.email, userDisplayName: s.person.name || s.email,
        // Not the full lock's id: the same one would replace that passkey on the owner's phone.
        userID: new Uint8Array(crypto.createHash("sha256").update(`quick:${secret}:${s.email}`).digest()), attestationType: "none",
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
      });
      await ask("create", options.challenge);
      return open({ add: options }, [lockCookie(ADD_COOKIE, "add", s, {}, STEP_MINUTES * 60, secret)]);
    }
    case "quick_add": {
      if (!readLock(event, ADD_COOKIE, "add", s, secret)) throw new No("start_over", 403);
      const r = await verifyRegistrationResponse(await answered("create")).catch((e) => { if (e instanceof No) throw e; return null; });
      if (!r?.verified) throw new No("face_failed", 403);
      const c = r.registrationInfo.credential;
      if (!(c.transports || []).includes("internal")) throw new No("use_phone", 403);
      // One phone a person: a new one takes the old one's place.
      await change((l) => { l.q = { ...l.q, keys: [...(l.q?.keys || []).filter((k) => k.rp !== rp), keptKey(c, rp)].slice(-6) }; });
      return open({}, [cookieHeader(ADD_COOKIE, "", 0)]);
    }
    default: return json(400, { error: "unknown_action" });
  }
}

async function act({ p, event, env, secret, store, s }) {
  if (p.action === "close") return json(200, { ok: true }, [cookieHeader(LOCK_COOKIE, "", 0)]);
  if (!lockOn(env)) return json(200, { on: false });
  const key = lockKey(s.email), phone = phoneFor(env, s.email);
  const { host, rp, origin } = site(event);
  let rec = (await store.get(key, { type: "json" })) || {};
  const change = async (fn) => { let out; rec = await changing(store, key, (l) => { out = fn(l); }); return out; };
  const mine = () => (rec.keys || []).filter((k) => k.rp === rp);
  if (p.action === "state") return json(200, { on: true, until: await openUntil(event, s, secret, store), ready: Boolean(rec.pw && mine().length) });
  if (!phone) throw new No("no_phone", 403);

  const stepCookie = (mode, done, need) => lockCookie(STEP_COOKIE, "step", s, { mode, done, need, lv: rec.lv || "" }, STEP_MINUTES * 60, secret);
  const say = (mode, need, done) => ({ mode, step: need[done], n: done + 1, of: need.length, phone: phone.slice(-2), here: onPhone(event) });

  if (p.action === "start") {
    const have = Boolean(rec.pw && rec.keys?.length);
    const mode = !have ? "setup" : p.mode === "newpw" && mine().length ? "newpw" : p.mode === "addkey" || !mine().length ? "addkey" : "open";
    const need = STEPS[mode];
    return json(200, say(mode, need, 0), [stepCookie(mode, 0, need)]);
  }

  const at = readLock(event, STEP_COOKIE, "step", s, secret);
  if (!at || at.lv !== (rec.lv || "")) throw new No("start_over", 403);
  const step = at.need[at.done];

  const attempt = () => tryOnce(change, step);
  const right = (more) => change((l) => { if (l.bad) delete l.bad[step]; if (more) more(l); });
  const passed = () => {
    const done = at.done + 1;
    if (done < at.need.length) return json(200, say(at.mode, at.need, done), [stepCookie(at.mode, done, at.need)]);
    return json(200, { open: true, until: Date.now() + OPEN_MINUTES * MINUTE }, [
      lockCookie(LOCK_COOKIE, "open", s, { lv: rec.lv }, OPEN_MINUTES * 60, secret), cookieHeader(STEP_COOKIE, "", 0)]);
  };
  const only = (...names) => { if (!names.includes(step)) throw new No("wrong_step"); };

  switch (p.action) {
    case "app": {
      only("app"); await attempt();
      if (!await codeWorks(change, s, p.code, secret)) throw new No("wrong_code", 403);
      return passed();
    }
    case "text_send": {
      only("text");
      const code = String(crypto.randomInt(1_000_000)).padStart(6, "0"), now = Date.now();
      if (!await change((l) => {
        const sent = (l.sends || []).filter((t) => now - t < 86_400_000);
        if (sent.length >= 20 || sent.filter((t) => now - t < SHUT_MS).length >= 3) return false;
        l.sends = [...sent, now]; l.sms = { h: textHash(code, s.email, secret), exp: now + 5 * MINUTE };
        return true;
      })) throw new No("texts_out", 429);
      try {
        await sendText(env, phone, `513 Auto Clean sign-in code: ${code}. It lasts 5 minutes. Never read it to anyone.\n\n@${host.split(":")[0]} #${code}`);
      } catch (e) {
        // Nothing was sent, so it doesn't use up a text.
        if (e.code === "text_off" || e.code === "text_contact") await change((l) => { l.sends = (l.sends || []).filter((t) => t !== now); delete l.sms; });
        throw e;
      }
      return json(200, { sent: true });
    }
    case "text": {
      only("text"); await attempt();
      const h = textHash(String(p.code || "").replace(/\s/g, ""), s.email, secret);
      if (!rec.sms || rec.sms.exp < Date.now() || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(rec.sms.h))) throw new No("wrong_text", 403);
      if (!await change((l) => { if (l.sms?.h !== h) return false; delete l.sms; delete l.bad?.text; return true; })) throw new No("wrong_text", 403);
      return passed();
    }
    case "pw": {
      only("pw"); await attempt();
      if (!await checkPassword(p.password, rec.pw)) throw new No("wrong_password", 403);
      await right();
      return passed();
    }
    case "newpw": {
      only("newpw");
      if (typeof p.password !== "string" || weakPassword(p.password, s.email)) throw new No("weak_password", 400);
      const pw = await hashPassword(p.password);
      await right((l) => { l.pw = pw; delete l.bad?.pw; l.lv = newSessionVersion(); });
      return passed();
    }

    case "face_options": {
      only("face", "newface");
      const here = onPhone(event), hints = [here ? "client-device" : "hybrid"];
      let options;
      if (step === "newface") {
        options = await generateRegistrationOptions({
          rpName: "513 Auto Clean", rpID: rp, userName: s.email, userDisplayName: s.person.name || s.email,
          userID: new Uint8Array(crypto.createHash("sha256").update(`${secret}:${s.email}`).digest()), attestationType: "none",
          excludeCredentials: mine().map((k) => ({ id: k.id })),
          authenticatorSelection: { authenticatorAttachment: here ? "platform" : "cross-platform", residentKey: "preferred", userVerification: "required" },
        });
      } else {
        options = await generateAuthenticationOptions({ rpID: rp, allowCredentials: mine().map((k) => ({ id: k.id, transports: here ? ["internal", "hybrid"] : ["hybrid"] })), userVerification: "required" });
      }
      await change((l) => { l.ch = { v: options.challenge, step, exp: Date.now() + 5 * MINUTE }; });
      return json(200, { options: { ...options, hints }, create: step === "newface" });
    }
    case "face": {
      only("face", "newface");
      const response = p.response, ch = rec.ch;
      // Used up before it's looked at, so an answer can't be sent twice.
      const fresh = ch && await change((l) => { if (l.ch?.v !== ch.v) return false; delete l.ch; return true; });
      if (!fresh || ch.step !== step || ch.exp < Date.now() || !response?.response) throw new No("face_failed", 403);
      if (!onPhone(event) && response.authenticatorAttachment !== "cross-platform") throw new No("use_phone", 403);
      const want = { response, expectedChallenge: ch.v, expectedOrigin: origin, expectedRPID: rp, requireUserVerification: true };
      if (step === "newface") {
        const r = await verifyRegistrationResponse(want).catch(() => null);
        if (!r?.verified) throw new No("face_failed", 403);
        const c = r.registrationInfo.credential, via = c.transports || [];
        // A security key has no face to check.
        if (!via.includes("internal") && !via.includes("hybrid")) throw new No("use_phone", 403);
        await right((l) => {
          // A new phone takes the old one's place, so a lost one stops working. The test site keeps its own.
          l.keys = [...(l.keys || []).filter((k) => k.rp !== rp), keptKey(c, rp)].slice(-6);
          // The lost one's quick check stops too.
          if (l.q) { l.q.keys = (l.q.keys || []).filter((k) => k.rp !== rp); delete l.q.ch; }
          l.lv = newSessionVersion();
        });
        return passed();
      }
      const k = mine().find((x) => x.id === response.id);
      const r = k && await verifyAuthenticationResponse({ ...want, credential: publicKey(k) }).catch(() => null);
      if (!r?.verified) throw new No("face_failed", 403);
      await right((l) => { const x = l.keys?.find((y) => y.id === k.id); if (x) x.counter = r.authenticationInfo.newCounter; });
      return passed();
    }
    default: return json(400, { error: "unknown_action" });
  }
}

const textHash = (code, email, secret) => crypto.createHmac("sha256", `text:${secret}`).update(`${email}:${code}`).digest("hex");

/** Through GoHighLevel, from the number customers already get texts from. The owner has to be a contact there. */
async function sendText(env, phone, message) {
  if (!env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) throw new No("text_off", 503);
  let contact;
  try { contact = await client(env).find({ phone }); } catch { throw new No("text_failed", 502); }
  if (!contact) throw new No("text_contact", 409);
  const r = await fetch("https://services.leadconnectorhq.com/conversations/messages", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`, Version: "v4", "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ type: "SMS", contactId: contact.id, message }),
  }).catch(() => null);
  // Its own words can repeat the message, so only the code is kept.
  if (!r?.ok) { console.error("lock text", r?.status || "no answer"); throw new No("text_failed", 502); }
}

export default teamRequest(handle);
