/**
 * The wire cart: what the browser is allowed to send, and the gate that
 * checks it before a single number is computed.
 *
 * Three rules, learned the expensive way in the September 2026 stress test:
 *
 *   1. The browser sends IDS, never money and never a verdict. It does not
 *      get to say "this is not a priority booking" or "I am paying in full".
 *      Those are DERIVED here from the slot and from the payment mode.
 *   2. Anything the catalog marks as coming soon, unavailable or unpriced is
 *      rejected here, whatever the funnel showed. The funnel and this file
 *      read the same flags, so they agree, but only this file is trusted.
 *   3. Garbage is refused, not tolerated. A slot of 1e20 used to crash the
 *      payment function; an empty ZIP used to skip sales tax. Every field
 *      has a shape and a range and fails closed.
 *
 * Pure: no I/O, no clock. The caller passes `nowMs`.
 */
import { findAddon, findCoatingTerm, findCorrectionTier, isSelectable } from "../catalog/addons.js";
import { THIRD_ROW_SIZE, liveOffer } from "../catalog/offers.js";
import { LEGACY_PACKAGES, findPackage, upgradeLegacy, vehicleSize } from "../catalog/seed.js";
import { MAX_ONE_WAY_MINUTES } from "../travel/zipRanges.js";
import { sourceKey } from "./rush.js";
import { belowMinimum } from "./minimum.js";
import { STAIN_VISIT, stainAnswers, stainMinutes, type StainAnswers } from "./stainVisit.js";
import { SCHEDULING } from "../availability/scheduling.js";

/* ---------------- shapes ---------------- */

export interface WireVehicle {
  label?: string;
  sizeId?: string;
  packageIds?: string[];
  addons?: { addonId: string; tierId: string }[];
  correction?: { tierId: string; coatingId: string; noGarage?: boolean };
  /** A stain visit (stainVisit.ts): only with kind "advice", on its one vehicle. */
  stain?: StainAnswers;
}

export interface WireAddress {
  line1?: string;
  city?: string;
  region?: string;
  zip?: string;
}

/** The three situations a cart can be in. See `kind` below. */
export type BookingKind = "booking" | "inquiry" | "advice";

export interface WireCart {
  vehicles: WireVehicle[];
  zip?: string | null;
  /** Epoch ms of the chosen slot, or null for a request without a time. */
  slot?: number | null;
  /**
   * Minutes after `slot` the detailer is planned to arrive (inside the
   * arrival window), so the calendar event ends at that arrival plus the
   * work. 0 or absent for an on-time start.
   */
  arrivalLateMin?: number;
  /**
   * IGNORED on the server. Priority is derived from the slot. Kept on the
   * type so an old browser sending it is not a validation failure.
   */
  priority?: boolean;
  /** Separate trips, when two vehicles could not share a slot. */
  visits?: number;
  /**
   * The start of each vehicle after the first, when every vehicle has a time
   * of its own. `slot` is vehicle 1's. Only with `visits` = the vehicles.
   */
  laterSlots?: number[];
  /** IGNORED on the server. Derived from the payment mode. */
  payInFull?: boolean;
  promoCode?: string | null;
  /** The ad page's offer, by id (config/ad-offers.json). Its price is looked up here, never sent. */
  offer?: string;
  /** The one thing an ad page asks about the vehicle. Required with an offer: it decides the price. */
  thirdRow?: boolean;
  /**
   * Where the visit arrived from, "golf" for 513autoclean.com/golf. Only the
   * rush fee rules read it (config/rush-fee.json). Anyone can type the
   * address, so a rule keyed on a source is a courtesy, never a secret.
   */
  source?: string | null;
  address?: WireAddress | null;
  /**
   * What the customer settled.
   *
   * booking  a time and a price.
   * advice   a real time, no price: they pressed "help me decide", so the
   *          cart is deliberately empty and nothing can be charged for it.
   * inquiry  no time, only the days that could work.
   */
  kind?: BookingKind;
}

export interface WireContact {
  name: string;
  /** E.164, +1 and ten digits. */
  phone: string;
  email?: string;
}

export interface WireConsent {
  /** The terms version the customer saw, e.g. "2026-09-11". */
  termsVersion?: string;
  sms?: boolean;
  /** The /book page's marketing box (Imperion, November 14). */
  marketing?: boolean;
  media?: boolean;
  /** The card-on-file authorisation. Required before a card is saved. */
  mandateAccepted?: boolean;
}

