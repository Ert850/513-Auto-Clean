/**
 * What travel to an area adds, as a range, from the same ZIP drive times and
 * mileage ladder as the estimator and the booking form (Elijah, December 22).
 * Never typed: change the rules and the pages follow.
 */
import { lookupZip, mileageFeeCents, DEFAULT_RULES } from "../../netlify/functions/_pricing.mjs";

const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

export function travelRange(zips) {
  const hits = zips.map((z) => lookupZip(z)).filter(Boolean);
  if (!hits.length) throw new Error(`travel-line: no drive time for ${zips.join(", ")}`);
  const fee = (m) => mileageFeeCents(m, DEFAULT_RULES.mileage);
  return { lo: Math.min(...hits.map((h) => fee(h.minMin))), hi: Math.max(...hits.map((h) => fee(h.maxMin))) };
}

export function rangeText({ lo, hi }) {
  return hi === 0 ? money(0) : lo === hi ? money(hi) : `${money(lo)} to ${money(hi)}`;
}

/** The light line on a city or area page. */
export function travelLine(zips, name) {
  return `        <p class="loc-travel">${rangeText(travelRange(zips))} for travel to ${name.replace(/&/g, "&amp;")}. Your exact figure comes from your address when you book.</p>`;
}
