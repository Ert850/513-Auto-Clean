/**
 * Server entry point.
 *
 * Bundled to netlify/functions/_pricing.mjs so the payment functions can
 * RECOMPUTE a total from ids rather than trusting whatever amount the browser
 * sends. Without this, anyone could pay $1 for a $400 detail by editing one
 * number in the request, and the funnel would look perfectly normal doing it.
 *
 * Same code the unit tests cover, same code the browser bundle uses.
 */
import {
  ADDONS,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  CORRECTION_RULES,
  CORRECTION_TIERS,
  addonsFor,
  findAddon,
  glassOnly,
  tierPriceFor,
  findCoatingTerm,
  findCorrectionTier,
  unavailableReason,
} from "./catalog/addons.js";
import {
  SEED_CATALOG,
  findPackage,
  packagesFor,
  vehicleSize,
  upgradeLegacy,
} from "./catalog/seed.js";
import { liveOffer } from "./catalog/offers.js";
import { componentsOf } from "./catalog/types.js";
import { DEFAULT_RULES } from "./pricing/rules.js";
import { SEED_TAX_TABLE } from "./pricing/tax.js";
import { isWeekendStart, minutesOfDay, slotNeedsPriority } from "./pricing/surcharge.js";
import { rushWindow } from "./pricing/rush.js";
import { localMinutesOfDay } from "./availability/slots.js";
import { estimateOneWayMinutes } from "./travel/zipRanges.js";
import { quote, type AddonRef, type CartInput, type PackageRef } from "./pricing/quote.js";

import type { WireCart, WireVehicle } from "./pricing/wire.js";
export type { WireCart, WireVehicle };

export interface PriceOptions {
  /**
   * A drive time the SERVER measured. Overrides the ZIP band estimate.
   *
   * Only ever set by a Netlify function that has just called the Routes API.
   * Never populated from a request body.
   */
  measuredOneWayMinutes?: number | null;
  /** The clock, for the priority window. Defaults to Date.now(). */
  nowMs?: number;
  /**
   * Pay in full, as decided by the PAYMENT MODE the server saw, never by the
   * cart. A cart that said payInFull:true with a card-only intent used to
   * get the discount without the payment.
   */
  payInFull?: boolean;
  /**
   * No early or late fee: the detailer taking this start works those hours
   * anyway. Decided by the server from its own DETAILERS setting, never from
   * a request body.
   */
  timeOfDayWaived?: boolean;
  /** The same two for each of `laterSlots`, in order. */
  later?: { timeOfDayWaived?: boolean; blockFeeBp?: number | null }[];
  /**
   * The fee the detailer's calendar sets for this start (the OPEN block's
   * "+N%"), read by the server itself (_detailers.mjs). Null: clock rule.
   */
  blockFeeBp?: number | null;
}

export interface PricedCart {
  totalCents: number;
  serviceSubtotalCents: number;
  surchargeBp: number;
  serviceDurationMin: number;
  /** Each vehicle's own minutes, for vehicles with a time each. */
  vehicleMinutes: number[];
  /** Minutes each way actually used to price travel. */
  oneWayMinutes: number | null;
  /** "routes" when measured from the address, "estimate" when from ZIP bands. */
  travelSource: "routes" | "estimate" | "none";
  /** Travel alone, before sales tax. */
  travelCents: number;
  /** Derived from the slot on the server. The browser's flag is ignored. */
  priority: boolean;
  /** The code that survived server side lookup. Null when none did. */
  promoCode: string | null;
  promoDiscountCents: number;
  lines: { label: string; amountCents: number }[];
  /** Anything the browser asked for that we refused to price. */
  rejected: string[];
}

/**
 * Rebuild a cart from ids and price it. Every number comes from the catalog,
 * so a tampered request cannot change what is charged: at worst it names a
 * package that does not exist, which lands in `rejected`.
 */