export interface CleanBooking {
  cart: WireCart;
  contact: WireContact;
  consent: WireConsent;
  kind: BookingKind;
  /** Derived from `mode`, never from the cart. */
  payInFull: boolean;
  /** Vehicles left out because nothing was chosen on them, by their place in the request (1 = first). */
  droppedVehicles?: number[];
}

export type WireValidation =
  | { ok: true; booking: CleanBooking }
  | { ok: false; error: string; message: string };

/* ---------------- limits ---------------- */

export const WIRE_LIMITS = {
  maxVehicles: 6,
  maxPackagesPerVehicle: 4,
  maxAddonsPerVehicle: 24,
  maxLabel: 60,
  maxName: 80,
  maxEmail: 120,
  maxLine1: 120,
  maxCity: 60,
  maxRegion: 30,
  maxPromo: 32,
  /** Planned minutes into the arrival window. The window is an hour; twice that is plainly wrong. */
  maxArrivalLateMin: 120,
  /**
   * How far ahead a slot may be. Past this it is a conversation, not a form.
   * config/scheduling.json: acceptAheadDays, kept a little above the form's
   * bookAheadDays (the build refuses it lower).
   */
  maxDaysAhead: SCHEDULING.acceptAheadDays,
  /**
   * ZIPs we will price. Ohio is 43000 to 45999, Kentucky 40000 to 42799,
   * Indiana 46000 to 47999. Everything else is outside the twelve hour
   * radius by geography alone, and would otherwise be taxed at a guessed
   * rate, which is worse than a polite refusal.
   */
  zipPattern: /^4[0-7]\d{3}$/,
};

const DAY = 86_400_000;

/* ---------------- helpers ---------------- */

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length <= max ? s : null;
};

/** Ten US digits, with or without a leading 1, any punctuation. */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // No area code starts with 0 or 1 in the North American plan.
  if (/^[01]/.test(digits)) return null;
  return "+1" + digits;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------------- the gate ---------------- */

export interface ValidateOptions {
  nowMs: number;
  /** "pay_now" or "card_only". Anything else is treated as card_only. */
  mode?: unknown;
  /** Default true. The travel estimator can validate a cart without one. */
  requireAddress?: boolean;
  /** Default true. */
  requireContact?: boolean;
}

/**
 * How long a "help me decide" visit holds on the calendar.
 *
 * Somebody who cannot tell us what they want can still be given a real time,
 * and that is worth far more than a promise to email them back: a time on
 * the calendar is a booking, and a promise is a thing to chase. But with no
 * package there is no duration, so the slot finder has nothing to fit and
 * the calendar event has no end.
 *
 * Four hours, which is a Full Interior, the longest of the ordinary jobs.
 * Holding too much and giving time back costs us a slot we might have sold.
 * Holding too little and discovering it on the driveway costs us the next
 * customer's appointment, and them their afternoon. The first mistake is the
 * cheap one.
 *
 * Both sides read this: the browser fits slots to it, and the confirmation
 * function ends the calendar event with it.
 */
export const ADVICE_HOLD_MIN = 240;

/**
 * What a "help me decide" customer is told once they have a time, in Elijah's
 * words (December 22). The last booking step, the Done screen and the
 * confirmation email all read it through adviceNext().
 */
export const ADVICE_NEXT =
  "We\u2019re looking forward to your detail. We\u2019ll give you an on-site inspection to see what your vehicle needs, and you can go forward or not, depending on what you think is the best fit for you and your family.";

/** What saying no costs (Elijah, December 22: "They owe the travel fee", and yes, with sales tax). */
export const ADVICE_DECLINE = "If you decide not to, you only pay the travel fee, plus tax.";

/**
 * The whole message. The fee sentence is left off only when the drive was
 * measured and is free: there is no travel fee to pay then.
 */
export function adviceNext(travel: { measured: boolean; travelCents: number }): string {
  return travel.measured && travel.travelCents === 0 ? ADVICE_NEXT : `${ADVICE_NEXT} ${ADVICE_DECLINE}`;
}

