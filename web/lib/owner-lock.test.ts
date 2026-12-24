/**
 * The owner's second lock (netlify/functions/lock.mjs, _lock.mjs,
 * docs/OWNER-LOCK.md). The phone is a stand-in that signs like a real one, the
 * text message is caught, and nothing leaves the machine.
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { SESSION_COOKIE, newTotpSecret, seal, signToken, totpAt } from "../../netlify/functions/_admin.mjs";
import { lockOn, phoneFor, weakPassword } from "../../netlify/functions/_lock.mjs";

const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: ({ name }: { name: string }) => {
    const k = (x: string) => `${name}|${x}`;
    return {
      get: async (x: string) => (blob.has(k(x)) ? JSON.parse(blob.get(k(x))!.v) : null),
      getWithMetadata: async (x: string) => (blob.has(k(x)) ? { data: JSON.parse(blob.get(k(x))!.v), etag: blob.get(k(x))!.etag, metadata: {} } : null),
      setJSON: async (x: string, v: unknown, o: any = {}) => {
        const have = blob.get(k(x));
        if ((o.onlyIfNew && have) || (o.onlyIfMatch && have?.etag !== o.onlyIfMatch)) return { modified: false };
        blob.set(k(x), { v: JSON.stringify(v), etag: `e${++tick}` });
        return { modified: true };
      },
      delete: async (x: string) => { blob.delete(k(x)); },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.length + 1) })) }),
    };
  },
}));

const SECRET = "s".repeat(40), HOST = "www.513autoclean.com", PW = "maple river copper train";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const TOTP = newTotpSecret();
const people = (o: any = {}) => ({
  "owner@gmail.com": { name: "Robin", role: "owner", totp: seal(TOTP, SECRET), sv: "1" },
  "two@gmail.com": { name: "Second", role: "owner", totp: seal(TOTP, SECRET), sv: "1" },
  "alex@gmail.com": { name: "Alex", role: "detailer", totp: seal(TOTP, SECRET), sv: "1", detailerId: "alex" }, ...o });
let sent: string[] = [], smsStatus = 200, smsTo: any[] = [], contact: any = { id: "c1" };

class Browser {
  jar: Record<string, string> = {}; ua: string; email: string;
  constructor(email = "owner@gmail.com", ua = IPHONE) { this.email = email; this.ua = ua; this.jar[SESSION_COOKIE] = signToken({ email, sv: "1", exp: Date.now() + 1e9 }, SECRET); }
  async to(fn: string, body: any, host = HOST) {
    resetRateLimits();
    const { handle } = await import(`../../netlify/functions/${fn}.mjs`);
    const r = await handle({ httpMethod: "POST", live: true, headers: { host, "user-agent": this.ua, cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; ") }, body: JSON.stringify(body) });
    for (const c of r.multiValueHeaders?.["Set-Cookie"] || []) { const [k, v] = c.split(";")[0].split("="); if (v) this.jar[k] = v; else delete this.jar[k]; }
    return { status: r.statusCode, ...JSON.parse(typeof r.body === "string" ? r.body : "{}") };
  }
  lock(action: string, more: any = {}) { return this.to("lock", { action, ...more }); }
}

// ---- a phone that signs ----
const u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest();
const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
const cbytes = (b: Buffer) => Buffer.concat([head(2, b.length), b]), ctext = (s: string) => Buffer.concat([head(3, s.length), Buffer.from(s)]);
class Phone {
  id = crypto.randomBytes(16); counter = 0; pair = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  auth(rp: string, flags: number, extra = Buffer.alloc(0)) { const n = Buffer.alloc(4); n.writeUInt32BE(++this.counter); return Buffer.concat([sha(rp), Buffer.from([flags]), n, extra]); }
  client(type: string, challenge: string, origin: string) { return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })); }
  make(o: any, { origin = `https://${HOST}`, flags = 0x45, attached = "platform", transports = ["internal", "hybrid"] } = {}) {
    const jwk = this.pair.publicKey.export({ format: "jwk" }), x = Buffer.from(jwk.x!, "base64url"), y = Buffer.from(jwk.y!, "base64url");
    const cose = Buffer.concat([head(5, 5), Buffer.from([0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]), cbytes(x), Buffer.from([0x22]), cbytes(y)]);
    const authData = this.auth(o.rp.id, flags, Buffer.concat([Buffer.alloc(16), Buffer.from([0, 16]), this.id, cose]));
    return { id: u(this.id), rawId: u(this.id), type: "public-key", clientExtensionResults: {}, authenticatorAttachment: attached, response: { clientDataJSON: u(this.client("webauthn.create", o.challenge, origin)), attestationObject: u(Buffer.concat([head(5, 3), ctext("fmt"), ctext("none"), ctext("attStmt"), head(5, 0), ctext("authData"), cbytes(authData)])), transports } };
  }
  sign(o: any, { origin = `https://${HOST}`, flags = 0x05, attached = "platform" } = {}) {
    const authData = this.auth(o.rpId, flags), client = this.client("webauthn.get", o.challenge, origin);
    return { id: u(this.id), rawId: u(this.id), type: "public-key", clientExtensionResults: {}, authenticatorAttachment: attached, response: { clientDataJSON: u(client), authenticatorData: u(authData), signature: u(crypto.sign("sha256", Buffer.concat([authData, sha(client)]), this.pair.privateKey)) } };
  }
}
const appCode = (step = 0) => totpAt(TOTP, Date.now() / 1000 + step * 30);
const textCode = () => sent.at(-1)!.match(/code: (\d{6})/)![1];
/** Moves the clock on so the authenticator has a code that hasn't been used. */
const later = (min = 1) => vi.setSystemTime(Date.now() + min * 60_000);

