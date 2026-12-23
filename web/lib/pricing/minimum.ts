/**
 * The smallest booking we take (Elijah, December 22: "no one could book
 * anything under $100 at all"). It looks at the work itself, at list price,
 * over every vehicle: travel, tax, fees and discounts don't count.
 */
import { findAddon, glassOnly, tierPriceFor } from "../catalog/addons.js";
import { findPackage, vehicleSize } from "../catalog/seed.js";
import { DEFAULT_RULES } from "./rules.js";

export interface WorkVehicle {
  sizeId?: string | null;
  packageIds?: readonly string[];
  addons?: readonly { addonId: string; tierId: string }[];
}

export function workCents(vehicles: readonly WorkVehicle[]): number {
  return vehicles.reduce((sum, v) => {
    const ids = v.packageIds ?? [];
    const extras = v.addons ?? [];
    const flat = glassOnly(ids, extras.map((a) => a.addonId));
    const size = flat || !v.sizeId ? 0 : vehicleSize(v.sizeId)?.upchargeCents ?? 0;
    const packages = ids.reduce((s, id) => s + (findPackage(id)?.priceCents ?? 0), 0);
    const more = extras.reduce((s, a) => {
      const tier = findAddon(a.addonId)?.tiers.find((t) => t.id === a.tierId);
      return s + (tier ? tierPriceFor(tier, ids) ?? 0 : 0);
    }, 0);
    return sum + size + packages + more;
  }, 0);
}

/** What to say when it is too small, or null when it is fine. */
export function belowMinimum(vehicles: readonly WorkVehicle[]): string | null {
  const min = DEFAULT_RULES.minBookingCents;
  return workCents(vehicles) >= min ? null : `Our smallest visit is $${min / 100}. Add something else to keep going.`;
}
