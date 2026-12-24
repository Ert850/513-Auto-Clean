/**
 * What customers are shown today (Elijah, December 22: "if unavailable, just
 * hide it rather than showing as unavailable", and no exterior until spring).
 *
 * The catalog still holds everything, so past bookings, emails and prices keep
 * working. Pages and the booking form list only what passes `isOffered`.
 */
import raw from "../../../config/season.json" with { type: "json" };
import { ADDONS, addonsFor, isSelectable, type Addon, type AddonScope } from "./addons.js";
import { packagesFor } from "./seed.js";
import type { Package } from "./types.js";

if (typeof raw.showExterior !== "boolean") throw new Error("config/season.json: showExterior must be true or false");

/** config/season.json: is exterior work shown at all? */
export const SHOW_EXTERIOR: boolean = raw.showExterior;

/** Bookable now, and in season. */
export function isOffered(item: Package | Addon, exterior: boolean = SHOW_EXTERIOR): boolean {
  if ("category" in item) return !item.comingSoon && (exterior || item.category !== "exterior");
  return isSelectable(item) && (exterior || item.scope !== "exterior");
}

export function offeredPackages(category: "interior" | "exterior", exterior: boolean = SHOW_EXTERIOR): Package[] {
  return packagesFor(category).filter((p) => isOffered(p, exterior));
}

export function offeredAddons(scope: AddonScope, exterior: boolean = SHOW_EXTERIOR): Addon[] {
  // An add-on that also goes on the other kind of detail ("alsoOn") joins that list too.
  const also = ADDONS.filter((a) => a.alsoOn === scope);
  return [...addonsFor(scope), ...also].filter((a) => isOffered(a, exterior));
}