async function setUp(b: Browser, phone: Phone, pw = PW) {
  expect(await b.lock("start")).toMatchObject({ mode: "setup", step: "app", of: 4 });
  expect(await b.lock("app", { code: appCode() })).toMatchObject({ step: "text" });
  expect(await b.lock("text_send")).toMatchObject({ sent: true });
  expect(await b.lock("text", { code: textCode() })).toMatchObject({ step: "newpw" });
  expect(await b.lock("newpw", { password: pw })).toMatchObject({ step: "newface" });
  const { options } = await b.lock("face_options");
  return b.lock("face", { response: phone.make(options) });
}
/** The first steps of every unlock, up to the password. */
const upToPassword = async (b: Browser) => { later(); await b.lock("start"); await b.lock("app", { code: appCode() }); await b.lock("text_send"); return b.lock("text", { code: textCode() }); };
const face = async (b: Browser, phone: Phone, o: any = {}) => { const { options } = await b.lock("face_options"); return b.lock("face", { response: phone.sign(options, o) }); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); blob.clear(); sent = []; smsTo = []; smsStatus = 200; contact = { id: "c1" };
  blob.set("admin-team|people", { v: JSON.stringify(people()), etag: "p" });
  Object.assign(process.env, { GOOGLE_CLIENT_ID: "g", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: "owner@gmail.com", ADMIN_PHONES: "Owner@gmail.com = (513) 555-0100", GHL_PRIVATE_TOKEN: "t", GHL_LOCATION_ID: "loc" });
  vi.stubGlobal("fetch", async (url: any, init: any = {}) => {
    const x = String(url);
    if (x.includes("/contacts/search/duplicate")) return new Response(JSON.stringify({ contact }));
    if (x.endsWith("/conversations/messages")) { if (smsStatus !== 200) return new Response('{"message":"secret words"}', { status: smsStatus }); const b = JSON.parse(init.body); smsTo.push({ ...b, version: init.headers.Version }); sent.push(b.message); return new Response("{}"); }
    throw new Error(`unexpected ${x}`);
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); for (const k of ["ADMIN_PHONES", "GHL_PRIVATE_TOKEN", "GHL_LOCATION_ID"]) delete process.env[k]; });