export function priceFromWire(wire: WireCart, opts: PriceOptions = {}): PricedCart {
  const rejected: string[] = [];

  // A retired package from an old link or a cached page is priced as its
  // replacement (LEGACY_PACKAGES), never rejected.
  const vehicles = (wire.vehicles ?? []).map((raw) => ({ ...raw, ...upgradeLegacy(raw.packageIds ?? [], raw.addons ?? []) })).map((wv) => {
    const size = wv.sizeId ? vehicleSize(wv.sizeId) : undefined;
    if (wv.sizeId && !size) rejected.push(`unknown size ${wv.sizeId}`);

    const packages: PackageRef[] = [];
    // A stain visit is an estimate (stainVisit.ts), so nothing on it is priced here.
    for (const id of wv.stain ? [] : wv.packageIds ?? []) {
      const p = findPackage(id);
      if (!p) { rejected.push(`unknown package ${id}`); continue; }
      packages.push({
        id: p.id, name: p.name, category: p.category,
        priceCents: p.priceCents, durationMin: p.durationMin,
      });
    }

    const addons: AddonRef[] = [];
    for (const a of wv.addons ?? []) {
      const def = findAddon(a.addonId);
      const tier = def?.tiers.find((t) => t.id === a.tierId);
      if (!def || !tier || tier.priceCents === null) {
        rejected.push(`unknown or unpriced add-on ${a.addonId}/${a.tierId}`);
        continue;
      }
      addons.push({
        id: def.id, name: def.name, tierId: tier.id, tierLabel: tier.label,
        priceCents: tierPriceFor(tier, wv.packageIds ?? []) as number, durationMin: tier.durationMin,
      });
    }

    // Glass alone is the same price and time on any vehicle.
    const flat = glassOnly(packages.map((p) => p.id), addons.map((a) => a.id));

    let correction;
    if (wv.correction) {
      const tier = findCorrectionTier(wv.correction.tierId);
      const term = findCoatingTerm(wv.correction.coatingId);
      if (!tier || !term) {
        rejected.push(`unknown correction ${wv.correction.tierId}/${wv.correction.coatingId}`);
      } else {
        correction = {
          tierId: tier.id,
          tierLabel: tier.label,
          addCents: tier.addCents,
          addMin: tier.addMin,
          coatingId: term.id,
          coatingLabel: term.label,
          coatingAddCents: term.addCents,
          ...(wv.correction.noGarage ? { canopyCents: CORRECTION_RULES.canopyCents } : {}),
        };
      }
    }

    return {
      label: wv.label ?? "Vehicle",
      sizeUpchargeCents: flat ? 0 : size?.upchargeCents ?? 0,
      sizeExtraMin: flat ? 0 : size?.extraMin ?? 0,
      sizeLabel: size?.label ?? "",
      packages,
      addons,
      ...(correction ? { correction } : {}),
    };
  });

  const nowMs = opts.nowMs ?? Date.now();
  // validateWire has already refused an offer that is off. Checked again here
  // because this is the function that names the price.
  const offer = wire.offer ? liveOffer(wire.offer) : undefined;
  if (wire.offer && !offer) rejected.push(`offer not available ${wire.offer}`);
  // How many days carry the rush fee depends on the booking and where the
  // visit came from (config/rush-fee.json), judged exactly as the browser does.
  const rushWin = rushWindow(
    { source: wire.source ?? null, packageIds: wire.vehicles.flatMap((v) => v.packageIds ?? []), offer: Boolean(offer) },
    nowMs,
  );
  const priority = wire.slot ? slotNeedsPriority(wire.slot, nowMs, rushWin) : false;
  const feesAt = (slot: number, by: { timeOfDayWaived?: boolean; blockFeeBp?: number | null }) => ({
    startMinutesLocal: localMinutesOfDay(slot), priorityBooking: slotNeedsPriority(slot, nowMs, rushWin),
    weekend: isWeekendStart(slot, vehicles.some((v) => "correction" in v)),
    ...(by.timeOfDayWaived ? { timeOfDayWaived: true } : {}),
    ...(typeof by.blockFeeBp === "number" ? { blockFeeBp: by.blockFeeBp } : {}),
  });
  const payInFull = opts.payInFull ?? false;

  const cart: CartInput = {
    vehicles,
    // A measured drive wins. The ZIP band estimate is the fallback for a
    // site without a Maps key, and prices an uncovered ZIP as no travel
    // rather than guessing.
    oneWayMinutes:
      opts.measuredOneWayMinutes ?? (wire.zip ? estimateOneWayMinutes(wire.zip) : null),
    // Priority is DERIVED from the slot. The browser used to send a boolean
    // and this trusted it, which was a 20% discount for anyone who edited one
    // word of the request. Without a slot there is no window to be inside.
    surchargeContext: wire.slot ? feesAt(wire.slot, opts) : null,
    ...(wire.laterSlots?.length ? { laterContexts: wire.laterSlots.map((s, i) => feesAt(s, opts.later?.[i] ?? {})) } : {}),
    zip: wire.zip ?? null,
    ...(payInFull ? { payInFull: true } : {}),
    ...(wire.promoCode ? { promoCode: wire.promoCode } : {}),
    ...(offer ? { offer } : {}),
    ...(wire.visits ? { visits: Math.max(1, Math.min(wire.visits, wire.vehicles.length || 1)) } : {}),
  };

  const q = quote(cart, DEFAULT_RULES, SEED_TAX_TABLE);

  return {
    totalCents: q.totalCents,
    serviceSubtotalCents: q.serviceSubtotalCents,
    surchargeBp: q.surchargeBp,
    serviceDurationMin: q.serviceDurationMin,
    vehicleMinutes: q.vehicleMinutes,
    oneWayMinutes: cart.oneWayMinutes,
    priority,
    travelSource:
      opts.measuredOneWayMinutes != null
        ? "routes"
        : cart.oneWayMinutes != null
          ? "estimate"
          : "none",
    travelCents: q.travelCents,
    promoCode: q.promoCode,
    promoDiscountCents: q.promoDiscountCents,
    lines: q.lines.map((l) => ({ label: l.label, amountCents: l.amountCents })),
    rejected,
  };
}

