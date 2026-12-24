import raw from "../../../config/sales-tax.json" with { type: "json" };

/**
 * Sales tax.
 *
 * Ohio taxes "washing, cleaning, waxing, polishing or painting a motor
 * vehicle" as a service under ORC 5739.01, so detailing IS taxable here. The
 * only carve-out is coin-operated self-service equipment, which does not
 * apply to us.
 *
 * Rates are keyed by county and carry the year they were verified, because
 * county piggyback rates change and a stale rate is a liability in both
 * directions. `ratesStaleAfter` drives an admin warning rather than silently
 * charging last year's number.
 *
 * THIS IS NOT TAX ADVICE. Elijah should confirm nexus, taxability of travel
 * fees, and these rates with a CPA before the first live charge.
 */

export type TaxState = "OH" | "KY" | "IN";

export interface CountyTaxRate {
  /** Lowercase county name, no "County" suffix. */
  county: string;
  state: "OH" | "KY" | "IN";
  /** Combined state + county rate in basis points. 780 = 7.80%. */
  rateBp: number;
  /** Calendar year this rate was last verified. */
  verifiedYear: number;
}

export interface TaxTable {
  rates: CountyTaxRate[];
  /** ZIP prefix to county, for the common cases in the service area. */
  zipToCounty: Record<string, { county: string; state: "OH" | "KY" | "IN" }>;
  /** Rate used when a ZIP is not in the table. */
  fallbackRateBp: number;
  ratesStaleAfter: number;
}

/** Every rate and where it came from: config/sales-tax.json. */
export const SALES_TAX = raw as {
  checked: string;
  ratesYear: number;
  states: Record<TaxState, { name: string; website: boolean; byCounty: boolean; ratesSource: string; lawSource: string; says: string; register: string }>;
  splitZips: string[];
  rates: { state: TaxState; county: string; rateBp: number; from: string }[];
};

/** The rate in force on a day (YYYY-MM-DD): the newest row that has started. */
export function rateOn(state: TaxState, county: string, day: string, rates = SALES_TAX.rates): number | null {
  const rows = rates.filter((r) => r.state === state && r.county === county).sort((a, b) => a.from.localeCompare(b.from));
  return (rows.filter((r) => r.from <= day).at(-1) ?? rows[0])?.rateBp ?? null;
}

/*
 * OHIO, from the Department of Taxation, checked December 21, 2026:
 *  - Rates: its Sales and Use Tax Rate Map, "Effective October 2026".
 *    dam.assets.ohio.gov/image/upload/tax.ohio.gov/tax_analysis/tax_data_series/sales_and_use/Salestaxmap.pdf
 *  - Warren County rose from 6.75% to 7.25% on October 1, 2026 (its bulletin:
 *    content.govdelivery.com/accounts/OHTAX/bulletins/422dcc2).
 *  - Which county a ZIP is in: its table of post offices, ZIPs and counties.
 *    dam.assets.ohio.gov/image/upload/tax.ohio.gov/sales_and_use/rate_changes/2024/po_rate_clean_07_24.pdf
 *    (July 2024, the newest that could be opened; its rates are older, so
 *    only its ZIPs and counties are used).
 * Counties can change their rate on the first day of any quarter, so check
 * the map in January, April, July and October, not once a year.
 *
 * One ZIP can cross a county line (45140, 45241, 45244, 45245, 45249 among
 * them). The state's table names one county for each and this follows it; only
 * the address, in the state's Finder (thefinder.tax.ohio.gov), is exact.
 */
export const OHIO_ZIPS: Record<string, string> = {
  hamilton: "45001 45002 45030 45033 45041 45051 45052 45140 45174",
  butler: "45003 45004 45011 45012 45013 45014 45015 45018 45025 45026 45042 45043 45044 45050 45055 45056 45062 45063 45064 45067 45069 45071",
  warren: "45005 45032 45034 45036 45039 45040 45054 45065 45066 45068 45152 45162",
  clermont: "45102 45103 45106 45108 45112 45117 45120 45122 45145 45147 45150 45153 45156 45157 45158 45160 45163 45176",
  brown: "45101 45115 45118 45119 45121 45130 45131 45154 45167 45168 45171",
  clinton: "45107 45113 45114 45138 45146 45148 45159 45164 45166 45169 45177",
  highland: "45110 45123 45132 45133 45135 45142 45155 45172",
  adams: "45105 45144",
  preble: "45070",
};
const ohioZips = Object.fromEntries(
  Object.entries(OHIO_ZIPS).flatMap(([county, zips]) => zips.split(" ").map((z) => ["raw-" + z, { county, state: "OH" as const }])),
);

const today = new Date().toISOString().slice(0, 10);

/** What the booking site charges today. Kentucky and Indiana are one rate statewide. */
export const SEED_TAX_TABLE: TaxTable = {
  ratesStaleAfter: SALES_TAX.ratesYear,
  fallbackRateBp: 780, // Hamilton County, the busiest by far
  rates: [...new Set(SALES_TAX.rates.map((r) => r.state + " " + r.county))].map((k) => {
    const [state, county] = k.split(" ") as [TaxState, string];
    return { county, state, rateBp: SALES_TAX.states[state].website ? rateOn(state, county, today)! : 0, verifiedYear: SALES_TAX.ratesYear };
  }),
  zipToCounty: {
    // Cincinnati, all of it Hamilton County in the state's table
    "452": { county: "hamilton", state: "OH" },
    // Every 450 and 451 ZIP in the state's table, by its own county. The two
    // prefixes only catch a ZIP the table doesn't list.
    ...ohioZips,
    "450": { county: "butler", state: "OH" },
    "451": { county: "clermont", state: "OH" },
    // Montgomery, OH
    "454": { county: "montgomery", state: "OH" },
    // N. Kentucky
    "410": { county: "kenton", state: "KY" },
    "she-41011": { county: "kenton", state: "KY" },
    "raw-41071": { county: "campbell", state: "KY" },
    "raw-41042": { county: "boone", state: "KY" },
    // SE Indiana
    "470": { county: "dearborn", state: "IN" },
  },
};