describe("setting it up", () => {
  it("takes the app, a text, a password and the phone's face check, in that order", async () => {
    const b = new Browser(), r = await setUp(b, new Phone());
    expect(r).toMatchObject({ open: true });
    expect(await b.lock("state")).toMatchObject({ on: true, ready: true, until: expect.any(Number) });
    expect(smsTo[0]).toMatchObject({ type: "SMS", contactId: "c1", version: "v4" });
    const kept = [...blob.entries()].filter(([k]) => k.includes("lock/")).map(([, x]) => x.v).join();
    for (const plain of [PW, textCode(), "owner@gmail.com", "5135550100"]) expect(kept).not.toContain(plain);
  });
  it("never takes a step out of turn", async () => {
    const b = new Browser(); await b.lock("start");
    for (const [a, more] of [["text_send", {}], ["text", { code: "123456" }], ["newpw", { password: PW }], ["pw", { password: PW }], ["face_options", {}], ["face", { response: {} }]] as const) expect(await b.lock(a, more)).toMatchObject({ error: "wrong_step" });
    expect(sent).toEqual([]);
  });
  it("won't take the code they signed in with", async () => {
    const b = new Browser(); b.jar = { ac_admin_pre: signToken({ email: "owner@gmail.com", stage: "code", exp: Date.now() + 1e6 }, SECRET) };
    const code = appCode(); expect(await b.to("admin", { action: "verify", code })).toMatchObject({ status: 200 });
    await b.lock("start"); expect(await b.lock("app", { code })).toMatchObject({ error: "wrong_code" });
    later(); expect(await b.lock("app", { code: appCode() })).toMatchObject({ step: "text" });
  });
  it("won't take the same authenticator code twice", async () => {
    const b = new Browser(), code = appCode(); await b.lock("start");
    expect(await b.lock("app", { code })).toMatchObject({ step: "text" });
    await b.lock("start");
    expect(await b.lock("app", { code })).toMatchObject({ error: "wrong_code" });
  });
  it("turns down easy passwords", () => {
    for (const p of ["short", "aaaaaaaaaaaaaaaa", "owner-and-more-words", "513 Auto Clean forever", "password password"]) expect(weakPassword(p, "owner@gmail.com")).toBe(true);
    expect(weakPassword(PW, "owner@gmail.com")).toBe(false);
  });
});

