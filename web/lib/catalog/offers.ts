/**
 * The one-offer booking pages for paid ads (config/ad-offers.json).
 *
 * The browser sends an offer's id, never its price. The page, the form and
 * the server all read the price here, and the server only honours an offer
 * that is switched on (liveOffer). The file is checked when this module
 * loads, so a mistake fails the build instead of reaching customers.
 */
import raw from "../../../config/ad-offers.json" with { type: "json" };
import { VEHICLE_SIZES, findPackage } from "./seed.js";

export interface Offer {
  id: string;
  /** The page's file name without .html, e.g. "lp-full-interior". */
  page: string;
  /** What the ad calls it. */
  name: string;
  packageId: string;
  /** What the package costs with this offer, the same for every size of vehicle. */
  priceCents: number;
  /**
   * Added to the visit. The page doesn't ask the size (owner, December 21), so
   * the calendar always holds the time the largest vehicle needs.
   */
  extraMin: number;
  active: boolean;
  lead: string;
  /** The package's checklist lines the page shows. */
  includes: string[];
  /** Plainer words for those lines, on this page only (owner, December 22). Shown instead of them. */
  words?: string[];
  /** A pair's slug in data/gallery.json (checked by web/scripts/offers.mjs). */
  photo: string;
}

const FIELDS = ["id", "page", "name", "package", "priceDollars", "active", "lead", "includes", "words", "photo"];

export function checkOffers(input: unknown): Offer[] {
  const bad = (where: string, what: string): never => {
    throw new Error(`config/ad-offers.json: ${where}: ${what}`);
  };
  const list = (input as { offers?: unknown } | null)?.offers;
  if (!Array.isArray(list)) return bad("offers", "must be a list");
  const ids = new Set<string>();
  const pages = new Set<string>();
  return list.map((entry, i) => {
    const o = (entry ?? {}) as Record<string, unknown>;
    const where = typeof o["id"] === "string" ? o["id"] : `offer ${i + 1}`;
    for (const k of Object.keys(o)) if (!FIELDS.includes(k)) bad(where, `unknown field "${k}" (use ${FIELDS.join(", ")})`);
    const text = (k: string): string => {
      const v = o[k];
      return typeof v === "string" && v.trim() ? v.trim() : bad(where, `needs ${k}`);
    };
    const id = text("id");
    const page = text("page");
    if (!/^[a-z0-9-]{1,40}$/.test(id)) bad(where, "id must be lowercase letters, digits and dashes");
    // netlify.toml sends noindex for /lp-*, so the prefix is not optional.
    if (!/^lp-[a-z0-9-]+$/.test(page)) bad(where, "page must start with lp-");
    if (ids.has(id) || pages.has(page)) bad(where, "this id or page is listed twice");
    ids.add(id);
    pages.add(page);
    if (typeof o["active"] !== "boolean") bad(where, "active must be true or false");
    const pkg = findPackage(text("package")) ?? bad(where, `no package called "${String(o["package"])}"`);
    if (pkg.comingSoon) bad(where, `${pkg.name} can't be booked yet`);
    const usd = o["priceDollars"];
    if (usd !== undefined && !(typeof usd === "number" && usd > 0 && usd * 100 < pkg.priceCents)) {
      bad(where, `priceDollars must be above 0 and below the usual price ($${pkg.priceCents / 100}); leave it out to charge the usual price`);
    }
    const includes = o["includes"];
    if (!Array.isArray(includes) || !includes.length) return bad(where, "includes must list at least one checklist line");
    for (const c of includes) if (!pkg.componentIds.includes(c as string)) bad(where, `"${String(c)}" is not part of ${pkg.name}`);
    const words = o["words"];
    if (words !== undefined && !(Array.isArray(words) && words.length && words.every((t) => typeof t === "string" && t.trim()))) {
      bad(where, "words must be a list of lines");
    }
    return {
      id, page,
      name: text("name"),
      packageId: pkg.id,
      priceCents: usd === undefined ? pkg.priceCents : Math.round((usd as number) * 100),
      extraMin: Math.max(...VEHICLE_SIZES.map((s) => s.extraMin)),
      active: o["active"] as boolean,
      lead: text("lead"),
      includes: includes as string[],
      ...(words ? { words: words as string[] } : {}),
      photo: text("photo"),
    };
  });
}

export const OFFERS: Offer[] = checkOffers(raw);

/** An offer by id, on or off: what the page shows. */
export const findOffer = (id: unknown): Offer | undefined => OFFERS.find((o) => o.id === id);

/** An offer by id, only while it is on: what may be charged. */
export const liveOffer = (id: unknown): Offer | undefined => OFFERS.find((o) => o.id === id && o.active);
