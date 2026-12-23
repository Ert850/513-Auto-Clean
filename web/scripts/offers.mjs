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
import { AD_TERMS_COVER, DEFAULT_RULES, OFFERS, REPO_PHONE, SEED_CATALOG, componentsOf, findPackage } from "../../netlify/functions/_pricing.mjs";
import { renderPart, root } from "./chrome.mjs";
import { isPreviewBuild } from "./locations.mjs";

const fileOf = (o) => `${o.page}.html`;

/** The one page with every offer as a choice (web/templates/offer-choices.html). */
export const CHOICES_PAGE = "lp-offers.html";
/** It offers what is switched on; with nothing on (and on previews), everything, and then it is never live. */
const choices = (env, offers) => {
  const on = offers.filter((o) => o.active);
  return isPreviewBuild(env) || !on.length ? offers : on;
};
export const choicesDistPages = (env = process.env, offers = OFFERS) => (offerDistPages(env, offers).length ? [CHOICES_PAGE] : []);

/** Every offer's page, on or off: what the build writes and stamps. */
export const offerPages = () => OFFERS.map(fileOf);
/** What goes into dist/: an offer that is off reaches previews only, like a draft page (locations.mjs). */
export const offerDistPages = (env = process.env, offers = OFFERS) =>
  offers.filter((o) => o.active || isPreviewBuild(env)).map(fileOf);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dollars = (cents) => "$" + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
/** What is not in the price, said beside it. */
const adds = "Tax and travel fee added." + (DEFAULT_RULES.surcharge.weekendCents ? ` Friday to Sunday adds ${dollars(DEFAULT_RULES.surcharge.weekendCents)}.` : "");
const list = (items) => items.map((t) => `<li>${esc(t)}</li>`).join("\n          ");

function photo(pair, side) {
  const base = `images/ba-${pair.slug}-${side}`;
  const alt = side === "before" ? pair.altBefore : pair.altAfter;
  return `<figure>
          <picture><source type="image/webp" srcset="${base}-420.webp 420w, ${base}-760.webp 760w" sizes="(min-width: 1000px) 260px, 45vw" /><img src="${base}-760.jpg" alt="${esc(alt)}" width="760" height="570" /></picture>
          <figcaption>${side === "before" ? "Before" : "After"}</figcaption>
        </figure>`;
}

/** The form may only pre-tick texts and photos once the terms page says agreeing covers them. */
export function checkTerms(cover = AD_TERMS_COVER, terms = fs.readFileSync(path.join(root, "terms.html"), "utf8")) {
  if (cover && terms.includes("The question is not pre-ticked")) {
    throw new Error("config/ad-offers.json: termsCoverPhotos is true, but terms.html still says photos are asked separately");
  }
}

/** What one offer says, wherever it is shown. */
function offerValues(offer) {
  const pkg = findPackage(offer.packageId);
  const gallery = JSON.parse(fs.readFileSync(path.join(root, "data/gallery.json"), "utf8"));
  const pair = gallery.pairs.find((p) => p.slug === offer.photo && p.reviewed !== false);
  if (!pair) throw new Error(`config/ad-offers.json: ${offer.id}: no checked photo pair called "${offer.photo}" in data/gallery.json`);
  return {
    id: offer.id,
    name: esc(offer.name),
    phone: REPO_PHONE.display,
    tel: REPO_PHONE.e164,
    lead: esc(offer.lead),
    price: dollars(offer.priceCents),
    usual: offer.priceCents < pkg.priceCents ? ` <span class="lo-usual">Usually <s>${dollars(pkg.priceCents)}</s></span>` : "",
    adds,
    included: list(offer.words ?? componentsOf(pkg, SEED_CATALOG).filter((c) => offer.includes.includes(c.id)).map((c) => c.name)),
    notincluded: list(offer.notIncluded ?? pkg.notIncluded ?? []),
    before: photo(pair, "before"),
    after: photo(pair, "after"),
    // Only what the photo shows: the gallery's caption also names the package
    // that job was, which may not be the one this page sells.
    caption: esc(pair.caption.split(",")[0]),
    head: renderPart("HEAD", {}),
    scripts: renderPart("SCRIPTS", {}),
  };
}

function fill(template, values) {
  return fs.readFileSync(path.join(root, "web/templates", template), "utf8").replace(/\{\{(\w+)\}\}/g, (m, k) => {
    if (!(k in values)) throw new Error(`${template}: no value for ${m}`);
    return values[k];
  });
}

export function offerHtml(offer) {
  checkTerms();
  return fill("offer.html", offerValues(offer));
}

/** The FAQ page's own answers to these, in this order: the ones that hold for every offer. */
const QUESTIONS = ["Do you really come", "What do you need from me", "without my water or power", "not happy with the result", "Are you insured"];
function faq() {
  const html = fs.readFileSync(path.join(root, "faq.html"), "utf8");
  const items = [...html.matchAll(/<summary>([\s\S]*?)<span class="q-ic">[\s\S]*?<div class="faq-a">([\s\S]*?)<\/div>/g)];
  return QUESTIONS.map((q) => {
    const m = items.find((i) => i[1].includes(q));
    if (!m) throw new Error(`offer-choices.html: faq.html has no question with "${q}"`);
    return `<details>\n          <summary>${m[1].trim()}</summary>\n          <p>${m[2].trim()}</p>\n        </details>`;
  }).join("\n        ");
}

/** One card per offer; its button opens that offer's own booking form (funnel.js, #book). */
export function choicesHtml(env = process.env, offers = OFFERS) {
  checkTerms();
  const shown = choices(env, offers);
  const cards = shown.map((o) => {
    const v = offerValues(o);
    return `<article class="lc-card">
        <h3>${v.name}</h3>
        <p class="lo-lead">${v.lead}</p>
        <p class="lo-price"><strong>${v.price}</strong>${v.usual}</p>
        <a class="btn btn-primary btn-lg btn-block" href="${o.page}.html#book">Book for ${v.price}</a>
        <div class="lo-pair">
          ${v.before}
          ${v.after}
        </div>
        <p class="lo-cap">${v.caption}</p>
        <ul class="lo-yes">
          ${v.included}
        </ul>
        <details>
          <summary>Not included</summary>
          <ul class="lo-no">
          ${v.notincluded}
          </ul>
        </details>
      </article>`;
  }).join("\n      ");
  return fill("offer-choices.html", {
    cards,
    adds,
    faq: faq(),
    phone: REPO_PHONE.display,
    tel: REPO_PHONE.e164,
    head: renderPart("HEAD", {}),
    scripts: renderPart("SCRIPTS", {}),
  });
}
