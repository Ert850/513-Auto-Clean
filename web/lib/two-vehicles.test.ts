/**
 * Two vehicles on one booking, through the real send-confirmation with
 * stand-ins for Google and Resend: the price is the server's own, whatever
 * the request says, and booking stops the unfinished-booking email.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { blobFetch, startBlobs } from "./blobsNetlify.js";
import { findPackage } from "./catalog/seed.js";
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";

const ENV: Record<string, string> = {
  GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", GOOGLE_OAUTH_REFRESH_TOKEN: "refresh",
  FOLLOWUP_SECRET: "test", MAIL_POSTAL_ADDRESS: "PO Box 1", RESEND_API_KEY: "re_fake", OWNER_EMAIL: "owner@example.com", GOOGLE_MAPS_SERVER_KEY: "",
};
const DAY = 86_400_000;
const SLOT = Math.ceil(Date.now() / DAY) * DAY + 20 * DAY + 15 * 3_600_000; // 10 or 11am in Cincinnati

let net: Awaited<ReturnType<typeof startBlobs>>;
let events: { description: string }[] = [];
let mails: { to: string[]; subject: string; html: string }[] = [];

const J = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });

beforeAll(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); });
beforeEach(async () => {
  await net?.stop();
  net = await startBlobs();
  events = []; mails = [];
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
      return J({ items: [] });
    }
    throw new Error(`no network in tests: ${u}`);
  });
});
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await net.stop(); });

const book = async (cart: Record<string, unknown>) => {
  resetRateLimits();
  const r = await net.callFunction("send-confirmation", { body: {
    cart: {
      vehicles: [{ sizeId: "small", packageIds: ["full-interior"], addons: [] }, { sizeId: "small", packageIds: ["basic-interior"], addons: [] }],
      slot: SLOT, kind: "booking", address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" }, ...cart,
    },
    contact: { name: "Ada K", phone: "5135551212", email: "ada@example.com" },
    consent: { termsAccepted: true, terms: true, termsVersion: "2026-11-27", media: false, sms: false },
    idempotencyKey: `bk_test${events.length}`, mode: "card_only",
  } });
  expect(r.status).toBe(200);
  const mail = mails.filter((m) => m.to[0] === "owner@example.com").at(-1)!;
  return [...mail.html.matchAll(/<td[^>]*>([^<]*% off[^<]*)<\/td><td[^>]*>([^<]*)</g)].map((m) => `${m[1]}: ${m[2]}`);
};
const usd = (c: number) => `-$${(c / 100).toFixed(2)}`.replace(".00", "");
const BASIC = findPackage("basic-interior")!.priceCents, FULL = findPackage("full-interior")!.priceCents;

describe("two vehicles on one booking", () => {
  it("one calendar event, 20% off the second one's own price", async () => {
    const off = await book({});
    expect(off).toHaveLength(1);
    expect(off[0]).toContain("Vehicle 2, 20% off");
    expect(off[0]!.replace("\u2212", "-")).toContain(usd(BASIC * 0.2));
    expect(events).toHaveLength(1);
    expect(events[0]!.description.match(/TOTAL:/g)).toHaveLength(1);
  });

  it("a request can't name its own discount", async () => {
    const plain = await book({});
    expect(await book({ linkedVehicleBp: 9000, additionalVehicleDiscountBp: 9000, linkedBooking: { key: "bk_first000001", slot: SLOT }, totalCents: 100 })).toEqual(plain);
    expect(await book({ vehicles: [{ sizeId: "small", packageIds: ["full-interior"], addons: [] }], linkedVehicleBp: 2000 }), "one vehicle, no discount").toEqual([]);
  });

  it("an empty vehicle in the list earns nothing", async () => {
    expect(await book({ vehicles: [{ sizeId: "small", packageIds: [], addons: [] }, { sizeId: "small", packageIds: ["full-interior"], addons: [] }] })).toEqual([]);
  });

  it("with a code, each vehicle gets one discount", async () => {
    const off = await book({ promoCode: "LIKENEW" });
    expect(off.map((x) => x.replace("\u2212", "-"))).toEqual([
      expect.stringContaining(usd(BASIC * 0.2)), expect.stringContaining(usd(FULL * 0.1)),
    ]);
  });

  it("booking marks the address, so no unfinished-booking email follows", async () => {
    await book({});
    const r = await net.callFunction("cart-capture", { body: { contact: { name: "Ada", email: "ada@example.com" } } });
    expect(JSON.parse(r.body).followup).toBe("booked");
  });
});