describe("unlocking", () => {
  let b: Browser, phone: Phone;
  beforeEach(async () => { b = new Browser(); phone = new Phone(); await setUp(b, phone); later(31); });

  it("shuts after half an hour, and takes all four again every time, on a device it knows or not", async () => {
    expect((await b.lock("state")).until).toBe(0);
    for (const x of [b, b, new Browser()]) {
      later();
      expect(await x.lock("start")).toMatchObject({ mode: "open", step: "app", of: 4 });
      expect(await x.lock("pw", { password: PW })).toMatchObject({ error: "wrong_step" });
      expect(await x.lock("app", { code: appCode() })).toMatchObject({ step: "text" });
      await x.lock("text_send");
      expect(await x.lock("text", { code: textCode() })).toMatchObject({ step: "pw" });
      expect(await x.lock("pw", { password: PW })).toMatchObject({ step: "face", n: 4 });
      expect(await face(x, phone)).toMatchObject({ open: true });
      expect((await x.lock("state")).until).toBeGreaterThan(Date.now());
      await x.lock("close"); later(16);
      expect((await x.lock("state")).until).toBe(0);
    }
  });
  it("on a computer takes the phone, not the computer's own sign-in", async () => {
    const c = new Browser("owner@gmail.com", PC);
    await upToPassword(c); expect(await c.lock("pw", { password: PW })).toMatchObject({ step: "face", here: false });
    expect(await face(c, phone)).toMatchObject({ error: "use_phone" });
    expect(await face(c, phone, { attached: "cross-platform" })).toMatchObject({ open: true });
  });
  it("refuses a phone that didn't check who was holding it, another site, another phone and an answer sent twice", async () => {
    await upToPassword(b); await b.lock("pw", { password: PW });
    expect(await face(b, phone, { flags: 0x01 })).toMatchObject({ error: "face_failed" });
    expect(await face(b, phone, { origin: "https://513autoclean.example" })).toMatchObject({ error: "face_failed" });
    expect(await face(b, new Phone())).toMatchObject({ error: "face_failed" });
    const { options } = await b.lock("face_options"), response = phone.sign(options), step = b.jar.ac_step!;
    expect(await b.lock("face", { response })).toMatchObject({ open: true });
    b.jar.ac_step = step;
    expect(await b.lock("face", { response })).toMatchObject({ error: "face_failed" });
  });
  it("counts wrong passwords, even sent together, and waits 15 minutes after five", async () => {
    await upToPassword(b);
    const all = await Promise.all(Array.from({ length: 8 }, () => b.lock("pw", { password: "wrong wrong wrong" })));
    expect(all.filter((r) => r.error === "wrong_password")).toHaveLength(5);
    expect(await b.lock("pw", { password: PW })).toMatchObject({ error: "locked" });
    later(16); await upToPassword(b);
    expect(await b.lock("pw", { password: PW })).toMatchObject({ step: "face" });
  });
  it("replaces a forgotten password only with the app, a text and the phone, and shuts what was open", async () => {
    const other = new Browser(); other.jar = { ...b.jar };
    await upToPassword(b); await b.lock("pw", { password: PW }); await face(b, phone);
    other.jar.ac_lock = b.jar.ac_lock!;
    expect((await other.lock("state")).until).toBeGreaterThan(0);
    expect(await b.lock("start", { mode: "newpw" })).toMatchObject({ step: "app", of: 4 });
    later(); await b.lock("start", { mode: "newpw" }); await b.lock("app", { code: appCode() }); await b.lock("text_send"); await b.lock("text", { code: textCode() });
    expect(await face(b, phone)).toMatchObject({ step: "newpw" });
    expect(await b.lock("newpw", { password: "seven quiet orange boats" })).toMatchObject({ open: true });
    expect((await other.lock("state")).until).toBe(0);
  });
  it("adds a new phone only with the app, a text and the password", async () => {
    const next = new Phone(), c = new Browser();
    expect(await c.lock("start", { mode: "addkey" })).toMatchObject({ step: "app" });
    await c.lock("app", { code: appCode() }); await c.lock("text_send"); await c.lock("text", { code: textCode() });
    expect(await c.lock("pw", { password: PW })).toMatchObject({ step: "newface" });
    const { options } = await c.lock("face_options");
    expect(await c.lock("face", { response: next.make(options, { transports: ["usb"] }) })).toMatchObject({ error: "use_phone" });
    const again = await c.lock("face_options");
    expect(await c.lock("face", { response: next.make(again.options) })).toMatchObject({ open: true });
    // The old phone stops working.
    await upToPassword(b); await b.lock("pw", { password: PW });
    expect(await face(b, phone)).toMatchObject({ error: "face_failed" });
    expect(await face(b, next)).toMatchObject({ open: true });
  });
  it("can't be set up again from the start by someone who only has the sign-in", async () => {
    expect(await new Browser().lock("start", { mode: "setup" })).toMatchObject({ mode: "open", step: "app" });
  });
  it("is cleared by another owner's reset", async () => {
    process.env.ADMIN_PHONES += ",two@gmail.com=5135550101";
    const two = new Browser("two@gmail.com"); await setUp(two, new Phone());
    blob.set("admin-team|people", { v: JSON.stringify(people()), etag: "q" });
    process.env.ADMIN_OWNER_EMAIL = "two@gmail.com";
    expect(await two.to("admin", { action: "reset", email: "owner@gmail.com" })).toMatchObject({ ok: true });
    expect(await b.lock("state")).toMatchObject({ error: "signed_out" });
    expect([...blob.keys()].filter((k) => k.includes("lock/"))).toHaveLength(1);
  });
});

