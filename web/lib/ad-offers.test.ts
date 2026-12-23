/**
 * The one-offer ad pages (config/ad-offers.json): the server names the price,
 * an offer that is off sells nothing, and every other booking costs what it did.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import raw from "../../config/ad-offers.json" with { type: "json" };
import { finishLink } from "./booking/followup.js";
import { decodeQuote, quoteUrl } from "./booking/quoteLink.js";
import { OFFERS, checkOffers } from "./catalog/offers.js";
import { VEHICLE_SIZES, findPackage } from "./catalog/seed.js";
import { validateWire } from "./pricing/wire.js";
import { priceFromWire } from "./server-entry.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");
const NOW = Date.parse("2027-03-01T15:00:00Z");
// A weekday, 10am Cincinnati, far enough out for no rush fee.
const SLOT = Date.parse("2027-03-24T14:00:00Z");
const wasOn = OFFERS.map((o) => o.active);
const allOn = () => OFFERS.forEach((o) => (o.active = true));
const allOff = () => OFFERS.forEach((o) => (o.active = false));
afterEach(() => { OFFERS.forEach((o, i) => (o.active = wasOn[i]!)); vi.unstubAllGlobals(); });

const body = (offer: string | undefined, packageId: string, cart: object = {}, vehicle: object = {}): any => ({
  cart: {
    vehicles: [{ sizeId: "small", packageIds: [packageId], addons: [], ...vehicle }],
    address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" },
    slot: SLOT, ...(offer ? { offer, thirdRow: false } : {}), ...cart,
  },
  contact: { name: "Ada", phone: "5135551212" },
});
const run = (b: any) => {
  const r = validateWire(b, { nowMs: NOW, mode: "card_only" });
  return r.ok ? priceFromWire(r.booking.cart, { nowMs: NOW, measuredOneWayMinutes: 5 }) : r.error;
};
const service = (b: any) => { const p = run(b); return typeof p === "string" ? p : p.serviceSubtotalCents; };

describe("the server's price for each offer", () => {
  it.each([
    ["full-interior", "full-interior", 19900, 23500],
    ["full-interior-steam", "full-steam-interior", 29900, 31500],
    ["standard-interior", "basic-interior", 14500, 14500],
  ])("%s", (offer, pkg, cents, usual) => {
    allOn();
    expect(service(body(offer, pkg))).toBe(cents);
    // One price for a standard vehicle whatever size is sent, and always the time a large one takes.
    const minutes = findPackage(pkg)!.durationMin + 30;
    for (const sizeId of ["small", "medium", "large", undefined]) {
      const p = run(body(offer, pkg, {}, { sizeId })) as any;
      expect([p.serviceSubtotalCents, p.serviceDurationMin]).toEqual([cents, minutes]);
    }
    // A third row adds the price list's Large extra, and no answer is refused.
    const large = VEHICLE_SIZES.find((s) => s.id === "large")!.upchargeCents;
    const third = run(body(offer, pkg, { thirdRow: true }, { sizeId: "small" })) as any;
    expect([third.serviceSubtotalCents, third.serviceDurationMin]).toEqual([cents + large, minutes]);
    expect(third.lines.find((l: any) => l.label === "Third row").amountCents).toBe(large);
    for (const thirdRow of [undefined, null, "no"]) expect(run(body(offer, pkg, { thirdRow }))).toBe("offer_third_row");
    expect(service(body(undefined, pkg, {}, { sizeId: "large" }))).toBe(usual + large);
    // The same booking without the offer is the normal price, offers on or off.
    expect(service(body(undefined, pkg))).toBe(usual);
    allOff();
    expect(service(body(undefined, pkg))).toBe(usual);
  });

  it("charges tax and travel on top, as on any booking", () => {
    allOn();
    const p = run(body("full-interior", "full-interior")) as any;
    expect(p.lines.map((l: any) => l.label)).toEqual(["Full Interior", "Offer price", "Sales tax, 7.80%"]);
    expect(p.totalCents).toBe(19900 + Math.round(19900 * 0.078));
    const r = validateWire(body("full-interior", "full-interior"), { nowMs: NOW }) as any;
    const far = priceFromWire(r.booking.cart, { nowMs: NOW, measuredOneWayMinutes: 30 });
    expect(far.lines.some((l) => l.label === "Travel" && l.amountCents > 0)).toBe(true);
  });

  it("has no rush fee, but keeps early and late; other bookings still pay it", () => {
    allOn();
    // March 2 is tomorrow: 10am and 7am Cincinnati.
    const ten = Date.parse("2027-03-02T15:00:00Z"), seven = Date.parse("2027-03-02T12:00:00Z");
    const fees = (b: any) => (run(b) as any).lines.filter((l: any) => /fee|early|late|rush/i.test(l.label)).map((l: any) => l.amountCents);
    expect(fees(body("full-interior", "full-interior", { slot: ten, priority: true }))).toEqual([]);
    expect(fees(body("full-interior", "full-interior", { slot: seven }))).toEqual([3980]);
    expect(fees(body(undefined, "full-interior", { slot: ten }))).toEqual([4700]);
    // Off, or passed straight to the price function: no waiver either.
    allOff();
    const p = priceFromWire({ vehicles: [{ sizeId: "small", packageIds: ["full-interior"] }], zip: "45220", slot: ten, offer: "full-interior" }, { nowMs: NOW });
    expect(p.lines.some((l) => /rush/i.test(l.label))).toBe(true);
  });

  it("a weekend start adds $20 to the offer price, before tax, or the late fee when that is more", () => {
    allOn();
    const DAY = 86_400_000; // SLOT is a Wednesday
    const sat = run(body("full-interior", "full-interior", { slot: SLOT + 3 * DAY })) as any;
    expect(sat.lines.map((l: any) => [l.label, l.amountCents])).toEqual([["Full Interior", 23500], ["Offer price", -3600], ["Weekend fee, Friday to Sunday", 2000], ["Sales tax, 7.80%", 1708]]);
    expect(sat.totalCents).toBe(23608);
    const late = run(body("full-interior", "full-interior", { slot: SLOT + 3 * DAY + 8 * 3_600_000 })) as any;
    expect(late.lines.filter((l: any) => /fee/.test(l.label)).map((l: any) => l.amountCents)).toEqual([3980]);
  });

  it("ignores any price in the request", () => {
    allOn();
    const b = body("full-interior", "full-interior", { priceCents: 100, totalCents: 100, offerPriceCents: 100 }, { priceCents: 100 });
    b.totalCents = 100;
    expect(service(b)).toBe(19900);
    // An object with its own price in place of the id is not an offer.
    expect(run(body(undefined, "full-interior", { offer: { id: "full-interior", packageId: "full-interior", priceCents: 100 } }))).toBe("offer_unavailable");
  });

  it("refuses an offer that is off or unknown, and prices none by itself", () => {
    allOff();
    for (const o of OFFERS) expect(run(body(o.id, o.packageId))).toBe("offer_unavailable");
    allOn();
    expect(run(body("half-off-everything", "full-interior"))).toBe("offer_unavailable");
    allOff();
    // Past the gate, the price function still won't apply it.
    const p = priceFromWire({ vehicles: [{ sizeId: "small", packageIds: ["full-interior"] }], zip: "45220", offer: "full-interior" });
    expect(p.serviceSubtotalCents).toBe(23500);
    expect(p.rejected).toHaveLength(1);
  });

  it("covers one vehicle and that one service only", () => {
    allOn();
    const extra = { addons: [{ addonId: "pet-hair", tierId: "light" }] };
    const two = body("full-interior", "full-interior");
    two.cart.vehicles.push({ sizeId: "small", packageIds: ["full-interior"], addons: [] });
    expect(run(body("full-interior", "full-steam-interior"))).toBe("offer_mismatch");
    expect(run(body("full-interior", "full-interior", {}, { packageIds: ["full-interior", "full-exterior"] }))).toBe("offer_mismatch");
    expect(run(two)).toBe("offer_mismatch");
    expect(run(body("full-interior", "full-interior", { kind: "advice" }))).toBe("offer_mismatch");
    const withExtra = run(body("full-interior", "full-interior", {}, extra));
    expect(["offer_mismatch", "unknown_addon"]).toContain(withExtra);
  });

  it("never stacks a promo code, and codes still work without an offer", () => {
    allOn();
    expect(service(body("full-interior", "full-interior", { promoCode: "FRIANDFAM" }))).toBe(19900);
    expect(service(body(undefined, "full-interior", { promoCode: "FRIANDFAM" }))).toBe(17625);
  });
});

it("send-confirmation answers 400 for an offer that is off and reaches nothing", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (u: unknown) => { calls.push(String(u)); throw new Error("no network in tests"); });
  const { handler } = (await import(`../../netlify/functions/${"send-confirmation"}.mjs`)) as any;
  const { OFFERS: built } = (await import(`../../netlify/functions/${"_pricing"}.mjs`)) as any;
  const was = built.map((o: any) => o.active);
  built.forEach((o: any) => (o.active = false));
  const b = body("full-interior", "full-interior", { slot: Date.now() + 9 * 86_400_000 });
  const res = await handler({ httpMethod: "POST", headers: { "x-nf-client-connection-ip": "203.0.113.9" }, body: JSON.stringify(b) });
  built.forEach((o: any, i: number) => (o.active = was[i]));
  expect(res.statusCode).toBe(400);
  expect(JSON.parse(res.body).error).toBe("offer_unavailable");
  expect(calls).toEqual([]);
});

it("the unfinished-booking email goes back to the offer while it is on, else to /book", () => {
  const link = quoteUrl({ v: 1, ts: Math.floor(NOW / 1000), vs: [{ z: "small", i: "interior", p: ["basic-interior"] }], of: "standard-interior" });
  const made = () => finishLink(link, { email: "a@example.com", name: "Ada", site: "https://513autoclean.com", nowMs: NOW });
  allOn();
  expect(made().url).toMatch(/^https:\/\/513autoclean\.com\/lp-standard-interior#q=/);
  expect(made().packageName).toBe("Standard Interior");
  expect(decodeQuote(made().url.split("#q=")[1]!, NOW).payload!.of).toBe("standard-interior");
  allOff();
  expect(made().url).toMatch(/\/book#q=/);
  expect(made().packageName).toBe("Basic Interior");
});

it("photos can't be pre-ticked while the terms say they are asked separately, and texts never are", async () => {
  const { checkTerms } = (await import(`../scripts/${"offers"}.mjs`)) as any;
  expect(() => checkTerms()).not.toThrow();
  expect(() => checkTerms(true, "The question is not pre-ticked")).toThrow(/asked separately/);
  const terms = read("terms.html");
  expect(terms).toContain("agreeing to these terms includes that permission");
  expect(terms).toContain("Both start unticked, and agreeing to these terms does not turn either one on.");
});

describe("config/ad-offers.json", () => {
  const one = (more: object) => () => checkOffers({ offers: [{ ...raw.offers.find((o) => o.id === "full-interior"), ...more }] });
  it("refuses a mistake at build time", () => {
    expect(one({})).not.toThrow();
    expect(one({ package: "nope" })).toThrow(/no package/);
    expect(one({ priceDollars: 235 })).toThrow(/below the usual price/);
    expect(one({ priceDollars: 0 })).toThrow(/above 0/);
    expect(one({ active: "yes" })).toThrow(/true or false/);
    expect(one({ page: "full" })).toThrow(/lp-/);
    expect(one({ includes: ["int-steam-full"] })).toThrow(/not part of/);
    expect(one({ price: 1 })).toThrow(/unknown field/);
    expect(() => checkOffers({ offers: [raw.offers[0], raw.offers[0]] })).toThrow(/twice/);
  });
});

describe("the pages", () => {
  const pages = OFFERS.map((o) => ({ o, html: read(`${o.page}.html`) }));

  it.each(pages)("$o.page: noindex, one job, prices from the settings", ({ o, html }) => {
    expect(html).toContain(`<html lang="en" data-offer="${o.id}" `);
    expect(html).toMatch(/<meta name="robots" content="noindex"/);
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain("data-bk-sizestep");
    expect(html).toContain("Tax and travel fee added. Friday to Sunday adds $20.");
    expect(html).toContain("Same price for any standard size vehicle.");
    expect(html).not.toMatch(/any size|Starts before|before you confirm/);
    expect(html).not.toMatch(/\brush|today or tomorrow/i);
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(new Set(links)).toEqual(new Set(["#booking", "tel:+15132792915", "privacy.html", "terms.html"]));
    const usual = findPackage(o.packageId)!.priceCents;
    expect(html).toContain(`<strong>$${o.priceCents / 100}</strong>`);
    expect(html.includes("<s>")).toBe(o.priceCents < usual);
    if (o.priceCents < usual) expect(html).toContain(`<s>$${usual / 100}</s>`);
    // The Audi was a Basic Interior: no photo is described as steam work.
    expect(/lo-photos[\s\S]*?lo-more/.exec(html)![0]).not.toMatch(/steam/i);
    expect(/class="lo-cap">([^<]*)</.exec(html)![1]).toMatch(/^Back (seat|floor)$/);
    const words = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, " ");
    expect(words).not.toMatch(/\u2014|&mdash;|ozone|\bremov|100%|\bbest\b|#1|licensed|insured|hurry|only \d+ left/i);
    expect(read("web/templates/offer.html")).not.toMatch(/\$\d/);
  });

  it("Full Interior uses Elijah's plainer words, and steam says Scrub upholstery too", () => {
    const by = (id: string) => pages.find((p) => p.o.id === id)!.html;
    expect(by("full-interior")).toContain("<li>Treat and reduce minor stains</li>");
    expect(by("full-interior")).not.toMatch(/shampoo/i);
    expect(by("full-interior")).toContain("Every set-in stain gone completely: some only fade");
    expect(by("full-interior-steam")).toContain("<li>Scrub upholstery</li>");
    expect(by("full-interior-steam")).not.toMatch(/shampoo/i);
    expect(by("full-interior-steam")).toContain("<li>Light stain extraction</li>");
    expect(by("full-interior-steam")).toContain("stains usually improve more than with Full Interior, but some still only fade");
  });

  it("are in no sitemap and linked from no page", () => {
    const others = fs.readdirSync(ROOT).filter((f) => /\.(html|xml)$/.test(f) && f !== "lp-offers.html" && !OFFERS.some((o) => f === `${o.page}.html`));
    for (const f of others) for (const o of OFFERS) expect(read(f).includes(o.page), `${f} names ${o.page}`).toBe(false);
  });

  it("reach the live site only when switched on", async () => {
    const { offerDistPages } = (await import(`../scripts/${"offers"}.mjs`)) as any;
    const off = OFFERS.map((o) => ({ ...o, active: false }));
    expect(offerDistPages({ CONTEXT: "production" }, off)).toEqual([]);
    expect(offerDistPages({}, off)).toEqual([]);
    expect(offerDistPages({ CONTEXT: "deploy-preview" }, off)).toHaveLength(3);
    expect(offerDistPages({ CONTEXT: "production" }, [{ ...off[0], active: true }, off[1]])).toEqual([`${off[0]!.page}.html`]);
  });

  it("one page offers each of them, with a button to that offer's own form", async () => {
    const { choicesHtml, choicesDistPages } = (await import(`../scripts/${"offers"}.mjs`)) as any;
    const off = OFFERS.map((o) => ({ ...o, active: false }));
    expect(choicesDistPages({ CONTEXT: "production" }, off)).toEqual([]);
    const all = choicesHtml({ CONTEXT: "deploy-preview" }, off);
    for (const o of OFFERS) expect(all).toContain(`href="${o.page}.html#book"`);
    const one = choicesHtml({ CONTEXT: "production" }, [{ ...off[0]!, active: true }, off[1]!]);
    expect(one).toContain(`href="${OFFERS[0]!.page}.html#book"`);
    expect(one).not.toContain(`href="${OFFERS[1]!.page}.html#book"`);
    expect(all).toContain('name="robots" content="noindex"');
  });
});
