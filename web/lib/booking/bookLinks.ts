/**
 * What a Book link carries into /book, and how it is written in the address
 * (config/booking-page.json bookLinkParams; Emmett, November 14: "not hardcoded
 * but driven by configurable settings"). The browser (funnel.js), the build
 * (web/scripts/book-links.mjs) and the home page's service buttons all use
 * this one table. Which values are allowed comes from the catalog itself.
 */
import raw from "../../../config/booking-page.json" with { type: "json" };
import { SEED_CATALOG, findPackage } from "../catalog/seed.js";
import { findAddon } from "../catalog/addons.js";
import { stainType } from "../pricing/stainVisit.js";

export type ArrivalKind = "package" | "interest" | "addon" | "intent" | "browse";
const KINDS: ArrivalKind[] = ["package", "interest", "addon", "intent", "browse"];

function load(): Record<ArrivalKind, string> {
  const p = (raw as { bookLinkParams?: Record<string, unknown> }).bookLinkParams;
  if (!p || typeof p !== "object") throw new Error("config/booking-page.json: bookLinkParams is missing");
  const out = {} as Record<ArrivalKind, string>;
  const seen = new Set<string>();
  for (const k of KINDS) {
    const v = p[k];
    if (typeof v !== "string" || !/^[a-z][a-z0-9_-]{0,19}$/.test(v)) {
      throw new Error(`config/booking-page.json: bookLinkParams.${k} must be a short lowercase word`);
    }
    if (seen.has(v)) throw new Error(`config/booking-page.json: bookLinkParams uses "${v}" twice`);
    seen.add(v);
    out[k] = v;
  }
  return out;
}

export const BOOK_LINK_PARAMS: Record<ArrivalKind, string> = load();
/** The word for which kind of stain, beside addon=stain (config/stain-visit.json types). */
export const STAIN_TYPE_PARAM = "stain";
if (Object.values(BOOK_LINK_PARAMS).includes(STAIN_TYPE_PARAM)) throw new Error(`config/booking-page.json: bookLinkParams can't use "${STAIN_TYPE_PARAM}"`);

/** What a link can choose: the catalog's own package categories, and glass, which has no package. */
export const BOOK_INTENTS: string[] = [...new Set<string>(SEED_CATALOG.packages.map((p) => p.category)), "glass"];

/** Is this a value the kind accepts? Packages and interests are real catalog ids. */
export function arrivalValueOk(kind: ArrivalKind, id: string): boolean {
  if (kind === "browse") return id === "1";
  if (kind === "intent") return BOOK_INTENTS.includes(id);
  // An extra that can be booked today, never one that is only listed.
  if (kind === "addon") return Boolean(findAddon(id) && !findAddon(id)!.unavailable);
  return Boolean(findPackage(id));
}

/** "?package=full-interior", or "" for nothing. */
export function arrivalQuery(kind: ArrivalKind | null, id = "1"): string {
  if (!kind || !arrivalValueOk(kind, id)) return "";
  return `?${BOOK_LINK_PARAMS[kind]}=${encodeURIComponent(id)}`;
}

/**
 * An interior added to a stain visit, from the stain page: the one link that
 * carries two things (Elijah, December 22: 20% off an interior added to one).
 */
export function arrivalStainWith(packageId: string): string {
  return `${arrivalQuery("package", packageId)}&${BOOK_LINK_PARAMS.addon}=stain`;
}

/** A stain visit for one kind of stain: "?addon=stain&stain=head-rest". */
export function arrivalStainType(id: string): string {
  return `${arrivalQuery("addon", "stain")}${stainType(id) ? `&${STAIN_TYPE_PARAM}=${id}` : ""}`;
}

/** The first thing an address carries, read back the same way. */
export function parseArrival(search: string): { kind: ArrivalKind; id: string; addon?: string; stain?: string } | null {
  const q = new URLSearchParams(search || "");
  for (const k of KINDS) {
    const v = q.get(BOOK_LINK_PARAMS[k]);
    if (v !== null && arrivalValueOk(k, v)) {
      const stain = k === "addon" && v === "stain" ? stainType(q.get(STAIN_TYPE_PARAM))?.id : undefined;
      if (stain) return { kind: k, id: v, stain };
      return k === "package" && q.get(BOOK_LINK_PARAMS.addon) === "stain" ? { kind: k, id: v, addon: "stain" } : { kind: k, id: v };
    }
  }
  return null;
}
