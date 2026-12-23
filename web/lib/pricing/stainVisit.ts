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

export interface StainAnswers { spots: string; severe: boolean }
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
  if (!(cfg.interiorOffPercent >= 0 && cfg.interiorOffPercent <= 100)) bad("interiorOffPercent must be 0 to 100");
  for (const id of cfg.interiors) if (findPackage(id)?.category !== "interior") bad(`"${id}" is not an interior package`);
  return cfg;
}
export const STAIN_VISIT = readStainVisit(raw);

/** The answers as we know them, or null when one is missing or made up. */
export function stainAnswers(x: unknown): StainAnswers | null {
  const a = x as { spots?: unknown; severe?: unknown } | null | undefined;
  return a && STAIN_VISIT.spots.some((s) => s.id === a.spots) && typeof a.severe === "boolean"
    ? { spots: a.spots as string, severe: a.severe } : null;
}

/** An added interior's price for this size, before and after the discount. */
export function stainInterior(packageId: string, sizeId?: string | null) {
  const p = findPackage(packageId);
  if (!p || !STAIN_VISIT.interiors.includes(p.id)) return null;
  const listCents = p.priceCents + (sizeId ? vehicleSize(sizeId)?.upchargeCents ?? 0 : 0);
  return { id: p.id, name: p.name, listCents, priceCents: listCents - Math.round((listCents * STAIN_VISIT.interiorOffPercent) / 100) };
}

/** The range for these answers, and the interior with it, if any. Null until both questions are answered. */
export function stainEstimate(job: StainJob) {
  const a = stainAnswers(job.stain);
  if (!a) return null;
  const c = STAIN_VISIT;
  const low = (a.severe ? c.severeDollars : c.typicalDollars) + c.spots.find((s) => s.id === a.spots)!.dollars;
  return {
    lowCents: low * 100, highCents: (low + c.rangeDollars) * 100,
    /** It can pass the usual range, so there is no top price to show: they talk to us. */
    custom: low + c.rangeDollars >= c.topDollars,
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
/** The same, or how to reach us when it may need a custom quote. */
export const stainNext = (e: { custom: boolean }, phone: string) => e.custom ? STAIN_VISIT.customText.replace("{phone}", phone) : STAIN_NEXT;
export const STAIN_FEES = "Any travel, weekend or rush fee, and sales tax, are added.";
