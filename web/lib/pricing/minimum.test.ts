import { describe, expect, it } from "vitest";
import { belowMinimum, workCents } from "./minimum.js";
import { validateWire } from "./wire.js";
import { findPackage } from "../catalog/seed.js";
import { DEFAULT_RULES } from "./rules.js";
import { compareRows } from "../../scripts/compare.mjs";

const glass = (tierId: string) => ({ packageIds: [], addons: [{ addonId: "glass-windows", tierId }] });
/** Headlights on their own: $75, under the smallest visit. */
const small = { packageIds: [], addons: [{ addonId: "headlight", tierId: "std" }] };
const check = (vehicles: unknown[], more = {}) => validateWire({ cart: { vehicles, ...more } }, { nowMs: 0, mode: "book" } as never);

describe("the smallest visit (Elijah, December 22)", () => {
  it("is $100 of work, before travel, tax and discounts", () => {
    expect(DEFAULT_RULES.minBookingCents).toBe(10000);
    expect(belowMinimum([small])).toMatch(/\$100/);
    // One window is $100 on its own since December 24, so it is a visit.
    expect(belowMinimum([glass("one")])).toBeNull();
    expect(belowMinimum([{ packageIds: ["basic-interior"] }])).toBeNull();
  });
  it("counts every vehicle together, and the size of the car", () => {
    expect(belowMinimum([small, small])).toBeNull();
    expect(workCents([{ sizeId: "large", packageIds: ["basic-interior"] }])).toBeGreaterThan(findPackage("basic-interior")!.priceCents);
  });
  it("is refused by the server too, not only by the form", () => {
    expect(check([small])).toMatchObject({ ok: false, error: "below_minimum" });
  });
  it("never blocks Help me decide, which has no price yet", () => {
    expect(check([{ packageIds: [], addons: [] }], { kind: "advice" })).not.toMatchObject({ error: "below_minimum" });
  });
});

describe("what's in each package", () => {
  const rows = compareRows(["basic-interior", "full-interior", "full-steam-interior"].map((id) => findPackage(id)));
  it("a bigger package never loses something a smaller one has", () => {
    for (const r of rows) for (let i = 1; i < r.on.length; i++) expect(!r.on[i - 1] || r.on[i], r.name).toBe(true);
  });
  it("shows steam and light extraction only on the steam package", () => {
    for (const id of ["int-steam-full", "int-light-extract"]) expect(rows.find((r: { id: string }) => r.id === id)!.on).toEqual([false, false, true]);
  });
});