/** What a held time with no price holds: the stain visit's own length, else the work, and never under the block. */
export function adviceMinutes(cart: { vehicles?: readonly WireVehicle[] }, workMin: number): number {
  const v = cart.vehicles?.[0];
  return v?.stain ? stainMinutes(v, ADVICE_HOLD_MIN) : Math.max(workMin || 0, ADVICE_HOLD_MIN);
}

export function validateWire(body: unknown, opts: ValidateOptions): WireValidation {
  const fail = (error: string, message: string): WireValidation => ({ ok: false, error, message });

  if (!isObj(body)) return fail("bad_body", "The request was not understood.");
  const cart = body["cart"];
  if (!isObj(cart)) return fail("empty_cart", "Nothing to price.");

  /* ---- vehicles ---- */
  const rawVehicles = cart["vehicles"];
  if (!Array.isArray(rawVehicles) || rawVehicles.length === 0) return fail("empty_cart", "Nothing to price.");
  if (rawVehicles.length > WIRE_LIMITS.maxVehicles) {
    return fail("too_many_vehicles", `We can book up to ${WIRE_LIMITS.maxVehicles} vehicles online. Ask us about more.`);
  }

  /*
   * READ THE KIND FIRST, because it decides whether an empty cart is an error
   * or the whole point. "advice" is somebody who pressed Help me decide: they
   * have a vehicle and a time and no idea what they want, which is exactly
   * the customer worth booking rather than turning into an email thread.
   */
  const kind: BookingKind =
    cart["kind"] === "inquiry" ? "inquiry" : cart["kind"] === "advice" ? "advice" : "booking";

  const vehicles: WireVehicle[] = [];
  let anything = false;
  // Vehicles with nothing on them, by position.
  const bare: boolean[] = [];

  for (const rv of rawVehicles) {
    if (!isObj(rv)) return fail("bad_vehicle", "A vehicle entry was not understood.");

    const v: WireVehicle = {};

    if (rv["label"] !== undefined) {
      const label = str(rv["label"], WIRE_LIMITS.maxLabel);
      if (label === null) return fail("bad_label", "That vehicle description is too long.");
      if (label) v.label = label;
    }

    if (rv["sizeId"] !== undefined && rv["sizeId"] !== null) {
      if (typeof rv["sizeId"] !== "string" || !vehicleSize(rv["sizeId"])) {
        return fail("unknown_size", "That vehicle size is not one we offer.");
      }
      v.sizeId = rv["sizeId"];
    }

    /* packages: real, bookable, unique, one per category */
    let pkgIds = rv["packageIds"] ?? [];
    // A retired package from a tab opened before a deploy (Showroom Ready, in
    // the old funnel.js) is checked as its replacement, never refused.
    let legacyAddons: { addonId: string; tierId: string }[] | null = null;
    if (Array.isArray(pkgIds) && pkgIds.some((id) => typeof id === "string" && LEGACY_PACKAGES[id])) {
      const raw = Array.isArray(rv["addons"]) ? (rv["addons"] as unknown[]) : [];
      const ok = raw.filter((a): a is { addonId: string; tierId: string } =>
        !!a && typeof (a as { addonId?: unknown }).addonId === "string" && typeof (a as { tierId?: unknown }).tierId === "string");
      const up = upgradeLegacy(pkgIds.filter((id): id is string => typeof id === "string"), ok);
      pkgIds = up.packageIds;
      legacyAddons = up.addons;
    }
    if (!Array.isArray(pkgIds)) return fail("bad_packages", "Packages were not understood.");
    if (pkgIds.length > WIRE_LIMITS.maxPackagesPerVehicle) return fail("bad_packages", "Too many packages on one vehicle.");
    const seenCat = new Set<string>();
    const seenPkg = new Set<string>();
    const packageIds: string[] = [];
    for (const id of pkgIds) {
      if (typeof id !== "string") return fail("bad_packages", "Packages were not understood.");
      const p = findPackage(id);
      if (!p) return fail("unknown_package", "One of those packages does not exist.");
      if (p.comingSoon) {
        return fail("not_bookable_yet", `${p.name} is not bookable yet. You can register interest and book the rest.`);
      }
      if (seenPkg.has(p.id)) return fail("duplicate_package", `${p.name} is on the same vehicle twice.`);
      if (seenCat.has(p.category)) {
        return fail("one_per_category", `Pick one ${p.category} package per vehicle.`);
      }
      seenPkg.add(p.id);
      seenCat.add(p.category);
      packageIds.push(p.id);
    }
    v.packageIds = packageIds;

    /* add-ons: real, selectable, priced, unique */
    const rawAddons = legacyAddons ?? rv["addons"] ?? [];
    if (!Array.isArray(rawAddons)) return fail("bad_addons", "Add-ons were not understood.");
    if (rawAddons.length > WIRE_LIMITS.maxAddonsPerVehicle) return fail("bad_addons", "Too many add-ons on one vehicle.");
    const seenAddon = new Set<string>();
    const addons: { addonId: string; tierId: string }[] = [];
    for (const ra of rawAddons) {
      if (!isObj(ra) || typeof ra["addonId"] !== "string" || typeof ra["tierId"] !== "string") {
        return fail("bad_addons", "Add-ons were not understood.");
      }
      const def = findAddon(ra["addonId"]);
      if (!def) return fail("unknown_addon", "One of those add-ons does not exist.");
      if (!isSelectable(def)) return fail("addon_unavailable", `${def.name} is not available right now.`);
      const tier = def.tiers.find((t) => t.id === ra["tierId"]);
      if (!tier || tier.priceCents === null) return fail("unknown_addon", `${def.name} does not have that option.`);
      if (seenAddon.has(def.id)) return fail("duplicate_addon", `${def.name} is on the same vehicle twice.`);
      seenAddon.add(def.id);
      addons.push({ addonId: def.id, tierId: tier.id });
    }
    v.addons = addons;

    /* correction: only while the package that carries it is bookable */
    if (rv["correction"] !== undefined && rv["correction"] !== null) {
      const rc = rv["correction"];
      if (!isObj(rc) || typeof rc["tierId"] !== "string" || typeof rc["coatingId"] !== "string") {
        return fail("bad_correction", "Correction options were not understood.");
      }
      const host = findPackage("showroom-exterior");
      if (!host || host.comingSoon) {
        return fail("not_bookable_yet", "Paint correction is not bookable yet. You can register interest.");
      }
      if (!findCorrectionTier(rc["tierId"]) || !findCoatingTerm(rc["coatingId"])) {
        return fail("unknown_correction", "That correction option does not exist.");
      }
      v.correction = {
        tierId: rc["tierId"],
        coatingId: rc["coatingId"],
        ...(rc["noGarage"] === true ? { noGarage: true } : {}),
      };
    }

    if (rv["stain"] !== undefined && rv["stain"] !== null) {
      const stain = stainAnswers(rv["stain"]);
      if (!stain || kind !== "advice" || rawVehicles.length !== 1 || addons.length || v.correction ||
          packageIds.length > 1 || packageIds.some((id) => !STAIN_VISIT.interiors.includes(id))) {
        return fail("bad_stain", "The stain questions were not understood.");
      }
      v.stain = stain;
    }

    const has = Boolean(packageIds.length || addons.length || v.correction);
    if (has) anything = true;
    bare.push(!has);
    vehicles.push(v);
  }
  // The one cart that is allowed to be empty. Everything else with nothing
  // in it is a bug or a poke at the endpoint.
  if (!anything && kind !== "advice") return fail("empty_cart", "Pick at least one service.");
  const small = kind === "booking" ? belowMinimum(vehicles) : null;
  if (small) return fail("below_minimum", small);
  // A vehicle with nothing on it beside one that has something still counted
  // as a second vehicle, so it took the multi-vehicle discount off the real
  // one (validation pass 1, November 16). The booking form no longer sends
  // one. From a hand-made request or a tab opened before a deploy, it is
  // left out rather than refused: a refusal from the old code reached
  // nobody, and the time stayed sellable (validation pass 3). Help me decide
  // keeps every vehicle: the one with nothing on it is the one to advise on,
  // and nothing is priced.
  const droppedVehicles: number[] = [];
  if (anything && kind !== "advice" && bare.some(Boolean)) {
    // Said in Elijah's email: the request's own screen may have shown a
    // two-vehicle price (validation pass 4).
    bare.forEach((b, i) => { if (b) droppedVehicles.push(i + 1); });
    for (let i = vehicles.length - 1; i >= 0; i--) if (bare[i]) vehicles.splice(i, 1);
  }

  /* ---- slot ---- */
  let slot: number | null = null;
  const rawSlot = cart["slot"];
  const badTime = (t: unknown) =>
    typeof t !== "number" || !Number.isFinite(t) ? fail("bad_slot", "That time was not understood.")
      : t <= opts.nowMs ? fail("slot_in_past", "That time has already passed. Pick another.")
      : t > opts.nowMs + WIRE_LIMITS.maxDaysAhead * DAY ? fail("slot_too_far", "That is further ahead than we book online. Ask us.")
      : null;
  if (rawSlot !== undefined && rawSlot !== null) {
    const bad = badTime(rawSlot);
    if (bad) return bad;
    slot = Math.round(rawSlot as number);
  }
  if (kind === "inquiry" && slot !== null) {
    return fail("inquiry_has_slot", "A request cannot carry a fixed time.");
  }
  let arrivalLateMin = 0;
  const rawLate = cart["arrivalLateMin"];
  if (rawLate !== undefined && rawLate !== null && rawLate !== 0) {
    if (typeof rawLate !== "number" || !Number.isFinite(rawLate) || rawLate < 0 || rawLate > WIRE_LIMITS.maxArrivalLateMin) {
      return fail("bad_arrival", "That time was not understood.");
    }
    if (slot !== null) arrivalLateMin = Math.round(rawLate);
  }

  /* ---- payment mode drives payInFull, nothing else does ---- */
  const payInFull = opts.mode === "pay_now";
  if (payInFull && slot === null) {
    return fail("inquiry_cannot_prepay", "We do not take payment in full for a time that is not confirmed yet.");
  }
  // There is no price yet, so there is nothing to pay in full. Charging for a
  // recommendation nobody has seen is not a thing we would ever want to do by
  // accident.
  if (payInFull && kind === "advice") {
    return fail("advice_cannot_prepay", "We do not take payment before we have recommended anything.");
  }

  /* ---- visits ---- */
  let visits: number | undefined;
  if (cart["visits"] !== undefined && cart["visits"] !== null) {
    const n = cart["visits"];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > vehicles.length) {
      return fail("bad_visits", "Separate visits were not understood.");
    }
    visits = n;
  }
  let laterSlots: number[] | undefined;
  const rawLater = cart["laterSlots"];
  if (rawLater !== undefined && rawLater !== null) {
    // Every vehicle has a time or none of them do. A vehicle left out above
    // leaves the count wrong, so it is refused rather than booked half right.
    if (!Array.isArray(rawLater) || !rawLater.length || kind !== "booking" || slot === null ||
        rawLater.length !== vehicles.length - 1 || visits !== vehicles.length) {
      return fail("bad_visits", "Separate visits were not understood.");
    }
    for (const t of rawLater) {
      const bad = badTime(t);
      if (bad) return bad;
    }
    laterSlots = rawLater.map((t) => Math.round(t as number));
  }

  /* ---- promo ---- */
  let promoCode: string | null = null;
  if (cart["promoCode"] !== undefined && cart["promoCode"] !== null) {
    const code = str(cart["promoCode"], WIRE_LIMITS.maxPromo);
    if (code === null) return fail("bad_promo", "That promo code is too long to be one of ours.");
    // The interior is already discounted on a stain visit: one discount, never two.
    promoCode = vehicles[0]?.stain ? null : code || null;
  }

  /* ---- a one-offer ad page ----
   * Only an offer that is on, and only for exactly what it sells: anything
   * else is refused, so nobody is booked at a price they were not shown. */
  let offer: string | undefined;
  let thirdRow = false;
  if (cart["offer"] !== undefined && cart["offer"] !== null) {
    const o = liveOffer(cart["offer"]);
    if (!o) return fail("offer_unavailable", "This offer isn't available right now.");
    const v = vehicles[0]!;
    // A request for a time (inquiry) is fine: nothing is charged for one.
    if (kind === "advice" || vehicles.length !== 1 || v.packageIds?.join() !== o.packageId || v.addons?.length || v.correction) {
      return fail("offer_mismatch", "This offer covers one vehicle and one service.");
    }
    offer = o.id;
    if (typeof cart["thirdRow"] !== "boolean") return fail("offer_third_row", "Tell us whether the vehicle has a third row.");
    // The answer sets the size, whatever size was sent.
    thirdRow = cart["thirdRow"];
    if (thirdRow) v.sizeId = THIRD_ROW_SIZE.id;
    else delete v.sizeId;
    promoCode = null;
  }

  /* ---- arrival source, for the rush fee rules ---- */
  let source: string | null = null;
  if (typeof cart["source"] === "string") source = sourceKey(cart["source"]) || null;

  /* ---- address, and the ZIP that tax and travel come from ---- */
  let address: WireAddress | null = null;
  let zip: string | null = null;
  const rawAddr = cart["address"];
  if (rawAddr !== undefined && rawAddr !== null) {
    if (!isObj(rawAddr)) return fail("bad_address", "The address was not understood.");
    const line1 = str(rawAddr["line1"], WIRE_LIMITS.maxLine1);
    const city = str(rawAddr["city"], WIRE_LIMITS.maxCity);
    const region = str(rawAddr["region"] ?? "", WIRE_LIMITS.maxRegion);
    const z = str(rawAddr["zip"], 10);
    if (line1 === null || city === null || region === null || z === null) {
      return fail("bad_address", "Part of the address is too long.");
    }
    address = { line1, city, region, zip: z };
    zip = z;
  }
  if (opts.requireAddress !== false) {
    if (!address || !address.line1 || !address.city) {
      return fail("missing_address", "We need the address the vehicle will be at.");
    }
  }
  if (zip === null && typeof cart["zip"] === "string") zip = cart["zip"].trim();
  if (opts.requireAddress !== false || zip !== null) {
    if (!zip || !/^\d{5}$/.test(zip)) return fail("bad_zip", "We need a 5 digit ZIP so we can work out tax and travel.");
    if (!WIRE_LIMITS.zipPattern.test(zip)) {
      return fail("zip_out_of_area", "That ZIP is outside the area we can drive to. Ask us if you think that is wrong.");
    }
  }

  /* ---- contact ---- */
  let contact: WireContact = { name: "", phone: "" };
  const rawContact = body["contact"];
  if (opts.requireContact !== false || rawContact !== undefined) {
    if (!isObj(rawContact)) return fail("missing_contact", "We need a name and a phone number.");
    const name = str(rawContact["name"], WIRE_LIMITS.maxName);
    if (!name) return fail("bad_name", "We need your name.");
    const phone = normalisePhone(rawContact["phone"]);
    if (!phone) return fail("bad_phone", "That does not look like a US phone number.");
    contact = { name, phone };
    if (rawContact["email"] !== undefined && rawContact["email"] !== null && rawContact["email"] !== "") {
      const email = str(rawContact["email"], WIRE_LIMITS.maxEmail);
      if (!email || !EMAIL.test(email)) return fail("bad_email", "That email address does not look right.");
      contact.email = email.toLowerCase();
    }
  }

  /* ---- consent, carried through for the record ---- */
  const consent: WireConsent = {};
  const rawConsent = body["consent"];
  if (isObj(rawConsent)) {
    if (typeof rawConsent["termsVersion"] === "string") consent.termsVersion = rawConsent["termsVersion"].slice(0, 20);
    if (typeof rawConsent["sms"] === "boolean") consent.sms = rawConsent["sms"];
    if (typeof rawConsent["marketing"] === "boolean") consent.marketing = rawConsent["marketing"];
    if (typeof rawConsent["media"] === "boolean") consent.media = rawConsent["media"];
    if (rawConsent["mandateAccepted"] === true) consent.mandateAccepted = true;
  }

  const clean: WireCart = {
    vehicles,
    zip,
    slot,
    kind,
    ...(arrivalLateMin ? { arrivalLateMin } : {}),
    ...(visits !== undefined ? { visits } : {}),
    ...(laterSlots ? { laterSlots } : {}),
    ...(promoCode ? { promoCode } : {}),
    ...(offer ? { offer, thirdRow } : {}),
    ...(source ? { source } : {}),
    ...(address ? { address } : {}),
    payInFull,
  };

  return { ok: true, booking: { cart: clean, contact, consent, kind, payInFull, ...(droppedVehicles.length ? { droppedVehicles } : {}) } };
}

/** The drive cap, applied after the server has measured. */
export function driveTooFar(oneWayMinutes: number | null | undefined): boolean {
  return typeof oneWayMinutes === "number" && oneWayMinutes > MAX_ONE_WAY_MINUTES;
}