import { addonIcon } from "./catalog/icons.js";

export { MAX_ONE_WAY_MINUTES } from "./travel/zipRanges.js";
export { STAIN_VISIT, stainType, stainInterior, STAIN_NEXT, STAIN_FEES, stainNext, stainEstimate, stainMinutes } from "./pricing/stainVisit.js";
export { validateWire, driveTooFar, adviceMinutes, ADVICE_HOLD_MIN, ADVICE_NEXT, ADVICE_DECLINE, adviceNext } from "./pricing/wire.js";
export { MAX_BOOKING_CENTS } from "./pricing/rules.js";
export { LEGAL, longDate } from "./site/legal.js";
export { legalFingerprint } from "./site/legalFingerprint.js";
export { parseIcsBusy, mergeBusy } from "./booking/ics.js";
export { parseDetailers, waivesFeeAt, canDo, busyCalendars } from "./availability/crew.js";
export { loadWindow, blockFeeAt } from "./google/publicCalendar.js";
export { localMinutesOfDay, ARRIVAL_WINDOW_MIN } from "./availability/slots.js";

/**
 * The kinds of work a cart needs, the way the booking form works it out
 * (js/funnel.js jobNeeds), so the server can check that the detailer named
 * in a request does every part of it before giving them the job or their
 * fee-free hours (engine check, November 10: a cart naming Kris for an
 * exterior job got his 6pm waiver).
 */