describe("texts", () => {
  it("only go to the number in Netlify, three in 15 minutes", async () => {
    const b = new Browser(); await b.lock("start"); await b.lock("app", { code: appCode() });
    for (let i = 0; i < 3; i++) expect(await b.lock("text_send", { phone: "5135559999" })).toMatchObject({ sent: true });
    expect(await b.lock("text_send")).toMatchObject({ error: "texts_out" });
    const old = sent[0]!.match(/code: (\d{6})/)![1];
    if (old !== textCode()) expect(await b.lock("text", { code: old })).toMatchObject({ error: "wrong_text" });
    vi.setSystemTime(Date.now() + 6 * 60_000);
    expect(await b.lock("text", { code: textCode() })).toMatchObject({ error: "wrong_text" });
  });
  it("say what's wrong when GoHighLevel can't send, and never log its words", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const b = new Browser(); await b.lock("start"); await b.lock("app", { code: appCode() });
    smsStatus = 401; expect(await b.lock("text_send")).toMatchObject({ error: "text_failed" });
    contact = null; for (let i = 0; i < 4; i++) expect(await b.lock("text_send")).toMatchObject({ error: "text_contact" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret words");
  });
  it("reads the numbers however they're typed, and stays on when one is wrong", () => {
    expect(phoneFor({ ADMIN_PHONES: "a@b.co=+1 513-555-0100; c@d.co=5135550101" }, "C@d.co")).toBe("+15135550101");
    expect(phoneFor({ ADMIN_PHONES: "a@b.co=555" }, "a@b.co")).toBe("");
    expect(lockOn({ ADMIN_PHONES: "oops" })).toBe(true); expect(lockOn({ ADMIN_PHONES: " " })).toBe(false); expect(lockOn({})).toBe(false);
  });
});

describe("what it guards", () => {
  const doors: [string, any][] = [["books", { action: "view" }], ["growth", { action: "load" }], ["growth", { action: "ask", list: "holding" }], ["admin", { action: "invite", name: "X", email: "x@y.co", role: "owner" }], ["admin", { action: "remove", email: "alex@gmail.com" }],
    ["crew", { action: "settings_save", venmo: "someone-else" }], ["crew", { action: "export", what: "tax" }], ["crew", { action: "shift_fix" }], ["crew", { action: "tax_fix" }], ["crew", { action: "week", day: "2026-01-05" }]];
  it("Books, Growth, the team list and where payments go all stay shut until it's open", async () => {
    const b = new Browser();
    for (const [fn, body] of doors) expect(await b.to(fn, body)).toMatchObject({ status: 403, error: "unlock" });
    expect(await b.to("admin", { action: "list" })).toMatchObject({ status: 200 });
  });
  it("gives out no cookie that works as a sign-in, even after signing out", async () => {
    const b = new Browser(); await setUp(b, new Phone());
    await b.lock("start");
    const kept = [b.jar.ac_step!, b.jar.ac_lock!];
    for (const v of kept) {
      const x = new Browser(); x.jar = { [SESSION_COOKIE]: v };
      expect(await x.to("admin", { action: "list" })).toMatchObject({ status: 401 });
      x.jar = { ac_admin_pre: v }; later();
      expect(await x.to("admin", { action: "verify", code: appCode() })).toMatchObject({ status: 401, error: "start_over" });
    }
    const half = new Browser(); half.jar[SESSION_COOKIE] = signToken({ email: "owner@gmail.com", sv: "1", stage: "code", exp: Date.now() + 1e6 }, SECRET);
    expect(await half.to("admin", { action: "list" })).toMatchObject({ status: 401 });
  });
  it("leaves this week open and shuts gift cards", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", GIFT_CODE_SECRET: "g".repeat(40) });
    const b = new Browser();
    expect(await b.to("crew", { action: "week" })).toMatchObject({ status: 200 });
    expect(await b.to("gift-admin", { action: "redeem", code: "x" })).toMatchObject({ status: 403, error: "quick" });
    expect(await b.to("gift-admin", { action: "void", code: "x" })).toMatchObject({ status: 403, error: "unlock" });
    for (const k of ["STRIPE_SECRET_KEY", "GIFT_CODE_SECRET"]) delete process.env[k];
  });
  it("takes no other cookie in its place, and nobody else's", async () => {
    const b = new Browser(); await setUp(b, new Phone());
    expect((await b.to("books", { action: "view" })).status).toBe(200);
    await b.lock("start");
    const open = b.jar.ac_lock!, step = b.jar.ac_step!;
    for (const v of [step, b.jar[SESSION_COOKIE]!, open.slice(0, -2) + "AA"]) { b.jar.ac_lock = v; expect(await b.to("books", { action: "view" })).toMatchObject({ error: "unlock" }); }
    const two = new Browser("two@gmail.com"); two.jar.ac_lock = open;
    expect(await two.to("books", { action: "view" })).toMatchObject({ error: "unlock" });
    expect(await two.lock("start")).toMatchObject({ error: "no_phone" });
  });
  it("tells a detailer no before anything else", async () => {
    const a = new Browser("alex@gmail.com");
    for (const fn of ["lock", "growth", "books"]) expect(await a.to(fn, { action: "load" })).toMatchObject({ status: 403, error: "owner_only" });
  });
  it("without a phone in Netlify, Books works as before and Growth stays shut", async () => {
    delete process.env.ADMIN_PHONES;
    const b = new Browser();
    expect((await b.to("books", { action: "view" })).status).toBe(200);
    expect(await b.to("growth", { action: "load" })).toMatchObject({ status: 503, error: "lock_off" });
  });
});

