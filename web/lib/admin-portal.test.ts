/**
 * The team portal (netlify/functions/admin.mjs, _admin.mjs). Google's token
 * check, the Blobs store and Resend are stand-ins: nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import {
  checkTotp, newTotpSecret, readToken, seal, signToken, totpAt, unseal, withOwner,
} from "../../netlify/functions/_admin.mjs";

const blob = new Map<string, string>();
let tag = 0; const tags = new Map<string, string>();
vi.mock("@netlify/blobs", () => ({
  connectLambda: () => {},
  getStore: () => ({
    get: async (k: string) => (blob.has(k) ? JSON.parse(blob.get(k)!) : null),
    getWithMetadata: async (k: string) => (blob.has(k) ? { data: JSON.parse(blob.get(k)!), etag: tags.get(k) || "" } : null),
    setJSON: async (k: string, v: unknown, o: any = {}) => {
      if ((o.onlyIfNew && blob.has(k)) || (o.onlyIfMatch !== undefined && o.onlyIfMatch !== (tags.get(k) || ""))) return { modified: false };
      blob.set(k, JSON.stringify(v)); tags.set(k, String(++tag)); return { modified: true };
    }, delete: async (k: string) => { blob.delete(k); },
  }),
}));

const SECRET = "x".repeat(40);
const OWNER = "owner@gmail.com";

describe("authenticator codes", () => {
  // RFC 6238 appendix B, SHA-1: the 8-digit values' last 6 digits.
  const RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
  it("matches the RFC test values", () => {
    expect(totpAt(RFC, 59)).toBe("287082");
    expect(totpAt(RFC, 1111111109)).toBe("081804");
    expect(totpAt(RFC, 1234567890)).toBe("005924");
    expect(totpAt(RFC, 2000000000)).toBe("279037");
  });
  it("takes one step of clock drift either way, not two", () => {
    const now = 1_700_000_000_000;
    const s = newTotpSecret();
    expect(checkTotp(s, totpAt(s, now / 1000 - 30), now)).toBe(true);
    expect(checkTotp(s, totpAt(s, now / 1000 + 30), now)).toBe(true);
    expect(checkTotp(s, totpAt(s, now / 1000 - 90), now)).toBe(false);
    expect(checkTotp(s, "12345", now)).toBe(false);
  });
});

describe("cookies and stored secrets", () => {
  it("refuses a changed, expired or wrongly signed token", () => {
    const t = signToken({ email: "a@b.co", exp: Date.now() + 1000 }, SECRET);
    expect(readToken(t, SECRET)?.email).toBe("a@b.co");
    expect(readToken(t, "y".repeat(40))).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ email: "owner@gmail.com", exp: Date.now() + 1e9 })).toString("base64url");
    expect(readToken(`${forged}.${sig}`, SECRET)).toBeNull();
    expect(readToken(`${body}.`, SECRET)).toBeNull();
    expect(readToken(signToken({ email: "a@b.co", exp: Date.now() - 1 }, SECRET), SECRET)).toBeNull();
  });
  it("seals the authenticator secret so only the session secret opens it", () => {
    const sealed = seal("ABC", SECRET);
    expect(sealed).not.toContain("ABC");
    expect(unseal(sealed, SECRET)).toBe("ABC");
    expect(unseal(sealed, "z".repeat(40))).toBeNull();
  });
  it("always keeps the owner on the list as owner", () => {
    const l = withOwner({ [OWNER]: { name: "E", role: "detailer" } }, " Owner@Gmail.com ");
    expect(l[OWNER].role).toBe("owner");
  });
});

describe("sign-in and the team list", () => {
  let handler: (e: unknown) => Promise<any>;
  let google: Record<string, { email: string; name: string }>;
  let mails: { to: string; html: string }[];

  beforeEach(async () => {
    blob.clear();
    resetRateLimits();
    process.env.GOOGLE_CLIENT_ID = "client-1";
    process.env.ADMIN_SESSION_SECRET = SECRET;
    process.env.ADMIN_OWNER_EMAIL = OWNER;
    process.env.RESEND_API_KEY = "re_test";
    process.env.URL = "https://www.513autoclean.com";
    google = { owner: { email: OWNER, name: "Elijah T" }, kris: { email: "kris@gmail.com", name: "Kris" }, stranger: { email: "x@gmail.com", name: "X" } };
    mails = [];
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
      if (url.startsWith("https://oauth2.googleapis.com/tokeninfo")) {
        const who = google[new URL(url).searchParams.get("id_token")!];
        if (!who) return new Response("{}", { status: 400 });
        return new Response(JSON.stringify({ aud: "client-1", iss: "https://accounts.google.com", exp: String(Date.now() / 1000 + 600), email_verified: "true", ...who }));
      }
      if (url === "https://api.resend.com/emails") {
        const b = JSON.parse(init.body);
        mails.push({ to: b.to[0], html: b.html });
        return new Response("{}");
      }
      throw new Error("unexpected fetch " + url);
    });
    ({ handle: handler } = await import("../../netlify/functions/admin.mjs"));
  });
  afterEach(() => vi.unstubAllGlobals());

  // A tiny browser: keeps cookies between requests.
  function browser() {
    const jar: Record<string, string> = {};
    return async (body: unknown) => {
      const res = await handler({
        httpMethod: "POST",
        headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), "x-nf-client-connection-ip": "1.2.3.4" },
        body: JSON.stringify(body),
      });
      for (const c of res.multiValueHeaders?.["Set-Cookie"] ?? []) {
        const [kv, ...rest] = c.split(";");
        const [k, v] = kv.split("=");
        if (rest.join(";").includes("Max-Age=0")) delete jar[k]; else jar[k] = v;
      }
      return { status: res.statusCode, ...JSON.parse(res.body) };
    };
  }

  const secretFrom = (r: any) => new URL(r.uri.replace("otpauth://", "https://")).searchParams.get("secret")!;

  async function signUp(b: ReturnType<typeof browser>, who: string) {
    const g = await b({ action: "google", credential: who });
    expect(g.step).toBe("enroll");
    const s = secretFrom(g);
    const v = await b({ action: "verify", code: totpAt(s, Date.now() / 1000) });
    expect(v.ok).toBe(true);
    return s;
  }

  it("is off until Netlify has its settings", async () => {
    delete process.env.ADMIN_SESSION_SECRET;
    expect((await browser()({ action: "me" })).status).toBe(503);
  });

  it("lets the owner set up, add a detailer, and the detailer sign in", async () => {
    const owner = browser();
    expect((await owner({ action: "me" })).status).toBe(401);
    await signUp(owner, "owner");
    expect((await owner({ action: "me" })).me).toMatchObject({ email: OWNER, role: "owner", name: "Elijah T" });

    const add = await owner({ action: "invite", name: "Kris", email: "Kris@Gmail.com", role: "detailer" });
    expect(add).toMatchObject({ ok: true, emailed: true });
    expect(mails[0].to).toBe("kris@gmail.com");
    expect(mails[0].html).toContain("https://www.513autoclean.com/admin");
    expect(mails[0].html).toMatch(/Microsoft Authenticator.*Duo Mobile/);
    expect((await owner({ action: "invite", name: "Kris", email: "kris@gmail.com", role: "detailer" })).error).toBe("already_on_list");

    const kris = browser();
    await signUp(kris, "kris");
    expect((await kris({ action: "me" })).me.role).toBe("detailer");
    expect((await kris({ action: "list" })).error).toBe("owner_only");
    expect((await kris({ action: "invite", name: "Y", email: "y@gmail.com", role: "owner" })).error).toBe("owner_only");
    expect((await owner({ action: "list" })).people.find((p: any) => p.email === "kris@gmail.com").status).toBe("active");
  });

  it("turns away anyone not on the list", async () => {
    expect((await browser()({ action: "google", credential: "stranger" })).error).toBe("not_on_list");
    expect((await browser()({ action: "google", credential: "forged" })).error).toBe("google_failed");
  });

  it("needs the code: Google alone gives no session", async () => {
    const b = browser();
    await signUp(b, "owner");
    const again = browser();
    expect((await again({ action: "google", credential: "owner" })).step).toBe("code");
    expect((await again({ action: "me" })).status).toBe(401);
    expect((await again({ action: "verify", code: "000000" })).error).toBe("wrong_code");
  });

  it("locks the code step after five wrong codes", async () => {
    const s = await signUp(browser(), "owner");
    const b = browser();
    await b({ action: "google", credential: "owner" });
    for (let i = 0; i < 4; i++) expect((await b({ action: "verify", code: "000000" })).error).toBe("wrong_code");
    expect((await b({ action: "verify", code: "000000" })).error).toBe("locked");
    expect((await b({ action: "verify", code: totpAt(s, Date.now() / 1000) })).error).toBe("locked");
  });

  it("signs a removed or reset person out at once, and never the owner", async () => {
    const owner = browser();
    await signUp(owner, "owner");
    await owner({ action: "invite", name: "Kris", email: "kris@gmail.com", role: "detailer" });
    const kris = browser();
    await signUp(kris, "kris");
    await owner({ action: "reset", email: "kris@gmail.com" });
    expect((await kris({ action: "me" })).status).toBe(401);
    expect((await kris({ action: "google", credential: "kris" })).step).toBe("enroll");
    await owner({ action: "remove", email: "kris@gmail.com" });
    expect((await kris({ action: "google", credential: "kris" })).error).toBe("not_on_list");
    expect((await owner({ action: "remove", email: OWNER })).error).toBe("owner_fixed");
  });

  it("doesn't bring someone back who's removed while another person is signing in", async () => {
    const owner = browser(); await signUp(owner, "owner");
    for (const n of ["kris", "sam"]) await owner({ action: "invite", name: n, email: `${n}@gmail.com`, role: "detailer" });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (u: any, i: any) => { if (String(u).includes("tokeninfo")) { vi.stubGlobal("fetch", real); await owner({ action: "remove", email: "sam@gmail.com" }); } return real(u, i); });
    expect((await browser()({ action: "google", credential: "kris" })).step).toBe("enroll");
    expect((await owner({ action: "list" })).people.map((x: any) => x.email)).not.toContain("sam@gmail.com");
  });

  it("says when the invite email couldn't go, and still adds the person", async () => {
    const owner = browser();
    await signUp(owner, "owner");
    delete process.env.RESEND_API_KEY;
    expect(await owner({ action: "invite", name: "Kris", email: "kris@gmail.com", role: "detailer" })).toMatchObject({ ok: true, emailed: false });
    expect((await owner({ action: "list" })).people).toHaveLength(2);
  });

  it("doesn't let a cookie from before a code reset back in once the code is set up again", async () => {
    const owner = browser(); await signUp(owner, "owner");
    await owner({ action: "invite", name: "Kris", email: "kris@gmail.com", role: "detailer" });
    const lostPhone = browser(); await signUp(lostPhone, "kris");
    expect((await lostPhone({ action: "me" })).status).toBe(200);
    await owner({ action: "reset", email: "kris@gmail.com" });
    const newPhone = browser(); await signUp(newPhone, "kris");
    expect((await newPhone({ action: "me" })).status).toBe(200);
    expect((await lostPhone({ action: "me" })).status).toBe(401);
  });
  it("sets both cookies through the real web address, and refuses another site", async () => {
    const { default: serve } = await import("../../netlify/functions/admin.mjs");
    const post = (h = {}) => serve(new Request("https://www.513autoclean.com/api/admin", { method: "POST", headers: h, body: JSON.stringify({ action: "logout" }) }), {});
    expect((await post()).headers.getSetCookie()).toHaveLength(3); // the sign-in, the owner's lock and the quick check
    expect((await post({ "sec-fetch-site": "cross-site" })).status).toBe(403);
  });
});
