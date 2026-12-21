/**
 * The one-offer booking pages for paid ads (config/ad-offers.json). One
 * template, one page per offer; render-offers.mjs writes them, and
 * stamp-assets.mjs and build-dist.mjs list them through the functions below.
 *
 * Every price, checklist line and size comes from the catalog and the
 * settings. The page has no menu and no other package: Book now opens the
 * site's own booking form (js/funnel.js, <html data-offer>).
 */
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_RULES, OFFERS, SEED_CATALOG, componentsOf, findPackage } from "../../netlify/functions/_pricing.mjs";
import { renderPart, root } from "./chrome.mjs";
import { isPreviewBuild } from "./locations.mjs";

const fileOf = (o) => `${o.page}.html`;

/** Every offer's page, on or off: what the build writes and stamps. */
export const offerPages = () => OFFERS.map(fileOf);
/** What goes into dist/: an offer that is off reaches previews only, like a draft page (locations.mjs). */
export const offerDistPages = (env = process.env, offers = OFFERS) =>
  offers.filter((o) => o.active || isPreviewBuild(env)).map(fileOf);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dollars = (cents) => "$" + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const list = (items) => items.map((t) => `<li>${esc(t)}</li>`).join("\n          ");

function photo(pair, side) {
  const base = `images/ba-${pair.slug}-${side}`;
  const alt = side === "before" ? pair.altBefore : pair.altAfter;
  return `<figure>
          <picture><source type="image/webp" srcset="${base}-420.webp 420w, ${base}-760.webp 760w" sizes="(min-width: 1000px) 260px, 45vw" /><img src="${base}-760.jpg" alt="${esc(alt)}" width="760" height="570" /></picture>
          <figcaption>${side === "before" ? "Before" : "After"}</figcaption>
        </figure>`;
}

const hour = (min) => `${min / 60 > 12 ? min / 60 - 12 : min / 60}${min >= 720 ? "pm" : "am"}`;

/** What travel and the timing fees add, from the pricing rules. The page's own line above says tax. */
export function extras(r = DEFAULT_RULES) {
  const s = r.surcharge, days = r.window.minLeadDays;
  const soon = days < 1 ? "" : days === 1 ? "today" : days === 2 ? "today or tomorrow" : `the next ${days} days`;
  return [
    `Travel: free for the first ${r.mileage.freeMinutes} minutes of drive time, then by the drive`,
    `Starts before ${hour(s.earlyBeforeMinutes)} or from ${hour(s.lateFromMinutes)}: ${s.timeOfDayBp / 100}%`,
    ...(soon ? [`Booking for ${soon}: ${s.priorityBp / 100}%`] : []),
  ];
}

export function offerHtml(offer) {
  const pkg = findPackage(offer.packageId);
  const gallery = JSON.parse(fs.readFileSync(path.join(root, "data/gallery.json"), "utf8"));
  const pair = gallery.pairs.find((p) => p.slug === offer.photo && p.reviewed !== false);
  if (!pair) throw new Error(`config/ad-offers.json: ${offer.id}: no checked photo pair called "${offer.photo}" in data/gallery.json`);
  const values = {
    id: offer.id,
    name: esc(offer.name),
    lead: esc(offer.lead),
    price: dollars(offer.priceCents),
    usual: offer.priceCents < pkg.priceCents ? ` <span class="lo-usual">Usually <s>${dollars(pkg.priceCents)}</s></span>` : "",
    included: list(componentsOf(pkg, SEED_CATALOG).filter((c) => offer.includes.includes(c.id)).map((c) => c.name)),
    notincluded: list(pkg.notIncluded ?? []),
    extras: list(extras()),
    before: photo(pair, "before"),
    after: photo(pair, "after"),
    // Only what the photo shows: the gallery's caption also names the package
    // that job was, which may not be the one this page sells.
    caption: esc(pair.caption.split(",")[0]),
    head: renderPart("HEAD", {}),
    scripts: renderPart("SCRIPTS", {}),
  };
  return fs.readFileSync(path.join(root, "web/templates/offer.html"), "utf8").replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in values)) throw new Error(`offer.html: no value for ${m}`);
    return values[k];
  });
}
