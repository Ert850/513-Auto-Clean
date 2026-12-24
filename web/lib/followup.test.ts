/**
 * The unfinished-booking email to the customer (owner, December 21), end to
 * end: the real functions, the real Blobs package, a stand-in for Resend.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { blobFetch, startBlobs } from "./blobsNetlify.js";
import { FOLLOWUP, finishLink, greetingName, readFollowup } from "./booking/followup.js";
import { QUOTE_VERSION, decodeQuote, quoteUrl } from "./booking/quoteLink.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";

const ENV: Record<string, string> = {
  FOLLOWUP_SECRET: "test", MAIL_POSTAL_ADDRESS: "PO Box 1, Cincinnati, OH 45201", RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com",
};
const PREVIEW = "deploy-preview-20--513-auto-clean.netlify.app";
const MIN = 60_000;
const T0 = Date.parse("2027-01-12T15:00:00Z");

type Mail = { to: string[]; subject: string; html: string; text?: string; id: string };
let net: Awaited<ReturnType<typeof startBlobs>>;
let mails: Mail[] = [];
let resendUp = true;
const toCustomers = () => mails.filter((m) => m.to[0] !== "owner@example.com");
const toOwner = () => mails.filter((m) => m.to[0] === "owner@example.com");

const link = (more = {}) => quoteUrl({ v: QUOTE_VERSION, ts: Math.floor(Date.now() / 1000), vs: [{ z: "small", i: "interior", p: ["full-interior"] }], ...more }, "https://513autoclean.com/");
const leave = (email: string, more: Record<string, unknown> = {}, how = {}) => {
  resetRateLimits();
  return net.callFunction("cart-capture", { body: { contact: { name: "Sarah K", email }, resume: link(), ...more }, ...how }).then((r) => JSON.parse(r.body));
};
const at = (ms: number) => vi.setSystemTime(T0 + ms);
const run = (how = {}) => net.callFunction("cart-followup", how);

beforeAll(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); });
beforeEach(async () => {
  await net?.stop();
  net = await startBlobs();
  mails = [];
  resendUp = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    if (u.startsWith(net.url)) return blobFetch(url, init);
    if (u.startsWith("https://api.resend.com/")) {
      if (!resendUp) return new Response("down", { status: 500 });
      mails.push({ ...JSON.parse(String(init?.body)), id: new Headers(init?.headers).get("Idempotency-Key") ?? "" });
      return new Response("{}", { status: 200 });
    }
    throw new Error(`no network in tests: ${u}`);
  });
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await net.stop();
});

describe("the unfinished-booking email, through the real store", () => {
  it("goes once, after the wait, and the unsubscribe link works", async () => {
    expect((await leave("s@example.com")).followup).toBe("queued");
    at(FOLLOWUP.delayMinutes * MIN - 1);
    await run();
    expect(toCustomers()).toHaveLength(0);
    at(FOLLOWUP.delayMinutes * MIN);
    await run();
    await run();
    expect(toCustomers()).toHaveLength(1);
    const m = toCustomers()[0]!;
    expect(m.subject).toBe("Sarah, still want your car detailed?");
    expect(m.text).toContain("a Full Interior");
    expect(m.text).toContain(ENV["MAIL_POSTAL_ADDRESS"]);
    expect(m.text + m.html + m.subject).not.toContain("\u2014");
    expect((await leave("S@Example.com ")).followup, "one per address").toBe("recently_sent");

    const unsub = new URL(/https:\S+email-optout\?k=[a-f0-9]{40}/.exec(m.text!)![0]);
    const path = unsub.pathname + unsub.search;
    const seen = await net.callFunction("email-optout", { method: "GET", path });
    expect(seen.status).toBe(200);
    expect(seen.body).toContain('<form method="post"');
    at((FOLLOWUP.quietDays + 1) * 1440 * MIN);
    expect((await leave("s@example.com")).followup, "opening the link alone changes nothing").toBe("queued");
    expect((await net.callFunction("email-optout", { method: "POST", path })).status).toBe(200);
    expect((await leave("s@example.com")).followup).toBe("opted_out");
    at((FOLLOWUP.quietDays + 2) * 1440 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(1);
  });

  it("refuses an unsubscribe key it never sent", async () => {
    expect((await net.callFunction("email-optout", { method: "POST", path: `/api/email-optout?k=${"a".repeat(40)}` })).status).toBe(400);
  });

  it("two runs at once send one email, and a failed send is tried again under the same id", async () => {
    await leave("s@example.com");
    at(6 * MIN);
    resendUp = false;
    await run();
    expect(toCustomers()).toHaveLength(0);
    resendUp = true;
    at(8 * MIN);
    await Promise.all([run(), run(), run()]);
    expect(toCustomers()).toHaveLength(1);
    expect(toCustomers()[0]!.id).toMatch(/^cart-followup\/[a-f0-9]{40}\/\d+$/);
  });

  it("waits while they are back in the form, and starts over when they leave again", async () => {
    await leave("s@example.com");
    at(3 * MIN);
    await net.callFunction("cart-capture", { body: { contact: { email: "s@example.com" }, reopened: true } });
    at(20 * MIN);
    await run();
    expect(toCustomers(), "still booking").toHaveLength(0);
    await net.callFunction("cart-capture", { body: { contact: { email: "s@example.com" }, again: true } });
    at(24 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(0);
    at(25 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(1);
    expect(toOwner(), "Elijah hears once").toHaveLength(1);
  });

  it("quick opens and closes never use up the limit of the capture itself (review of PR 20)", async () => {
    await leave("s@example.com");
    const say = (more: Record<string, unknown>) => net.callFunction("cart-capture", { body: { contact: { email: "s@example.com" }, ...more } });
    for (let i = 0; i < 5; i++) {
      expect((await say({ reopened: true })).status).toBe(200);
      expect((await say({ again: true })).status).toBe(200);
    }
    at(5 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(1);
    resetRateLimits();
    for (let i = 0; i < 4; i++) await say({ name: "x" });
    expect((await say({})).status, "a real capture is still limited").toBe(429);
  });

  it("drops an email that is too late to make sense", async () => {
    await leave("s@example.com");
    at((FOLLOWUP.delayMinutes + FOLLOWUP.expireMinutes) * MIN + 1);
    await run();
    at(1);
    await run();
    at(10 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(0);
  });

  it("nothing goes to anyone who booked, before or after they leave", async () => {
    await leave("s@example.com");
    const { markBooked } = await import(`../../netlify/functions/${"_followup"}.mjs`);
    await markBooked(net.lambdaEvent(), "S@example.com");
    at(10 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(0);
    expect((await leave("s@example.com")).followup, "starting a second vehicle").toBe("booked");
    expect((await leave("new@example.com", { noEmail: true })).followup, "the form says they booked").toBe("not_wanted");
  });

  it("a preview never touches the live queue", async () => {
    expect((await leave("s@example.com", {}, { host: PREVIEW })).followup).toBe("queued");
    at(6 * MIN);
    await run();
    expect(toCustomers(), "the live run doesn't see it").toHaveLength(0);
    await run({ host: PREVIEW });
    expect(toCustomers(), "Run now on the preview does").toHaveLength(1);
    expect(toCustomers()[0]!.text).toContain(`https://${PREVIEW}/book`);
  });

  it("is off, and still tells Elijah, until its settings are there", async () => {
    vi.stubEnv("MAIL_POSTAL_ADDRESS", "");
    expect((await leave("s@example.com")).followup).toBe("off");
    vi.stubEnv("MAIL_POSTAL_ADDRESS", ENV["MAIL_POSTAL_ADDRESS"]!);
    expect(toOwner()).toHaveLength(1);
  });
});

describe("a stranger filling in someone else's address", () => {
  it("can't put their own words or link in the email", async () => {
    const evil = "https://evil.example/pay";
    await leave("victim@example.com", {
      contact: { name: `evil.example/win ${evil}`, email: "victim@example.com" }, picked: `free car at ${evil}`, summary: evil,
      resume: link({ nt: evil, ad: [evil, "x", "OH", "45202"], ct: [evil, "5135551212", "a@b.co"], vs: [{ z: "small", p: ["full-interior", evil], l: evil }] }),
    });
    await leave("other@example.com", { resume: `${evil}#q=abc` }, { ip: "203.0.113.2" });
    at(6 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(2);
    for (const m of toCustomers()) {
      expect(m.subject + m.html + m.text).not.toContain("evil");
      const q = /#q=([\w-]+)/.exec(m.text!)?.[1];
      if (q) expect(Buffer.from(q, "base64url").toString()).not.toMatch(/evil|5135551212|45202/);
    }
    expect(toCustomers().find((m) => m.to[0] === "victim@example.com")!.subject).toBe("Still want your car detailed?");
  });

  it("is held to a few a day from one connection, and to the site's daily limit", async () => {
    const got = [];
    for (let i = 0; i <= FOLLOWUP.perIpPerDay; i++) got.push((await leave(`v${i}@example.com`)).followup);
    expect(got.filter((x) => x === "queued")).toHaveLength(FOLLOWUP.perIpPerDay);
    expect(got.at(-1)).toBe("limited");
    for (let i = 0; i < FOLLOWUP.perDay; i++) await leave(`w${i}@example.com`, {}, { ip: `198.51.100.${i}` });
    at(6 * MIN);
    await run();
    expect(toCustomers()).toHaveLength(FOLLOWUP.perDay);
    // It sends a whole day's worth, about 5 to 10 seconds on a busy computer: slow, not stuck.
  }, 60_000);

  it("greets one plain word or nobody", () => {
    expect(["Sarah K", "Zoë", "O'Neil", "Anne-Marie"].map(greetingName)).toEqual(["Sarah", "Zoë", "O'Neil", "Anne-Marie"]);
    expect(["evil.example", "www", "http://x", "<b>", "$500", "a".repeat(21), "", null].map(greetingName)).toEqual(["", "www", "", "", "", "", "", ""]);
  });
});

describe("the finish link", () => {
  const made = (more = {}) => finishLink(link(more), { email: "s@example.com", name: "Sarah", site: "https://513autoclean.com", nowMs: T0 });
  it("lasts as long as the email says", () => {
    const q = made().url.split("#q=")[1]!;
    expect(made().url).toMatch(/^https:\/\/513autoclean\.com\/book#q=/);
    expect(decodeQuote(q, T0 + (FOLLOWUP.linkDays * 24 - 1) * 60 * MIN).ok).toBe(true);
    expect(decodeQuote(q, T0 + (FOLLOWUP.linkDays * 24 + 1) * 60 * MIN).ok).toBe(false);
    expect(decodeQuote(link().split("#q=")[1]!, T0 + 25 * 60 * MIN).ok, "other quote links keep their day").toBe(false);
  });
  it("keeps the picks, the time and a real code, and is the booking page when nothing was picked", () => {
    const p = decodeQuote(made({ sl: T0 + 9e8, pc: "likenew" }).url.split("#q=")[1]!, T0).payload!;
    expect(p).toMatchObject({ vs: [{ z: "small", i: "interior", p: ["full-interior"] }], sl: T0 + 9e8, pc: "LIKENEW", ct: ["Sarah", "", "s@example.com"] });
    expect(made({ vs: [{ z: "small" }] })).toEqual({ url: "https://513autoclean.com/book", packageName: "" });
  });
  it("a bad setting fails the build", () => {
    expect(() => readFollowup({ ...FOLLOWUP, linkDays: "14" })).toThrow(/linkDays/);
  });
});