export interface TaxResult {
  rateBp: number;
  county: string | null;
  state: string | null;
  taxCents: number;
  /** True when we fell back rather than matching the ZIP. Show a note in admin. */
  usedFallback: boolean;
  /** True when the table has not been reviewed for the current year. */
  stale: boolean;
}

/**
 * Resolve a ZIP to a county rate. Exact 5-digit entries win over 3-digit
 * prefixes, so a one-off ZIP can override a whole prefix without restructuring
 * the table.
 */
export function lookupRate(zip: string, table: TaxTable, currentYear: number): {
  rateBp: number;
  county: string | null;
  state: string | null;
  usedFallback: boolean;
  stale: boolean;
} {
  const clean = (zip || "").trim().slice(0, 5);
  const exact = table.zipToCounty["raw-" + clean];
  const prefix = table.zipToCounty[clean.slice(0, 3)];
  const hit = exact ?? prefix;

  const stale = currentYear > table.ratesStaleAfter;

  if (!hit) {
    return { rateBp: table.fallbackRateBp, county: null, state: null, usedFallback: true, stale };
  }
  const row = table.rates.find((r) => r.county === hit.county && r.state === hit.state);
  if (!row) {
    return { rateBp: table.fallbackRateBp, county: hit.county, state: hit.state, usedFallback: true, stale };
  }
  return { rateBp: row.rateBp, county: row.county, state: row.state, usedFallback: false, stale };
}

/**
 * Tax on a taxable base.
 *
 * The base deliberately EXCLUDES nothing by default: in Ohio, charges that are
 * part of the price of a taxable service (including travel billed to the
 * customer) are generally part of the taxable price. Flagged for CPA review
 * rather than quietly excluded, because guessing low creates a liability.
 */
export function computeTax(
  taxableBaseCents: number,
  zip: string,
  table: TaxTable,
  currentYear: number,
): TaxResult {
  const r = lookupRate(zip, table, currentYear);
  return {
    ...r,
    taxCents: Math.round((taxableBaseCents * r.rateBp) / 10_000),
  };
}

// ---- the team app: tax from a job's address ----------------------------------

export interface TaxPlace {
  state: TaxState | "";
  /** Null where the whole state has one rate. */
  county: string | null;
  rateBp: number;
  /** Why the address can't settle it. Then nothing is charged from it: the owner picks. */
  problem: "" | "no_zip" | "state_mismatch" | "outside" | "unknown_zip" | "split_zip";
}

const NAMES: Record<string, TaxState> = { OH: "OH", Ohio: "OH", KY: "KY", Kentucky: "KY", IN: "IN", Indiana: "IN" };
const stateOfZip = (zip: string): TaxState | "" => {
  const n = Number(zip.slice(0, 3));
  return n >= 430 && n <= 459 ? "OH" : n >= 400 && n <= 427 ? "KY" : n >= 460 && n <= 479 ? "IN" : "";
};

/** One the owner picked, or one the ZIP settles. */
export function taxPlace(state: TaxState, county: string | null, day: string): TaxPlace | null {
  const any = SALES_TAX.rates.find((r) => r.state === state && (!SALES_TAX.states[state].byCounty || r.county === county));
  if (!any) return null;
  return { state, county: SALES_TAX.states[state].byCounty ? county : null, rateBp: rateOn(state, any.county, day)!, problem: "" };
}

/**
 * State and county for an address like "1 Sample St, Mason, OH, 45040". Unlike
 * lookupRate it never falls back: what it isn't sure of comes back as a problem.
 */
export function placeFor(address: string, day: string): TaxPlace {
  const none = (problem: TaxPlace["problem"], state: TaxState | "" = ""): TaxPlace => ({ state, county: null, rateBp: 0, problem });
  const text = String(address || "").trim();
  const named = [...text.matchAll(/\b(OH|Ohio|KY|Kentucky|IN|Indiana)\b[\s,.]*(\d{5})\b/g)].at(-1);
  const zip = named?.[2] ?? /\b(\d{5})(?:-\d{4})?(?:,?\s*(?:USA|United States))?$/.exec(text)?.[1];
  if (!zip) return none("no_zip");
  const state = stateOfZip(zip);
  if (!state) return none("outside");
  if (named && NAMES[named[1]!] !== state) return none("state_mismatch");
  if (!SALES_TAX.states[state].byCounty) return taxPlace(state, null, day)!;
  const hit = SEED_TAX_TABLE.zipToCounty["raw-" + zip] ?? (/^45[24]/.test(zip) ? SEED_TAX_TABLE.zipToCounty[zip.slice(0, 3)] : undefined);
  const place = hit && taxPlace(state, hit.county, day);
  if (!place) return none("unknown_zip", state);
  return SALES_TAX.splitZips.includes(zip) ? { ...place, problem: "split_zip" } : place;
}

/** Tax on a price before tax, to the nearest cent (half a cent goes up). */
export const taxOn = (cents: number, rateBp: number) => Math.round((cents * rateBp) / 10_000);
