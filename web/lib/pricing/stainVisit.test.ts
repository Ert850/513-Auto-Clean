/** The stain visit (config/stain-visit.json): Elijah's numbers, December 22. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import raw from "../../../config/stain-visit.json" with { type: "json" };
import { STAIN_VISIT, readStainVisit, stainEstimate, stainMinutes } from "./stainVisit.js";
import { VEHICLE_SIZES } from "../catalog/seed.js";
import { REPO_PHONE } from "../site/business.js";
import { validateWire, ADVICE_HOLD_MIN } from "./wire.js";
import { priceFromWire, wireNeeds, type WireCart } from "../server-entry.js";
import { changeFacts } from "../booking/myBookings.js";
// @ts-ignore: plain ESM Netlify function, no types
import { bookingEvents, customerEmail, ownerEmail, stillFreeJob } from "../../../netlify/functions/send-confirmation.mjs";
// @ts-ignore: plain ESM Netlify function, no types
import { jobMinutes } from "../../../netlify/functions/_routes.mjs";

const NOW = Date.now(), SLOT = NOW + 8 * 86_400_000;
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const cart = (v: object = {}, more: object = {}): WireCart => ({
  vehicles: [{ sizeId: "medium", packageIds: [], addons: [], stain: { spots: "few", severe: false }, ...v }],
  zip: "45220", address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" },
  slot: SLOT, kind: "advice", payInFull: false, ...more,
});
const check = (c: object) => validateWire({ cart: c, contact: { name: "Ada", phone: "5135551212" } }, { nowMs: NOW, mode: "book" } as never);

describe("the stain visit's price", () => {
  it("is a range that depends on the stain, never the vehicle, and mold or a severe stain never starts under $150", () => {
    for (const z of VEHICLE_SIZES) for (const s of STAIN_VISIT.spots) for (const severe of [false, true]) {
      const e = stainEstimate({ sizeId: z.id, stain: { spots: s.id, severe } })!;
      expect(e.highCents - e.lowCents).toBe(5000);
      expect(e.lowCents).toBeGreaterThanOrEqual(severe ? 15000 : 12500);
      expect(e.custom, "only the biggest jobs").toBe(s.id === "many" && severe);
      if (!e.custom) expect(e.highCents).toBeLessThan(25000);
      expect(e).toEqual(stainEstimate({ sizeId: "small", stain: { spots: s.id, severe } }));
      expect(e.interior).toBeNull();
    }
    expect(stainEstimate({ sizeId: "small", stain: { spots: "one", severe: false } })).toMatchObject({ lowCents: 12500, highCents: 17500 });
    expect(stainEstimate({ sizeId: "large", stain: { spots: "many", severe: true } })).toMatchObject({ lowCents: 20000, custom: true });
  });
  it("tells the biggest jobs to talk to us, on the email too, with no top price", () => {
    const c = cart({ stain: { spots: "many", severe: true } }), priced = priceFromWire(c);
    const said = text(customerEmail({ contact: { name: "Ada" }, when: "Sunday", priced, kind: "advice", slot: SLOT, cart: c, detailer: null, measured: null, textsOk: true }).html);
    expect(said).toContain("from $200");
    expect(said).toContain(`may need a custom quote. Call or text us at ${REPO_PHONE.display}`);
    expect(said).not.toContain("$250");
    expect(STAIN_VISIT.talk + STAIN_VISIT.customText).not.toMatch(/remove|guarantee|promise|100%/i);
  });
  it("goes up with spots and mold", () => {
    const low = (sizeId: string, spots: string, severe: boolean) => stainEstimate({ sizeId, stain: { spots, severe } })!.lowCents;
    expect(low("small", "many", false)).toBeGreaterThan(low("small", "one", false));
    expect(low("small", "one", true)).toBeGreaterThan(low("small", "one", false));
  });
  it("takes 20% off the interior added, size included, and nothing off the stain", () => {
    const alone = stainEstimate({ sizeId: "medium", stain: { spots: "one", severe: false } })!;
    const both = stainEstimate({ sizeId: "medium", stain: { spots: "one", severe: false }, packageIds: ["basic-interior"] })!;
    expect(both.lowCents).toBe(alone.lowCents);
    expect(both.interior).toMatchObject({ listCents: 15500, priceCents: 12400 });
  });
  it("refuses a config that can't be right", () => {
    expect(() => readStainVisit({ ...raw, severeDollars: 90 })).toThrow(/go up/);
    expect(() => readStainVisit({ ...raw, interiors: ["basic-exterior"] })).toThrow(/interior package/);
  });
  it("matches the range on the service page", () => {
    const page = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../config/services/car-stain-odor-treatment-cincinnati.json"), "utf8"));
    if (page.visit) expect([page.visit.lowDollars, page.visit.highDollars]).toEqual([raw.typicalDollars, raw.topDollars]);
    if (page.visit) expect([page.visit.discountPercent, page.visit.packages]).toEqual([raw.interiorOffPercent, raw.interiors]);
  });
});

describe("the stain visit on the server", () => {
  it("is taken as a held time with no price, and a promo code never joins the 20%", () => {
    const r = check(cart({ packageIds: ["full-interior"] }, { promoCode: "SAVE10" }));
    expect(r.ok && r.booking.cart.vehicles?.[0]?.stain).toEqual({ spots: "few", severe: false });
    expect(r.ok && r.booking.cart.promoCode).toBeUndefined();
    expect(priceFromWire(cart({ packageIds: ["full-interior"] })).lines.map((l) => l.label).join()).not.toMatch(/Interior/);
  });
  it("refuses made-up answers, an exterior, extras, a second vehicle or another kind", () => {
    for (const bad of [
      cart({ stain: { spots: "nine", severe: false } }), cart({ stain: { spots: "one" } }), cart({ packageIds: ["basic-exterior"] }),
      cart({ addons: [{ addonId: "stain", tierId: "minor" }] }), cart({ packageIds: ["basic-interior"] }, { kind: "booking" }),
      { ...cart(), vehicles: [cart().vehicles![0], cart().vehicles![0]] },
    ]) expect(check(bad)).toMatchObject({ ok: false, error: "bad_stain" });
  });
  it("holds one length everywhere, longer with an interior, and needs only an interior detailer", () => {
    for (const packageIds of [[], ["basic-interior"], ["full-interior"]]) {
      const c = cart({ packageIds }), priced = priceFromWire(c), want = stainMinutes(c.vehicles![0]!, ADVICE_HOLD_MIN);
      const [ev] = bookingEvents({ contact: { name: "Ada" }, cart: c, priced, extras: {}, payInFull: false, kind: "advice", detailer: null, nowMs: NOW, measuredMin: null });
      expect((ev.endMs - ev.startMs) / 60_000).toBe(want);
      expect(stillFreeJob({ cart: c, priced, kind: "advice", measuredMin: null })).toMatchObject({ serviceMin: want, hasExterior: false });
      expect(jobMinutes(c)).toBe(want);
      expect(wireNeeds(c)).toEqual(["interior"]);
    }
    expect(stainMinutes(cart({ packageIds: ["full-interior"] }).vehicles![0]!, ADVICE_HOLD_MIN)).toBe(240 + 15 + 120);
  });
  it("says the range in both emails and on the calendar, with no total; only the owner sees the floor", () => {
    const c = cart({ packageIds: ["basic-interior"] }), priced = priceFromWire(c, { nowMs: NOW, measuredOneWayMinutes: 45 });
    const mail = customerEmail({ contact: { name: "Ada" }, when: "Sunday", priced, kind: "advice", slot: SLOT, cart: c, detailer: null, measured: 45, textsOk: true });
    const said = text(mail.html);
    expect(said).toContain("$150 to $200");
    expect(said).toContain("confirm the price after your photos");
    expect(said).toContain("Basic Interior, 20% off: $124");
    expect(said).not.toMatch(/\bTotal\b|\$100\b|on-site inspection/);
    const own = ownerEmail({ contact: { name: "Ada", phone: "+15135551212" }, when: "Sunday", priced, kind: "advice", cart: c, detailer: null, asked: "", notes: "" });
    expect(own.subject).toMatch(/^STAIN VISIT, Ada, \$150 to \$200 to confirm/);
    expect(text(own.html)).toContain("Never under $100");
    const [ev] = bookingEvents({ contact: { name: "Ada" }, cart: c, priced, extras: {}, payInFull: false, kind: "advice", detailer: { name: "Pat" }, nowMs: NOW, measuredMin: null });
    expect(ev.summary).toBe("Pat: Stain visit + Basic Interior, Ada");
    expect(ev.description).toMatch(/^\*\* STAIN VISIT\. Price to confirm/);
    expect(ev.description).not.toMatch(/TOTAL/);
    // Inside work: a cold day never blocks moving it.
    const only = bookingEvents({ contact: { name: "Ada" }, cart: cart(), priced, extras: {}, payInFull: false, kind: "advice", detailer: null, nowMs: NOW, measuredMin: null })[0];
    expect(changeFacts({ summary: only.summary, description: only.description, start: { dateTime: new Date(only.startMs).toISOString() }, end: { dateTime: new Date(only.endMs).toISOString() } } as never, NOW)).toMatchObject({ hasExterior: false });
  });
});

describe("an add-on that goes on an interior or an exterior (headlights)", () => {
  it("needs only the detailer of the detail it is on", async () => {
    const { ADDONS } = await import("../server-entry.js");
    const h = ADDONS.find((a) => a.id === "headlight") as unknown as Record<string, unknown>;
    const was = { ...h };
    Object.assign(h, { scope: "interior", alsoOn: "exterior" });
    try {
      const on = (packageIds: string[]) => wireNeeds({ vehicles: [{ packageIds, addons: [{ addonId: "headlight", tierId: "std" }] }] });
      expect(on(["basic-exterior"])).toEqual(["exterior"]);
      expect(on(["basic-interior"])).toEqual(["interior"]);
    } finally { delete h["alsoOn"]; Object.assign(h, was); }
  });
});