export function wireNeeds(wire: WireCart): string[] {
  if ((wire as { kind?: string }).kind === "advice") return wire.vehicles?.[0]?.stain ? ["interior"] : ["interior", "exterior", "correction", "coating", "restoration"];
  const vs = wire.vehicles ?? [];
  const pkgIn = (cat: string) => vs.some((v) => (v.packageIds ?? []).some((id) => findPackage(id)?.category === cat));
  // An add-on that goes on either kind of detail (headlights) is done by whoever does that detail.
  const eitherWay = (v: WireVehicle, def: { alsoOn?: string } | undefined) =>
    Boolean(def?.alsoOn) && (v.packageIds ?? []).some((id) => findPackage(id)?.category === def!.alsoOn);
  const addIn = (scope: string) => vs.some((v) => (v.addons ?? []).some((a) => {
    const def = findAddon(a.addonId) as { scope?: string; alsoOn?: string } | undefined;
    return def?.scope === scope && !eitherWay(v, def);
  }));
  const addId = (ids: string[]) => vs.some((v) => (v.addons ?? []).some((a) => ids.includes(a.addonId)));
  const needs: string[] = [];
  if (pkgIn("interior") || addIn("interior")) needs.push("interior");
  if (pkgIn("exterior") || addIn("exterior")) needs.push("exterior");
  if (vs.some((v) => Boolean(v.correction)) || addId(["paint-correction", "paint-polish"])) needs.push("correction");
  if (addId(["ceramic-coating"])) needs.push("coating");
  // Add-ons that name their own work ("restoration" is the owner's alone).
  for (const v of vs) for (const a of v.addons ?? []) {
    const w = (findAddon(a.addonId) as { work?: string } | undefined)?.work;
    if (w && !needs.includes(w)) needs.push(w);
  }
  return needs;
}
export { mileageFeeCents } from "./pricing/mileage.js";
export { CAPABILITIES, DRAFT_KEEP_DAYS, copyFor, isLive, liveProcessors } from "./site/capabilities.js";
export { LONG_JOB_STARTS, multiDayEvents } from "./availability/multiDay.js";
export { localDayStart } from "./time/zone.js";
export { checkRange, freeStarts, slotStillFree } from "./availability/stillFree.js";
export { SCHEDULING } from "./availability/scheduling.js";
export { MASTER_CALENDAR, checkMasterCalendar, masterCopy, masterTitle, masterDescription, cancelledPatch, isCancelledCopy, sameCopy, planMirror, keyOf, splitSourceId, sourceIdOf, colorFor, notAJob, isJob, titleDetailer, copyPatch, JOBS_SYNC_SKIP_TITLE, JOBS_SYNC_OFFICE, JOBS_SYNC_DETAILER, CANCELLED_PREFIX } from "./availability/masterCalendar.js";
export { REPO_PHONE, businessPhone, parsePhone, phoneTrace, swapPhone } from "./site/business.js";
export { estimateOneWayMinutes } from "./travel/zipRanges.js";
export { lookupZip, ZIP_RANGES } from "./travel/zipRanges.js";

export {
  ADDONS,
  addonIcon,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  CORRECTION_RULES,
  CORRECTION_TIERS,
  DEFAULT_RULES,
  SEED_CATALOG,
  addonsFor,
  componentsOf,
  findAddon,
  tierPriceFor,
  findPackage,
  upgradeLegacy,
  packagesFor,
  unavailableReason,
  vehicleSize,
};
export { BOOK_LINK_PARAMS, BOOK_INTENTS, arrivalQuery, arrivalStainWith, arrivalStainType, parseArrival } from "./booking/bookLinks.js";
export { FOLLOWUP, finishLink, greetingName } from "./booking/followup.js";
export { zipGeo } from "./travel/zipGeo.js";
export { cincinnatiDay, CHECKOUT_METHODS, coverTable, coverage, dollarsToCents, expiresOn, giftCardProblems, giftOffer, GIFT_CARDS, maxTaxRateBp, saleEndedNext, saleOn, salePriceCents, SIZE_WORDS } from "./catalog/giftCards.js";
export { VEHICLE_SIZES } from "./catalog/seed.js";
export { isOffered, offeredAddons, offeredPackages, SHOW_EXTERIOR } from "./catalog/offered.js";
export { AD_TERMS_COVER, OFFERS } from "./catalog/offers.js";
export { SIGNIN, bookedEmail, bookingsFor, changeFacts, cleanEmail } from "./booking/myBookings.js";
export { AB_AUTO, AB_TESTS, EMPTY_AB, decide, isHeld, keepClock, nextInQueue, resolveTests } from "./site/abTests.js";
export { SALES_TAX, placeFor, taxOn, taxPlace } from "./pricing/tax.js";
