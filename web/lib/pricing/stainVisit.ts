/**
 * The stain visit: a stain booked on its own, or with an interior added
 * (Elijah, December 22). The stain part is a range, never a total: the owner
 * confirms the price from photos. Every number is in config/stain-visit.json.
 *
 * On the wire it is an "advice" booking (a real time, nothing priced) with
 * the answers on its one vehicle, so everything that already holds for Help
 * me decide holds here: no card, no promo code, no TOTAL line.
 */
import raw from "../../../config/stain-visit.json" with { type: "json" };
import { findAddon } from "../catalog/addons.js";
import { findPackage, vehicleSize } from "../catalog/seed.js";

/** `type`: the kind of stain picked (config types), when one was. */
export interface StainAnswers { spots: string; severe: boolean; type?: string }
/** flatDollars: a set price. severe and spots: the answers this kind already gives. */
export interface StainType { id: string; label: string; flatDollars?: number; severe?: boolean; spots?: string }
export interface StainJob { stain?: StainAnswers | undefined; sizeId?: string | null | undefined; packageIds?: readonly string[] | undefined }

export function readStainVisit(cfg: typeof raw) {
  const bad = (why: string): never => { throw new Error(`config/stain-visit.json: ${why}`); };
  const { floorDollars: floor, typicalDollars: typical, severeDollars: severe, topDollars: top, rangeDollars: range } = cfg;
  for (const n of [floor, typical, severe, top, range, ...cfg.spots.map((s) => s.dollars)]) {
    if (!Number.isInteger(n) || n < 0) bad("every price must be a whole number of dollars");
  }
  if (!(floor <= typical && typical <= severe && severe + range <= top && range > 0)) bad("floor, typical, severe and top must go up, with room for the range");
  if (!cfg.talk || !cfg.customText.includes("{phone}")) bad("talk needs words, and customText needs {phone}");
  if (!cfg.spots.length || new Set(cfg.spots.map((s) => s.id)).size !== cfg.spots.length) bad("spots need an id each");
  const types: StainType[] = cfg.types;
  if (new Set(types.map((t) => t.id)).size !== types.length) bad("types need an id each");
  for (const t of types) {
    if (!/^[a-z][a-z0-9-]*$/.test(t.id) || !t.label) bad(`type "${t.id}" needs a lowercase id and a label`);
    if (t.flatDollars !== undefined && !(Number.isInteger(t.flatDollars) && t.flatDollars >= floor && t.flatDollars <= top)) bad(`type "${t.id}": flatDollars must be between floor and top`);
    if (t.spots !== undefined && !cfg.spots.some((s) => s.id === t.spots)) bad(`type "${t.id}": no spots answer "${t.spots}"`);
  }
  if (!(cfg.interiorOffPercent >= 0 && cfg.interiorOffPercent <= 100)) bad("interiorOffPercent must be 0 to 100");
  for (const id of cfg.interiors) if (findPackage(id)?.category !== "interior") bad(`"${id}" is not an interior package`);
  return cfg;
}
export const STAIN_VISIT = readStainVisit(raw);

/** A kind of stain by its id, or undefined. */
export const stainType = (id: unknown): StainType | undefined => (STAIN_VISIT.types as StainType[]).find((t) => t.id === id);

/**
 * The answers as we know them, or null when one is missing or made up. A kind
 * with a set price asks nothing, so its answers are always the same.
 */
export function stainAnswers(x: unknown): StainAnswers | null {
  const a = x as { spots?: unknown; severe?: unknown; type?: unknown } | null | undefined;
  if (!a) return null;
  const type = stainType(a.type);
  if (a.type !== undefined && a.type !== null && !type) return null;
  if (type?.flatDollars) return { spots: STAIN_VISIT.spots[0]!.id, severe: false, type: type.id };
  return STAIN_VISIT.spots.some((s) => s.id === a.spots) && typeof a.severe === "boolean"
    ? { spots: a.spots as string, severe: a.severe, ...(type ? { type: type.id } : {}) } : null;
}

/** An added interior's price for this size, before and after the discount. */
export function stainInterior(packageId: string, sizeId?: string | null) {
  const p = findPackage(packageId);
  if (!p || !STAIN_VISIT.interiors.includes(p.id)) return null;
  const listCents = p.priceCents + (sizeId ? vehicleSize(sizeId)?.upchargeCents ?? 0 : 0);
  return { id: p.id, name: p.name, listCents, priceCents: listCents - Math.round((listCents * STAIN_VISIT.interiorOffPercent) / 100) };
}

/** The range (or the set price) for these answers, and the interior with it, if any. Null until the questions are answered. */
export function stainEstimate(job: StainJob) {
  const a = stainAnswers(job.stain);
  if (!a) return null;
  const c = STAIN_VISIT;
  const type = stainType(a.type), flat = type?.flatDollars;
  const low = flat ?? (a.severe ? c.severeDollars : c.typicalDollars) + c.spots.find((s) => s.id === a.spots)!.dollars;
  const high = flat ?? low + c.rangeDollars;
  return {
    lowCents: low * 100, highCents: high * 100,
    /** One set price (a head rest), not a range. */
    flat: flat !== undefined,
    type: type?.label ?? null,
    /** It can pass the usual range, so there is no top price to show: they talk to us. */
    custom: flat === undefined && high >= c.topDollars,
    interior: job.packageIds?.[0] ? stainInterior(job.packageIds[0], job.sizeId) : null,
  };
}

/**
 * How long the visit holds: `holdMin` (the Help me decide hold) on its own;
 * with an interior, that interior plus the catalog's longest stain time.
 */
export function stainMinutes(job: StainJob, holdMin: number): number {
  const p = job.packageIds?.[0] ? findPackage(job.packageIds[0]) : undefined;
  if (!p) return holdMin;
  const stain = Math.max(...findAddon("stain")!.tiers.map((t) => t.durationMin));
  return Math.max(holdMin, p.durationMin + (vehicleSize(job.sizeId ?? "")?.extraMin ?? 0) + stain);
}

/** What the customer reads wherever the price would be. Every screen and email uses it. */
export const STAIN_NEXT = "We\u2019ll confirm the price after your photos, before we start.";
export const STAIN_FLAT_NEXT = "That\u2019s a set price for the stain work.";
/** The same, or how to reach us when it may need a custom quote. */
export const stainNext = (e: { custom: boolean; flat?: boolean }, phone: string) => e.flat ? STAIN_FLAT_NEXT : e.custom ? STAIN_VISIT.customText.replace("{phone}", phone) : STAIN_NEXT;
export const STAIN_FEES = "Any travel, weekend or rush fee, and sales tax, are added.";