describe("the quick check before the day's work", () => {
  const code = async (b: Browser) => { later(); return b.lock("quick_code", { code: appCode() }); };
  const add = async (b: Browser, phone: Phone, o: any = {}) => { const r: any = await code(b); return b.lock("quick_add", { response: phone.make(r.add, o) }); };
  const look = async (b: Browser, phone: Phone, o: any = {}) => { const { options } = await b.lock("quick"); return b.lock("quick_face", { response: phone.sign(options, o) }); };
  const kris = (ua = IPHONE) => new Browser("alex@gmail.com", ua);

  it("is one look for a detailer, good for the day, for the clock, payments and gift cards", async () => {
    const b = kris(), phone = new Phone();
    for (const action of ["clock_in", "clock_out", "job_start", "pay", "pay_void", "gift_check", "gift_use", "checkout_start", "note", "anything_new"]) expect(await b.to("crew", { action })).toMatchObject({ status: 403, error: "quick" });
    for (const action of ["day", "history"]) expect((await b.to("crew", { action })).error).not.toBe("quick");
    expect(await b.lock("quick")).toMatchObject({ way: "code", here: true });
    expect(await add(b, phone)).toMatchObject({ open: true });
    expect((await b.to("crew", { action: "clock_in" })).error).toBeUndefined();
    later(11 * 60); expect((await b.to("crew", { action: "clock_out" })).error).not.toBe("quick");
    later(61); expect(await b.to("crew", { action: "clock_in" })).toMatchObject({ error: "quick" });
    expect(await b.lock("quick")).toMatchObject({ way: "face", options: { userVerification: "required" } });
    expect(await look(b, phone)).toMatchObject({ open: true });
    expect((await b.to("crew", { action: "clock_in" })).error).not.toBe("quick");
  });
  it("keeps the time of a tap made before the check", async () => {
    const b = kris(), at = Date.now(); await code(b); later(4);
    await b.to("crew", { action: "clock_in", at, id: "a".repeat(16) });
    expect((await b.to("crew", { action: "day" })).shift?.in).toBe(at);
  });
  it("never opens an owner's page, and an owner's full unlock covers it", async () => {
    Object.assign(process.env, { STRIPE_SECRET_KEY: "sk_test_x", GIFT_CODE_SECRET: "g".repeat(40) });
    const b = new Browser(), phone = new Phone(), quick = new Phone(); await setUp(b, phone);
    expect((await b.to("crew", { action: "clock_in" })).error).not.toBe("quick");
    later(31); expect(await b.to("crew", { action: "clock_out" })).toMatchObject({ error: "quick" });
    expect(await look(b, phone)).toMatchObject({ open: true }); // the phone from the full lock works for both
    expect(await b.to("books", { action: "view" })).toMatchObject({ error: "unlock" });
    expect(await b.to("crew", { action: "settings_save" })).toMatchObject({ error: "unlock" });
    expect(await b.to("gift-admin", { action: "void", code: "x" })).toMatchObject({ error: "unlock" });
    for (const v of [b.jar.ac_quick!]) { b.jar.ac_lock = b.jar.ac_step = v; expect(await b.to("books", { action: "view" })).toMatchObject({ error: "unlock" }); expect(await b.lock("face_options")).toMatchObject({ error: "start_over" }); }
    // A phone added the quick way is no good at the full lock.
    expect(await add(b, quick)).toMatchObject({ open: true });
    await upToPassword(b); await b.lock("pw", { password: PW });
    expect(await face(b, quick)).toMatchObject({ error: "face_failed" });
    for (const k of ["STRIPE_SECRET_KEY", "GIFT_CODE_SECRET"]) delete process.env[k];
  });
  it("wants a new code before it saves a phone, and that phone takes the old one's place", async () => {
    const b = kris(), old = new Phone(), next = new Phone(); await add(b, old);
    const fresh = kris(); await fresh.lock("quick");
    expect(await fresh.lock("quick_add", { response: next.make({ rp: { id: "513autoclean.com" }, challenge: "x" }) })).toMatchObject({ error: "start_over" });
    const c = appCode(1); later(1); const used = appCode();
    expect(await fresh.lock("quick_code", { code: used })).toMatchObject({ open: true });
    expect(await fresh.lock("quick_code", { code: used })).toMatchObject({ error: "wrong_code" }); void c;
    await add(fresh, next);
    expect(await look(fresh, old)).toMatchObject({ error: "face_failed" });
    expect(await look(fresh, next)).toMatchObject({ open: true });
    expect(await look(fresh, next, { flags: 0x01 })).toMatchObject({ error: "face_failed" });
    const other = new Browser(); expect(await look(other, next).catch(() => ({ error: "none" }))).toMatchObject({ error: "none" }); // nobody else's phone
  });
  it("stops a lost phone when the owner adds a new one to the full lock", async () => {
    const b = new Browser(), lost = new Phone(), next = new Phone(); await setUp(b, new Phone()); await add(b, lost);
    expect(await look(b, lost)).toMatchObject({ open: true });
    later(); await b.lock("start", { mode: "addkey" }); await b.lock("app", { code: appCode() }); await b.lock("text_send"); await b.lock("text", { code: textCode() }); await b.lock("pw", { password: PW });
    const { options } = await b.lock("face_options"); expect(await b.lock("face", { response: next.make(options) })).toMatchObject({ open: true });
    expect(await look(b, lost)).toMatchObject({ error: "face_failed" }); expect(await look(b, next)).toMatchObject({ open: true });
  });
  it("lets a computer in with a code, stops guessing, and ends at sign out", async () => {
    const b = kris(PC); expect(await b.lock("quick")).toMatchObject({ way: "code", here: false });
    const r: any = await code(b); expect(r.open).toBe(true); expect(r.add).toBeUndefined();
    await b.to("admin", { action: "logout" }); expect(b.jar.ac_quick).toBeUndefined();
    const c = kris(); for (let i = 0; i < 5; i++) await c.lock("quick_code", { code: "000000" });
    expect(await c.lock("quick_code", { code: appCode() })).toMatchObject({ error: "locked" });
  });
  it("leaves a detailer out of everything else in the lock, and isn't there until the lock is on", async () => {
    const b = kris(); await code(b);
    for (const a of ["start", "state", "text_send", "face_options"]) expect(await b.lock(a)).toMatchObject({ status: 403, error: "owner_only" });
    delete process.env.ADMIN_PHONES;
    expect((await kris().to("crew", { action: "clock_in" })).error).toBeUndefined();
  });
});
