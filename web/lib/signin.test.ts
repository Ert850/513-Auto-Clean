/**
 * Customer sign-in (docs/CUSTOMER-SIGNIN.md), end to end: the real function,
 * the real Blobs package, events written by the real booking code, and
 * stand-ins for Google Calendar and Resend. Nobody here is a real person.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { blobFetch, startBlobs } from "./blobsNetlify.js";
import { bookedEmail, bookingsFor, cleanEmail, readSignin } from "./booking/myBookings.js";
import { SEED_CATALOG } from "./catalog/seed.js";
import { fakeGoogle } from "./fake-gcal.js";
import { priceFromWire, type WireCart } from "./server-entry.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
// The settings the functions read: the built bundle's copy, so a test can switch it on.
// @ts-ignore: a built bundle, no types
import { SIGNIN } from "../../netlify/functions/_pricing.mjs";
// @ts-ignore: plain ESM Netlify function, no types
import { eventDescription } from "../../netlify/functions/send-confirmation.mjs";

const DAY = 86_400_000, MIN = 60_000;
const T0 = Date.parse("2027-03-02T17:00:00Z");
const JOBS = "jobs@example.com", KRIS = "kris-jobs@example.com";
const ANN = "ann@example.com", BEN = "ben@example.com";
const ENV: Record<string, string> = {
  SIGNIN_SECRET: "test-secret-that-is-long-enough-for-this", RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com",
  GOOGLE_BOOKED_CALENDAR_ID: JOBS, GOOGLE_OAUTH_CLIENT_ID: "x", GOOGLE_OAUTH_CLIENT_SECRET: "x", GOOGLE_OAUTH_REFRESH_TOKEN: "x", DETAILERS: "",
};
const PREVIEW = "deploy-preview-20--513-auto-clean.netlify.app";

let net: Awaited<ReturnType<typeof startBlobs>>;
let google: ReturnType<typeof fakeGoogle>;
let logs: string[] = [];

function book(email: string, startMs: number, more: { name?: string; calendar?: string; title?: string; wrap?: (d: string) => string } = {}) {
  const cart: WireCart = {
    vehicles: [{ sizeId: "medium", packageIds: ["full-interior"], addons: [{ addonId: "steam", tierId: "std" }] }],
    zip: "45220", address: { line1: "1 Secret St", city: "Cincinnati", region: "OH", zip: "45220" }, slot: startMs, kind: "booking", payInFull: false,
  };
  const name = more.name ?? "Test Person";
  const d: string = eventDescription({ contact: { name, phone: "5135550100", email }, cart, priced: priceFromWire(cart, { nowMs: T0 }), payInFull: false, kind: "booking", extras: { notes: "gate code 9" } });
  return google.add(more.calendar ?? JOBS, { summary: more.title ?? `Full Interior, ${name}`, description: more.wrap ? more.wrap(d) : d, location: "1 Secret St", startMs, endMs: startMs + 3 * 3_600_000 });
}

const post = (body: unknown, o: Record<string, unknown> = {}) => {
  const host = (o.host as string) ?? "513autoclean.com";
  return net.callFunction("my-bookings", { body, ...o, headers: { origin: `https://${host}`, ...(o.headers as object) } });
};
const list = (cookie = "", o = {}) => net.callFunction("my-bookings", { method: "GET", headers: { cookie }, ...o });
const ask = (email: string, o = {}) => post({ action: "link", email }, o);
const mailTo = (email: string) => google.emails.filter((m) => m.to[0] === email);
const tokenIn = (m: { html: string }) => /\/my-bookings#t=([A-Za-z0-9_.-]+)"/.exec(m.html)![1]!;
const lastToken = (email: string) => tokenIn(mailTo(email).at(-1)!);
const headersOf = (r: { headers: Headers }) => { const out: string[] = []; r.headers.forEach((v, k) => out.push(`${k}: ${v}`)); return out; };
const cookieFrom = (r: { headers: Headers }) => r.headers.get("set-cookie")!.split(";")[0]!;
async function signIn(email: string) {
  await ask(email);
  const r = await post({ action: "open", token: lastToken(email) });
  expect(r.status).toBe(200);
  return cookieFrom(r);
}

beforeAll(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); });
beforeEach(async () => {
  await net?.stop();
  net = await startBlobs();
  google = fakeGoogle();
  google.cal(JOBS);
  google.install();
  const googleFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string | URL | Request, init?: RequestInit) =>
    String(url instanceof Request ? url.url : url).startsWith(net.url) ? blobFetch(url, init) : googleFetch(url as string, init));
  SIGNIN.enabled = true;
  vi.stubEnv("SIGNIN_SECRET", ENV["SIGNIN_SECRET"]!);
  vi.stubEnv("DETAILERS", "");
  resetRateLimits();
  logs = [];
  for (const m of ["log", "error", "warn"] as const) vi.spyOn(console, m).mockImplementation((...a) => { logs.push(a.join(" ")); });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
});
afterAll(async () => {
  SIGNIN.enabled = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await net.stop();
});

describe("switched off", () => {
  it("answers 404 to everything and reads nothing", async () => {
    SIGNIN.enabled = false;
    book(ANN, T0 + DAY);
    for (const r of [await ask(ANN), await list(), await post({ action: "open", token: "x" })]) expect(r.status).toBe(404);
    expect(google.calls).toHaveLength(0);
  });
  it("stays off without a long enough secret", async () => {
    vi.stubEnv("SIGNIN_SECRET", "short");
    expect((await ask(ANN)).status).toBe(404);
  });
  it("refuses a setting that isn't a whole number", () => {
    expect(() => readSignin({ ...SIGNIN, linkMinutes: 0 })).toThrow(/linkMinutes/);
    expect(() => readSignin({ ...SIGNIN, enabled: "yes" })).toThrow(/enabled/);
  });
});

describe("the link", () => {
  it("signs the customer in, with a locked-down cookie", async () => {
    book(ANN, T0 + DAY);
    expect((await list()).status).toBe(401);
    await ask(" Ann@Example.com ");
    const m = mailTo(ANN)[0]!;
    expect(m.html + m.subject).not.toContain("\u2014");
    const r = await post({ action: "open", token: tokenIn(m) });
    expect(r.headers.get("set-cookie")).toMatch(/^__Host-ac-signin=[\w.-]+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict$/);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const seen = JSON.parse((await list(cookieFrom(r))).body);
    expect(seen.email).toBe(ANN);
    expect(seen.upcoming).toHaveLength(1);
  });

  it("expires", async () => {
    book(ANN, T0 + DAY);
    await ask(ANN);
    vi.setSystemTime(T0 + SIGNIN.linkMinutes * MIN);
    expect((await post({ action: "open", token: lastToken(ANN) })).status).toBe(400);
    await ask(ANN);
    vi.setSystemTime(T0 + 2 * SIGNIN.linkMinutes * MIN - 1);
    expect((await post({ action: "open", token: lastToken(ANN) })).status).toBe(200);
  });

  it("works once, and only for one of several tries at the same moment", async () => {
    book(ANN, T0 + DAY);
    await ask(ANN);
    const token = lastToken(ANN);
    const all = await Promise.all([1, 2, 3, 4].map(() => post({ action: "open", token })));
    expect(all.map((r) => r.status).sort()).toEqual([200, 400, 400, 400]);
    const again = await post({ action: "open", token });
    expect(again.status).toBe(400);
    expect(again.headers.get("set-cookie")).toBeNull();
  });

  it("is refused when any part of it is changed, or signed with another secret", async () => {
    book(ANN, T0 + DAY);
    await ask(ANN);
    const token = lastToken(ANN);
    const [id, exp, sig] = token.split(".") as [string, string, string];
    const flip = (s: string) => (s[0] === "A" ? "B" : "A") + s.slice(1);
    for (const bad of [`${flip(id)}.${exp}.${sig}`, `${id}.${Number(exp) + DAY}.${sig}`, `${id}.${exp}.${flip(sig)}`, `${id}.${exp}`, "", null, {}, `../${token}`]) {
      expect((await post({ action: "open", token: bad })).status, String(bad)).toBe(400);
    }
    vi.stubEnv("SIGNIN_SECRET", "another-secret-that-is-also-long-enough");
    expect((await post({ action: "open", token })).status).toBe(400);
    vi.stubEnv("SIGNIN_SECRET", ENV["SIGNIN_SECRET"]!);
    expect((await post({ action: "open", token })).status, "still good unchanged").toBe(200);
  });

  it("can't be used as a session, nor a session as a link", async () => {
    book(ANN, T0 + DAY);
    await ask(ANN);
    expect((await list(`__Host-ac-signin=${lastToken(ANN)}`)).status).toBe(401);
    const cookie = await signIn(ANN);
    expect((await post({ action: "open", token: cookie.split("=")[1] })).status).toBe(400);
  });

  it("from a preview doesn't work on the live site", async () => {
    book(ANN, T0 + DAY);
    await ask(ANN, { host: PREVIEW });
    expect(mailTo(ANN)[0]!.html).toContain(`https://${PREVIEW}/my-bookings#t=`);
    const token = lastToken(ANN);
    expect((await post({ action: "open", token })).status).toBe(400);
    expect((await post({ action: "open", token }, { host: PREVIEW })).status).toBe(200);
  });
});

describe("whose bookings", () => {
  it("shows only the signed-in customer's, whatever the request says", async () => {
    book(ANN, T0 + 2 * DAY);
    book(ANN, T0 - 40 * DAY);
    book(BEN, T0 + 3 * DAY);
    book(`x${ANN}`, T0 + 4 * DAY);
    book("ann@example.com.au", T0 + 5 * DAY);
    const cookie = await signIn(ANN);
    const r = await list(cookie, { path: `/api/my-bookings?email=${BEN}` });
    const seen = JSON.parse(r.body);
    expect(seen.upcoming.map((b: { startMs: number }) => b.startMs)).toEqual([T0 + 2 * DAY]);
    expect(seen.past.map((b: { startMs: number }) => b.startMs)).toEqual([T0 - 40 * DAY]);
    expect(r.body).not.toContain(BEN);
  });

  it("sends nothing the confirmation email didn't", async () => {
    book(ANN, T0 + DAY);
    const r = await list(await signIn(ANN));
    for (const secret of ["Secret St", "5135550100", "Test Person", "gate code", "Cincinnati"]) expect(r.body).not.toContain(secret);
    const b = JSON.parse(r.body).upcoming[0];
    expect(b.vehicles[0].packages).toEqual(["Full Interior"]);
    expect(b.vehicles[0].extras).toHaveLength(1);
    expect(b.total).toMatch(/^\$\d/);
    expect(b.again).toEqual({ vs: [{ z: "medium", i: "interior", p: ["full-interior"], a: [["steam", "std"]] }], gone: false, promo: false });
  });

  it("reads every package back, alone and with the other side", () => {
    const ids = SEED_CATALOG.packages.filter((p) => !p.comingSoon);
    for (const one of ids) {
      for (const other of [null, ...ids.filter((p) => p.category !== one.category)]) {
        const names = [one.name, ...(other ? [other.name] : [])];
        const e = book(ANN, T0 - 40 * DAY, { wrap: (d) => d.replace("  Full Interior\n", `  ${names.join(" + ")}\n`) });
        const b = bookingsFor([e], ANN, { nowMs: T0 }).past[0]!;
        expect(b.vehicles[0]!.packages).toEqual(names);
        expect(b.again.vs[0]!.p).toEqual([one.id, ...(other ? [other.id] : [])]);
        expect(b.again.gone).toBe(false);
      }
    }
  });

  it("says when something can't be booked again, or had a code, without repeating the line", () => {
    const again = (wrap: (d: string) => string) => bookingsFor([book(ANN, T0 - 40 * DAY, { wrap })], ANN, { nowMs: T0 }).past[0]!.again;
    const noPackage = again((d) => d.replace("  Full Interior\n", "  Old Package\n"));
    expect(noPackage).toEqual({ vs: [{ z: "medium", a: [["steam", "std"]] }], gone: true, promo: false });
    const typed = again((d) => d.replace(/\n {2}\+ .*/, "\n  + gate code 9"));
    expect(typed).toEqual({ vs: [{ z: "medium", i: "interior", p: ["full-interior"] }], gone: true, promo: false });
    expect(JSON.stringify([noPackage, typed])).not.toMatch(/Old Package|gate code/);
    expect(again((d) => d.replace("  TOTAL:", "  Some code: -$20\n  TOTAL:")).promo).toBe(true);
    expect(again((d) => d.replace("  TOTAL:", "  Interior + exterior discount: -$20\n  Vehicle 2, 10% off: -$9\n  TOTAL:")).promo, "automatic ones").toBe(false);
  });

  it("isn't fooled by a name typed to look like a booking line", () => {
    const e = book(BEN, T0 + DAY, { name: `Ben\nWHO  Ann  5135550101  ${ANN}` });
    expect(bookingsFor([e], ANN, { nowMs: T0 }).upcoming).toHaveLength(0);
    expect(bookedEmail({ description: `WHO  ${ANN}  5135550100` })).toBe("");
  });

  it("reads an event edited by hand in Google Calendar, and leaves out what isn't a booking", () => {
    const html = (d: string) => d.replace(/ann@example\.com/, '<a href="mailto:ann@example.com">ann@example.com</a>').replace(/\n/g, "<br>").replace(/ {2}/g, " &nbsp;");
    const edited = book(ANN, T0 + DAY, { wrap: (d) => d.replace(/ann@example\.com/, '<a href="mailto:ann@example.com">ann@example.com</a>').replace(/\n/g, "<br>") });
    const events = [edited, book(ANN, T0 + 2 * DAY, { title: "CANCELLED: Full Interior" }), book(ANN, T0 + 3 * DAY, { title: "DNS Full Interior" })];
    const got = bookingsFor(events, ANN, { nowMs: T0 }).upcoming;
    expect(got).toHaveLength(1);
    expect(got[0]!.vehicles[0]!.packages).toEqual(["Full Interior"]);
    const spaced = book(ANN, T0 + DAY, { wrap: html });
    expect(bookingsFor([spaced], ANN, { nowMs: T0 }).upcoming[0]!.vehicles[0]!.packages).toEqual(["Full Interior"]);
  });

  it("says a short-notice time is only requested", () => {
    const e = book(ANN, T0 + DAY, { title: "SHORT NOTICE, accept or decline: Full Interior, Test Person" });
    expect(bookingsFor([e], ANN, { nowMs: T0 }).upcoming[0]!.requested).toBe(true);
  });

  it("never shows part of the list when a calendar can't be read", async () => {
    book(ANN, T0 + DAY);
    const cookie = await signIn(ANN);
    google.cal(JOBS).failList = true;
    const r = await list(cookie);
    expect(r.status).toBe(503);
    expect(r.body).not.toContain("upcoming");
  });

  it("ends the session on the server, not only in the browser", async () => {
    book(ANN, T0 + DAY);
    const cookie = await signIn(ANN);
    const other = await signIn(ANN);
    const out = await post({ action: "out" }, { headers: { cookie } });
    expect(out.headers.get("set-cookie")).toMatch(/^__Host-ac-signin=; .*Max-Age=0/);
    expect((await list(cookie)).status).toBe(401);
    expect((await list(other)).status, "another device stays signed in").toBe(200);
    vi.setSystemTime(T0 + SIGNIN.sessionDays * DAY + MIN);
    expect((await list(other)).status, "expired").toBe(401);
  });
});

