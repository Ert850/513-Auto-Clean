/**
 * The second-vehicle rate on the server (_linked.mjs): the real
 * send-confirmation, the real Blobs package, stand-ins for Google and Resend.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { blobFetch, startBlobs } from "./blobsNetlify.js";
import { DEFAULT_RULES } from "./pricing/rules.js";
import { quote } from "./pricing/quote.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";

const ENV: Record<string, string> = {
  GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh",
  FOLLOWUP_SECRET: "test", MAIL_POSTAL_ADDRESS: "PO Box 1", RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com", GOOGLE_MAPS_SERVER_KEY: "",
};
const DAY = 86_400_000;
const SLOT = Math.ceil(Date.now() / DAY) * DAY + 20 * DAY + 15 * 3_600_000; // 10 or 11am in Cincinnati

let net: Awaited<ReturnType<typeof startBlobs>>;
let events: { start: { dateTime: string }; extendedProperties: { private: { bookingKey: string } } }[] = [];
let mails: { to: string[]; subject: string; html: string }[] = [];
let lookup: "up" | "down" = "up";

const J = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });

beforeAll(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); });
beforeEach(async () => {
  await net?.stop();
  net = await startBlobs();
  events = []; mails = []; lookup = "up";
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url instanceof Request ? url.url : url);
    if (u.startsWith(net.url)) return blobFetch(url, init);
    if (u.includes("oauth2")) return J({ access_token: "t", expires_in: 3600 });
    if (u.startsWith("https://api.resend.com/")) { mails.push(JSON.parse(String(init?.body))); return J({}); }
    if (u.includes("/calendar/v3/")) {
      if (init?.method === "POST") {
        const e = JSON.parse(String(init.body));
        events.push(e);
        return J({ id: `e${events.length}` });
      }
      const key = /bookingKey(?:%3D|=)([\w-]+)/.exec(u)?.[1];
      if (key) return lookup === "down" ? new Response("no", { status: 500 }) : J({ items: events.filter((e) => e.extendedProperties.private.bookingKey === key) });
      return J({ items: [] });
    }
    throw new Error(`no network in tests: ${u}`);
  });
});
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await net.stop(); });

const FIRST = "bk_first000001";
const book = async (key: string, first?: string | null, slot: number | null = SLOT, more = {}) => {
  resetRateLimits();
  const r = await net.callFunction("send-confirmation", { body: {
    cart: {
      vehicles: [{ sizeId: "small", packageIds: ["full-interior"], addons: [] }], slot, kind: slot ? "booking" : "inquiry",
      address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" },
      ...(first ? { linkedBooking: { key: first, slot: SLOT } } : {}), ...more,
    },
    contact: { name: "Ada K", phone: "5135551212", email: "ada@example.com" },
    consent: { termsAccepted: true, terms: true, termsVersion: "2026-11-27", media: false, sms: false },
    idempotencyKey: key, mode: "card_only",
  } });
  return { status: r.status, j: JSON.parse(r.body) };
};
const owner = () => mails.filter((m) => m.to[0] === "owner@example.com").at(-1)!;
const rateIn = (m: { html: string }) => /Another vehicle, (\d+)% off/.exec(m.html)?.[1];

describe("the second-vehicle discount", () => {
  it("20% the same day, once per first booking, and a retry keeps it", async () => {
    expect((await book(FIRST)).status).toBe(200);
    expect(rateIn(owner())).toBeUndefined();
    expect((await book("bk_second00001", FIRST)).status).toBe(200);
    expect(rateIn(owner())).toBe("20");
    expect(owner().subject).not.toContain("CHECK THE PRICE");

    const again = await book("bk_second00001", FIRST);
    expect(again.j.duplicate, "the same booking sent twice").toBe(true);

    const [n, m] = [events.length, mails.length];
    expect(await book("bk_third000001", FIRST)).toEqual({ status: 409, j: { error: "linked_off" } });
    expect([events.length, mails.length], "nothing written or sent").toEqual([n, m]);
    expect((await book("bk_third000001", "bk_second00001")).status, "a discounted booking earns none").toBe(409);
    expect((await book("bk_third000001")).status, "at full price it books").toBe(200);
    expect(rateIn(owner())).toBeUndefined();
  });

  it("two at once: one gets it", async () => {
    await book(FIRST);
    const got = await Promise.all([book("bk_second0000a", FIRST), book("bk_second0000b", FIRST)]);
    expect(got.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("10% on another day, or while no time is picked", async () => {
    await book(FIRST);
    await book("bk_second00001", FIRST, SLOT + 2 * DAY);
    expect(rateIn(owner())).toBe("10");
    await book("bk_other000001", null);
    await book("bk_ask00000001", "bk_other000001", null);
    expect(rateIn(owner())).toBe("10");
  });

  it("refuses a made-up first booking, and a booking that names itself", async () => {
    expect((await book("bk_second00001", "bk_madeup00001")).status).toBe(409);
    expect((await book("bk_second00001", "bk_second00001")).status).toBe(409);
  });

  it("a failed calendar read keeps the price they were shown, and tells Elijah", async () => {
    await book(FIRST);
    lookup = "down";
    expect((await book("bk_second00001", FIRST)).status).toBe(200);
    expect(rateIn(owner())).toBe("20");
    expect(owner().subject).toMatch(/^CHECK THE PRICE, /);
    expect(owner().html).toContain("could not confirm the first booking");
  });

  it("gives the discount back when the time was taken", async () => {
    await book(FIRST);
    // With a key the server checks the time again, and here no calendar has open hours.
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "k");
    expect((await book("bk_second00001", FIRST)).j.error).toBe("slot_taken");
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "");
    expect((await book("bk_second00002", FIRST)).status).toBe(200);
    expect(rateIn(owner())).toBe("20");
  });

  it("booking marks the address, so no unfinished-booking email follows", async () => {
    await book(FIRST);
    const r = await net.callFunction("cart-capture", { body: { contact: { name: "Ada", email: "ada@example.com" } } });
    expect(JSON.parse(r.body).followup).toBe("booked");
  });

  it("with a code: both today, only the bigger one when the rule is off", () => {
    const cart = {
      vehicles: [{ label: "V", sizeUpchargeCents: 0, sizeExtraMin: 0, sizeLabel: "", packages: [{ id: "x", name: "X", category: "interior" as const, priceCents: 20000, durationMin: 120 }], addons: [] }],
      oneWayMinutes: null, surchargeContext: null, zip: null, promoCode: "LIKENEW", linkedVehicleBp: 2000,
    };
    const one = { ...DEFAULT_RULES, linkedVehicleStacksWithPromo: false };
    expect(quote(cart, DEFAULT_RULES).totalCents).toBe(14000);
    expect(quote(cart, one).totalCents).toBe(16000);
    expect(quote({ ...cart, promoCode: "FRIANDFAM" }, one).totalCents).toBe(15000);
    expect(quote({ ...cart, promoCode: null }, one).totalCents).toBe(16000);
  });
});