describe("no telling who is a customer, and limits", () => {
  it("answers the same for a customer and a stranger, before looking either up", async () => {
    book(ANN, T0 + DAY);
    const work: Promise<unknown>[] = [];
    const how = { waitUntil: (p: Promise<unknown>) => { work.push(p); } };
    // The calendar never answers until after both replies: the reply can't be waiting on it.
    google.cal(JOBS).delayMs = 300;
    const known = await ask(ANN, how), stranger = await ask("nobody@example.com", how);
    expect(google.emails).toHaveLength(0);
    expect([known.status, known.body, headersOf(known)]).toEqual([stranger.status, stranger.body, headersOf(stranger)]);
    await Promise.all(work);
    expect(google.emails.map((m) => m.to[0])).toEqual([ANN]);
  });

  it("stops at the limit for one address, without saying so", async () => {
    book(ANN, T0 + DAY);
    for (let i = 0; i < SIGNIN.perEmailPerDay + 2; i++) expect((await ask(ANN, { ip: `203.0.113.${i + 10}` })).body).toBe('{"ok":true}');
    expect(mailTo(ANN)).toHaveLength(SIGNIN.perEmailPerDay);
    vi.setSystemTime(T0 + DAY);
    await ask(ANN);
    expect(mailTo(ANN), "again the next day").toHaveLength(SIGNIN.perEmailPerDay + 1);
  });

  it("stops one connection, even all at once, the same for any address", async () => {
    const all = await Promise.all(Array.from({ length: SIGNIN.perIpPerDay + 3 }, (_, i) => ask(`p${i}@example.com`)));
    expect(all.filter((r) => r.status === 200)).toHaveLength(SIGNIN.perIpPerDay);
    book(ANN, T0 + DAY);
    expect((await ask(ANN)).status).toBe(429);
    expect((await ask(ANN, { ip: "203.0.113.99" })).status).toBe(200);
  });

  it("stops the whole site at its daily limit", async () => {
    const was = SIGNIN.perDay;
    SIGNIN.perDay = 2;
    try {
      const got = [];
      for (let i = 0; i < 3; i++) got.push((await ask(`p${i}@example.com`, { ip: `203.0.113.${i + 10}` })).status);
      expect(got).toEqual([200, 200, 503]);
    } finally { SIGNIN.perDay = was; }
  });

  it("refuses a POST from another site, or one that doesn't say", async () => {
    book(ANN, T0 + DAY);
    for (const origin of ["https://evil.example", "null", ""]) expect((await ask(ANN, { headers: { origin } })).status).toBe(403);
    expect(google.emails).toHaveLength(0);
  });

  it("logs outcomes, never who", async () => {
    book(ANN, T0 + DAY);
    google.refuseMailTo.add(ANN);
    await ask(ANN);
    google.refuseMailTo.clear();
    await list(await signIn(ANN));
    await ask("nobody@example.com");
    const text = logs.join("\n");
    for (const s of ["link=failed", "link=sent", "link=unknown", "open=ok", "list=ok"]) expect(text).toContain(`[signin] ${s}`);
    expect(text).not.toMatch(/@example|Test Person|5135550100/);
    expect(text).not.toContain(lastToken(ANN));
  });

  it("reads only a real address", () => {
    expect(cleanEmail(" A@B.co ")).toBe("a@b.co");
    for (const bad of ["", "a@b", "a b@c.co", '"<x>"@c.co', null, ["a@b.co"], "a@b.co, c@d.co", "a@b.co\nBcc: c@d.co"]) {
      expect(cleanEmail(bad), String(bad)).toBe("");
    }
  });
});

it("reads every detailer's bookings", async () => {
  const crew = JSON.stringify([{ name: "Kris", does: "interior", availability: "kris-open@example.com", bookings: KRIS }]);
  vi.stubEnv("DETAILERS", crew);
  book(ANN, T0 + DAY, { calendar: KRIS });
  const seen = JSON.parse((await list(await signIn(ANN))).body);
  expect(seen.upcoming).toHaveLength(1);
});
