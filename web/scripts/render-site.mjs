/**
 * Renders catalog-driven sections of index.html at build time.
 *
 * The services grid, the add-ons panel and the Offer schema all came from
 * hand-written HTML that drifted out of sync with the booking funnel the
 * moment a price changed. They are now generated from the SAME catalog the
 * funnel and the payment functions use, between marker comments, so the two
 * can never disagree again.
 *
 * Build time rather than client side on purpose: the prices stay in the HTML
 * for search engines and for anyone with JavaScript off.
 *
 * Run by `npm run build`.
 */
import { compareTable } from "./compare.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findAddon,
  ADDONS,
  addonIcon,
  addonsFor,
  REPO_PHONE,
  CORRECTION_RULES,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  CORRECTION_TIERS,
  DEFAULT_RULES,
  SEED_CATALOG,
  componentsOf,
  findPackage,
  packagesFor,
  offeredPackages,
  offeredAddons,
  isOffered,
  BOOK_INTENTS,
  arrivalQuery,
} from "../../netlify/functions/_pricing.mjs";
import { contactCard, contactHead, loadContactForm, bookPageConsent } from "./contact-form.mjs";
import { quoteBlock } from "./quote.mjs";
import { SERVICE_MENU, serviceHref } from "./page-links.mjs";
import { isPreviewBuild, loadAreas, loadServices, pageFile } from "./locations.mjs";
import { addonGuide } from "./page-links.mjs";
import { BOOK_PAGE } from "./book-links.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// The catalog is split across pages now: packages on the home page, add-ons
// on services.html, the FAQ (and its price sentence) on faq.html, and the
// reviews block that carries the rating on about.html.
// config/season.json: nothing exterior anywhere while it is off. Read here, not
// from the bundle, so a changed switch always reaches the pages.
const exterior = JSON.parse(fs.readFileSync(path.join(root, "config/season.json"), "utf8")).showExterior;
if (typeof exterior !== "boolean") throw new Error("config/season.json: showExterior must be true or false");
const PAGES = ["index.html", "services.html", "faq.html", "about.html", "lp-golf.html", "lp-prestige.html", "lp-instagram.html", "booking.html"];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const money = (c) => {
  const whole = Math.abs(c) % 100 === 0;
  return "$" + (Math.abs(c) / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
};

const dur = (min) => {
  if (!min) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return (h ? `${h} hr${h > 1 ? "s" : ""}` : "") + (m ? `${h ? " " : ""}${m} min` : "");
};

const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const TICK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M20 6L9 17l-5-5"/></svg>';

/* ---------------- services ---------------- */

/**
 * The correction and coating block.
 *
 * It used to sit on its own below both service panels, which meant someone
 * reading the exterior tiers had to scroll past the whole interior grid to
 * find out what the "+" on Showroom Ready meant. It now lives inside that
 * card, beside the package it belongs to.
 */
function correctionBlock(level = 4) {
  const baseMin = findPackage("showroom-exterior")?.durationMin ?? 0;

  // Hours are shown because the price only makes sense beside them: this is
  // days of labour, not a product with a markup.
  // One convention per tier: name and price on the first row, what it gets
  // you on the next line, the hours always on a line of their own. They were
  // joined with a middle dot, which wrapped wherever the width happened to
  // break and left the hours mid-line on some tiers and alone on others.
  const tiers = CORRECTION_TIERS.map(
    (t) =>
      `<li><strong>${esc(t.label)}</strong><b class="corr-price">+${money(t.addCents)}</b>` +
      `<span class="corr-meta">${esc(t.result)}</span>` +
      `<span class="corr-meta">About ${dur(baseMin + t.addMin)} of work</span></li>`,
  ).join("\n              ");

  // "Coming soon" is said once, by the amber tag on the card's corner. This
  // heading repeated it inline, an inch away, about the same card.
  // The list is deliberately not ul.feat: that class belongs to the package
  // checklists, and its `.svc-card ul.feat li { display: flex }` outranked
  // this list's own layout and split every tier into three squeezed columns.
  return `<div class="svc-corr">
            <h${level}>Paint correction and ceramic coating</h${level}>
            <details class="svc-explain">
              <summary>How it works: ${esc(COATING_EXPLAINER.heading)}</summary>
              <div class="how-body">
              <p>${esc(COATING_EXPLAINER.body)}</p>
              <p class="ex-h">What it does</p>
              <ul class="ex-yes">${COATING_EXPLAINER.does.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
              <p class="ex-h">What it does not do</p>
              <ul class="ex-no">${COATING_EXPLAINER.doesNot.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
              <p class="ex-h">How long it takes</p>
              <ul class="ex-time">${COATING_EXPLAINER.timing.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
              <p>${esc(COATING_EXPLAINER.timingNote)}</p>
              <p class="ex-why">${esc(COATING_EXPLAINER.why)}</p>
              <p class="ex-h">What is covered</p>
              <p>${esc(COATING_COVERAGE)}</p>
              </div>
            </details>
            <ul class="corr-tiers">
              ${tiers}
            </ul>
            <p class="svc-coverage">Booked at least ${CORRECTION_RULES.minLeadDays} days out, on weekend mornings, because the work runs across days.</p>
          </div>`;
}

// On services.html each package card lists its first FOLD_AT inclusions and
// folds the rest behind a toggle, so all three cards (name, price, hours,
// the key inclusions and the Book button) and the offers banner under them,
// with its link down to the add-ons, fit on a 1440x790 laptop screen. 3, the
// owner's pick of three rendered options (4 left the banner below the
// screen). The home page keeps the full lists: the owner reverted a compact
// teaser there.
const FOLD_AT = 3;

// `level`: the card titles' heading level, one below the section's heading:
// h3 on the home page (under its h2 sections), h2 on services.html (under the
// page's h1). The correction tier's heading is one below that.
function packageCard(p, { fold = false, level = 3 } = {}) {
  const comps = componentsOf(p, SEED_CATALOG);
  const base = p.supersetOf ? findPackage(p.supersetOf) : null;
  const shown = base ? comps.slice(componentsOf(base, SEED_CATALOG).length) : comps;

  const price = money(p.priceCents) + (p.pricePlus ? "+" : "");
  const time = p.durationMaxMin ? `${dur(p.durationMin)} to ${dur(p.durationMaxMin)}` : dur(p.durationMin);

  // NOTE: the (i) video markers go here, driven by component.videoUrl.
  // Nothing is rendered until those clips exist.
  const items = (base ? [`<strong>Everything in ${esc(base.name)}</strong>`] : [])
    .concat(shown.map((c) => esc(c.name)))
    .map((label) => `            <li>${TICK} ${label}</li>`);
  const cut = fold && !p.requiresCorrectionTier && items.length > FOLD_AT ? FOLD_AT : items.length;
  const feats = items.slice(0, cut).join("\n");
  const more = items.slice(cut);

  // The correction package is a different kind of product and a different
  // order of price, so it gets a full width card underneath the tier row
  // rather than orphaning itself as a fourth column.
  const wide = p.requiresCorrectionTier ? " wide" : "";

  // "Showroom Ready (Paint Correction and Protection)" runs past the edge of
  // its button. The parenthetical clarifies the heading, where there is room
  // for it; on the CTA the name alone is unambiguous because the card it sits
  // in has just spelled the rest out.
  const bookLabel = p.name.replace(/\s*\([^)]*\)\s*$/, "");

  const body = `          <h${level}>${esc(p.name)}</h${level}>
          <div class="svc-meta">
            <span class="price">${price}</span>
            <span class="dur"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg> ${time}</span>
          </div>
          <p class="svc-desc">${esc(p.tagline)}</p>
          ${p.comingSoon ? `<p class="svc-soon">${esc(p.comingSoonNote ?? "Not bookable yet.")}</p>` : ""}
          <ul class="feat">
${feats}
          </ul>
          ${(() => {
            const how = p.note
              ? `<details class="svc-how"><summary>How it works</summary><p>${esc(p.note)}</p></details>`
              : "";
            if (!more.length) return how;
            // Both toggles share one row; an opened one takes the full width.
            const fold = `<details class="svc-more"><summary>${more.length} more included</summary><ul class="feat">\n${more.join("\n")}\n          </ul></details>`;
            return `<div class="svc-toggles">${fold}${how}</div>`;
          })()}
          <div class="svc-foot">${
            p.comingSoon
              ? `<a class="btn btn-ghost btn-block" href="book.html" data-book-interest="${esc(p.id)}">Register interest</a>`
              : `<a class="btn ${p.featured ? "btn-primary" : "btn-ghost"} btn-block" href="book.html" data-book-package="${esc(p.id)}">Book ${esc(bookLabel)}</a>`
          }</div>`;

  // The wide card splits in two: the package on the left, the correction
  // tiers on the right. Wrapping the left half keeps that a two-child grid
  // rather than a pile of items each needing its own placement rule.
  const inner = wide
    ? `          <div class="swide-main">\n${body}\n          </div>\n          ${correctionBlock(level + 1)}`
    : body;

  return `        <article class="svc-card${p.featured ? " featured" : ""}${wide} reveal">
${p.featured || p.tag ? `          <span class="svc-tag">${p.featured ? "Most Popular" : esc(p.tag)}</span>\n` : ""}${
    p.comingSoon ? '          <span class="svc-tag soon">Coming soon</span>\n' : ""
  }${inner}
        </article>`;
}

function servicesHtml({ fold = false, level = 3 } = {}) {
  const panel = (cat) => {
    const cards = offeredPackages(cat, exterior)
      // Maintenance is returning-customer pricing and is not offered publicly.
      .filter((p) => !p.requiresPriorDetail)
      .map((p) => packageCard(p, { fold, level }))
      .join("\n\n");
    return `    <div class="svc-panel${cat === "interior" ? " active" : ""}" id="panel-${cat}">
      <div class="svc-grid">
${cards}
      </div>
    </div>`;
  };

  return `${panel("interior")}
${exterior ? `\n${panel("exterior")}\n` : ""}
    <div class="svc-note reveal">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
      <div class="svc-offers">${exterior ? `
        <p>Booking interior <em>and</em> exterior together? Take <strong>${money(DEFAULT_RULES.comboDiscountCents)} off automatically${fold ? "." : " when you book together."}</strong></p>` : ""}
        <p>More than one vehicle? <strong>Each one after the first is ${DEFAULT_RULES.additionalVehicleSeparateVisitBp / 100}-${DEFAULT_RULES.additionalVehicleDiscountBp / 100}% off.</strong></p>
      </div>${
        // services.html: the banner ends the first screen, so it says where
        // the page goes next. The add-ons section follows straight after it.
        fold
          ? `
      <a class="svc-next" href="#addons">Add-ons for any package <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg></a>`
          : ""
      }
    </div>${fold ? compared() : ""}`;
}

/** Services page: a check or an X for every part of each package (compare.mjs). */
function compared() {
  return ["interior", ...(exterior ? ["exterior"] : [])]
    .map((c) => compareTable(offeredPackages(c, exterior), { level: 3, name: exterior ? `What's in each ${c} package` : "" })).join("");
}

/* ---------------- add-ons ---------------- */

function addonsHtml() {
  // A published service page that explains an add-on is linked from its card (page-links.mjs).
  const services = loadServices();
  const card = (a) => {
    const priced = a.tiers.filter((t) => t.priceCents !== null);
    // A price that depends on the package (steam: $80 with Full Interior).
    const deal = priced.length === 1 && priced[0].withPackage ? Object.entries(priced[0].withPackage)[0] : null;
    // Shown as the total with its package (Showroom Ready Restoration: "$445+ with Full Interior").
    const tw = priced.length === 1 && priced[0].totalWith ? findPackage(priced[0].totalWith) : null;
    const range = tw
      ? `${money(tw.priceCents + priced[0].priceCents)}+ with ${tw.name}`
      : deal
      ? `${money(deal[1])} with ${findPackage(deal[0])?.name ?? deal[0]}, ${money(priced[0].priceCents)} otherwise`
      : priced.length > 1
        ? `${money(priced[0].priceCents)} to ${money(priced[priced.length - 1].priceCents)}`
        : priced.length === 1
          ? money(priced[0].priceCents)
          : null;
    // The asterisk is two words, "Starting price" (Elijah, December 22: "all
    // this detail isn't needed"), so it sits beside the price.
    const caveat = a.tiers.find((t) => t.asterisk)?.asterisk ?? null;
    const price = `<i class="addon-price">${range}${caveat ? ` <span class="addon-from">${esc(caveat.toLowerCase())}</span>` : ""}</i>`;
    // NOTE: the (i) marker and an autoplaying clip belong here, from
    // addon.videoUrl. Neither renders yet.
    const how = a.note
      ? `<details class="addon-how"><summary>How it works</summary><p>${esc(a.note)}</p></details>`
      : "";
    // The icon says what the service IS at a glance. Fifteen identical
    // clocks said only that all fifteen take time.
    return `        <div class="addon reveal">
          <span class="addon-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${addonIcon(a.icon)}</svg></span>
          <div class="addon-body"><b>${esc(a.name)}</b><span>${esc(a.description)}</span>${addonGuide(services, a.id)}${price}${how}</div>
        </div>`;
  };

  const glassPage = services.find((s) => s.book?.intent === "glass");
  const groups = ["interior", "glass", "exterior"].map((scope) => {
    // addonsFor sorts cheapest first. Going through it rather than filtering
    // ADDONS directly is what keeps this page in the same order as the funnel.
    // Each card once, under its own heading ("alsoOn" is for the booking form).
    const list = offeredAddons(scope, exterior).filter((a) => a.scope === scope);
    if (!list.length) return "";
    // h3: under the section's h2 ("Add-ons for any package").
    // Exterior is open in the page; script.js folds it on phones.
    const grid = `      <div class="addon-grid">
${list.map(card).join("\n")}
      </div>`;
    if (scope === "interior") return `      <h3 class="addon-grp">Interior</h3>\n${grid}`;
    if (scope === "glass") {
      // A draft page isn't on the live site, so there the link is left out.
      const page = glassPage && (glassPage.status !== "draft" || isPreviewBuild()) ? ` <a href="${pageFile(glassPage)}">How it works</a>` : "";
      return `      <h3 class="addon-grp">Glass water spots</h3>
      <p class="addon-lead">On its own or with any detail. <a href="book.html" data-book-intent="glass">Book glass</a>${page}</p>\n${grid}`;
    }
    return `      <details class="addon-fold" open><summary><h3 class="addon-grp">Exterior</h3></summary>\n${grid}\n      </details>`;
  });

  // No "Add-ons" heading here: the section above already says "Add-ons for any
  // package", and a second, smaller one read as a duplicate.
  return groups.join("\n");
}

/* ---------------- FAQ price sentence ---------------- */

/**
 * One sentence, two places: the visible FAQ answer and the FAQPage JSON-LD.
 * It quoted $65 and a $15 combo discount long after both had changed, which
 * is exactly the drift the catalog markers exist to stop.
 */
function faqPriceText() {
  const cheapest = offeredPackages("interior", exterior)
    .concat(offeredPackages("exterior", exterior))
    .filter((p) => !p.requiresPriorDetail)
    .reduce((lo, p) => (p.priceCents < lo ? p.priceCents : lo), Infinity);

  return (
    `Packages start at ${money(cheapest)}. Pricing depends on the package, add-ons, ` +
    `travel distance, and the time you pick (early${DEFAULT_RULES.surcharge.weekendCents ? ", late, and weekend" : " and late"} starts can cost more), all confirmed before we book, with no surprise upsells. ` +
    (exterior ? `Book interior and exterior together and you save ${money(DEFAULT_RULES.comboDiscountCents)} automatically, and each` : "Each") +
    ` vehicle after the first is ${DEFAULT_RULES.additionalVehicleDiscountBp / 100}% off when we detail them in one visit.`
  );
}

/* ---------------- structured data ---------------- */

function offersHtml() {
  const offers = offeredPackages("interior", exterior)
    .concat(offeredPackages("exterior", exterior))
    .filter((p) => !p.requiresPriorDetail)
    .map((p) => ({
      "@type": "Offer",
      name: p.name,
      description: p.tagline,
      price: (p.priceCents / 100).toFixed(2),
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
      category: p.category,
      // The booking page with this package chosen (book-links.mjs), not
      // book.html, which is a 301 to /#book and then a script hop.
      url: `https://513autoclean.com${BOOK_PAGE}${arrivalQuery("package", p.id)}`,
    }));

  const blob = {
    "@context": "https://schema.org",
    "@type": "OfferCatalog",
    name: "513 Auto Clean detailing packages",
    itemListElement: offers,
  };
  return `<script type="application/ld+json">\n${JSON.stringify(blob, null, 2)}\n</script>`;
}

/* ---------------- splice ---------------- */

function splice(file, html, name, body, { inline = false } = {}) {
  const start = `<!-- CATALOG:${name}:START -->`;
  const end = `<!-- CATALOG:${name}:END -->`;
  const i = html.indexOf(start);
  const j = html.indexOf(end);
  if (i < 0 || j < 0) {
    throw new Error(`Markers for ${name} not found in ${file}`);
  }
  const wrapped = inline ? body : `\n${body}\n    `;
  return html.slice(0, i + start.length) + wrapped + html.slice(j);
}

const pages = Object.fromEntries(PAGES.map((f) => [f, read(f)]));
// The full cards on both: the home page shows them as it always has, and
// services.html carries them above the add-ons.
pages["index.html"] = splice("index.html", pages["index.html"], "SERVICES", servicesHtml());
pages["services.html"] = splice("services.html", pages["services.html"], "SERVICES", servicesHtml({ fold: true, level: 2 }));
pages["index.html"] = splice("index.html", pages["index.html"], "OFFERS", offersHtml());
pages["services.html"] = splice("services.html", pages["services.html"], "ADDONS", addonsHtml());
pages["faq.html"] = splice("faq.html", pages["faq.html"], "FAQPRICE", faqPriceText(), { inline: true });
// The JSON-LD copy has to survive JSON.stringify, so quotes are escaped.
pages["faq.html"] = splice("faq.html", pages["faq.html"], "FAQPRICE_JSON", JSON.stringify(faqPriceText()).slice(1, -1), { inline: true });
/* ---------------- the Google rating, from one source ---------------- */

// "5.0 across 32 reviews" used to be typed into the meta description, the
// JSON-LD and the reviews header separately. The snapshot in data/reviews.json
// is the source; js/reviews.js prefers the live API at runtime and these are
// what search engines and no-JS visitors see.
{
  const snap = JSON.parse(fs.readFileSync(path.join(root, "data/reviews.json"), "utf8"));
  const rating = Number(snap.rating);
  const count = Number(snap.count ?? (snap.reviews ?? []).length);
  if (Number.isFinite(rating) && rating > 0 && count > 0) {
    const r1 = rating.toFixed(1);
    for (const f of PAGES) pages[f] = pages[f]
      .replace(/Rated [0-9.]+ across \d+ Google reviews/g, `Rated ${r1} across ${count} Google reviews`)
      .replace(/<span class="num">[0-9.]+<\/span>/g, `<span class="num">${r1}</span>`)
      .replace(/<b>\d+ reviews<\/b> on Google/g, `<b>${count} reviews</b> on Google`)
      // The hero badge. It said "Rated 5.0 on Google & Yelp" with no count at
      // all, which is the weaker claim: the rating says the work is good, the
      // count says enough people have checked.
      .replace(
        /Rated [0-9.]+ from \d+ reviews on Google/g,
        `Rated ${r1} from ${count} reviews on Google`,
      );
  }
}

/* ---------------- printed promo codes, from config/promo-codes.json ---------------- */

// "GOLF10 takes 10% off" was typed into lp-golf.html while the discount itself
// lives in the settings file, so changing one would have left the page wrong.
// A page that names a code the file doesn't know fails the build.
{
  const { codes } = JSON.parse(read("config/promo-codes.json"));
  const off = (c) => (c.percentOff !== undefined ? `${c.percentOff}% off` : `$${c.dollarsOff} off`);
  for (const f of PAGES) {
    pages[f] = pages[f].replace(/<b>([A-Z0-9]+)<\/b> takes [^<]*? off\b/g, (_, code) => {
      const c = codes.find((x) => String(x.code).toUpperCase() === code);
      if (!c) throw new Error(`${f} names the promo code ${code}, which is not in config/promo-codes.json`);
      return `<b>${code}</b> takes ${off(c)}`;
    });
  }
}

// The Instagram page's "Text us a question": the number from config/business.json
// (build-dist swaps it at publish like every other copy, phone-stamp.mjs).
{
  const f = "lp-instagram.html", sms = /href="sms:[^"]*"/g;
  if ((pages[f].match(sms) ?? []).length !== 1) throw new Error(`render-site: ${f} needs exactly one sms: link`);
  pages[f] = pages[f].replace(sms, `href="sms:${REPO_PHONE.e164}"`);
}

for (const f of PAGES) fs.writeFileSync(path.join(root, f), pages[f]);

/* ---------------- business numbers in hand-written pages, from their settings ---------------- */

// These sentences were typed with the number in them while the number itself
// lives in the pricing rules or the catalog: "the first 10 minutes are free"
// sat in three places from September to November 12, 2026. Each entry stamps
// the number from its source, matched by the words around it, so the page
// text stays exactly as written (the terms' wording check sees no change).
// Every entry must still match its count: a rewording that drops the pattern
// fails the build instead of quietly going stale. (The booking form reads the
// same settings through P.RULES and the catalog.)
{
  const R = DEFAULT_RULES;
  const pkg = (id) => {
    const p = findPackage(id);
    if (!p) throw new Error(`render-site: no package ${id}`);
    return p;
  };
  const num = (n) => String(Math.round(n * 100) / 100);
  const { carsDetailed } = JSON.parse(read("config/business.json"));
  const fiveStar = JSON.parse(read("data/reviews.json")).reviews.filter((r) => r.rating === 5).length;
  if (!(Number.isInteger(carsDetailed) && carsDetailed > 0 && fiveStar > 0)) {
    throw new Error("render-site: carsDetailed (config/business.json) and the five-star reviews (data/reviews.json) must be whole numbers above 0");
  }
  // [file, pattern (a group around each number), the numbers in order, matches expected]
  const STAMPS = [
    ["service-area.html", /(first )\d+( minutes of driving are free)/g, [R.mileage.freeMinutes], 1],
    ["terms.html", /(first )\d+( minutes of drive time are free)/g, [R.mileage.freeMinutes], 1],
    ["terms.html", /(A Basic Interior at \$)\d+( is a Basic Interior at \$)\d+()/g,
      [pkg("basic-interior").priceCents / 100, pkg("basic-interior").priceCents / 100], 1],
    ["faq.html", /(basic details around )[\d.]+( hours, and full details about )[\d.]+( hours)/g,
      [pkg("basic-interior").durationMin / 60, pkg("full-interior").durationMin / 60], 2],
    // Elijah's story (December 21)
    ["about.html", /(a small team with )\d+(\+ cars detailed and <span id="storyReviews">)\d+( five-star reviews<\/span> on Google)/g,
      [carsDetailed, fiveStar], 1],
  ];
  const files = {};
  for (const [f, re, values, expected] of STAMPS) {
    let hits = 0;
    const html = (files[f] ?? read(f)).replace(re, (...m) => {
      hits++;
      const groups = m.slice(1, values.length + 2);
      return groups.map((g, i) => g + (i < values.length ? num(values[i]) : "")).join("");
    });
    if (hits !== expected) {
      throw new Error(`render-site: ${f} matched ${re} ${hits} times, expected ${expected}. Reworded? Update STAMPS.`);
    }
    files[f] = html;
  }
  for (const [f, html] of Object.entries(files)) fs.writeFileSync(path.join(root, f), html);
}

/* ---------------- the Contact form, from config/contact-form.json ---------------- */

// "Request a quote" until texting approval, then back to "Got a question
// first?" by changing one word (A2P plan T2). See contact-form.mjs.
{
  const cfg = loadContactForm();
  let html = read("contact.html");
  for (const [name, body] of [["HEAD", contactHead(cfg)], ["CARD", contactCard(cfg)]]) {
    const start = `<!-- CONTACT:${name}:START -->\n`;
    const end = `<!-- CONTACT:${name}:END -->`;
    const i = html.indexOf(start);
    const j = html.indexOf(end);
    if (i < 0 || j < 0) throw new Error(`render-site: CONTACT:${name} markers not found in contact.html`);
    html = html.slice(0, i + start.length) + body + html.slice(j);
  }
  fs.writeFileSync(path.join(root, "contact.html"), html);

  // The home page carries the same section, copied whole from contact.html so
  // the two can never differ (Imperion, November 14: the form on the home page
  // for the number verification). contact.html's own markers are left out.
  const a = html.indexOf('<section class="inquiry" id="inquiry">');
  const b = html.indexOf("</section>", a);
  if (a < 0 || b < 0) throw new Error("render-site: the inquiry section was not found in contact.html");
  // On contact.html its title is the page's h1 and the rest h2s; on the home
  // page the hero is the h1, so every heading in the copy is one level down.
  const section = html.slice(a, b + "</section>".length).replace(/^<!-- CONTACT:(?:HEAD|CARD):(?:START|END) -->\n/gm, "")
    .replace('<div class="wrap">', () => `<div class="wrap">\n    <div class="section-head">\n${contactHead(cfg)}    </div>`)
    .replace(/<(\/?)h([1-5])\b/g, (m, close, n) => `<${close}h${Number(n) + 1}`);
  let home = read("index.html");
  const hs = "<!-- CONTACT:SECTION:START -->\n";
  const he = "<!-- CONTACT:SECTION:END -->";
  const hi = home.indexOf(hs);
  const hj = home.indexOf(he);
  if (hi < 0 || hj < 0) throw new Error("render-site: CONTACT:SECTION markers not found in index.html");
  // Off since November 27 (config onHomePage): the markers stay, empty, so one word brings it back.
  home = home.slice(0, hi + hs.length) + (cfg.onHomePage ? section + "\n" : "") + home.slice(hj);
  fs.writeFileSync(path.join(root, "index.html"), home);
  console.log(`contact form: ${cfg.mode} mode, ${cfg.onHomePage ? "also" : "not"} on the home page`);
}

/* ---------------- the booking page (/book), from config/booking-page.json ---------------- */

// A2P plan T7. The 9:16 video slot shows the hero photo until a video is set
// (one value in the config file), and the area pills are the footer's own
// area list, so the two never disagree.
{
  const cfg = JSON.parse(read("config/booking-page.json"));
  const v = cfg.video ?? {};
  for (const k of ["src", "poster"]) {
    if (typeof v[k] !== "string") throw new Error(`config/booking-page.json: video.${k} must be text ("" for none)`);
    if (v[k] && (!/^images\/[A-Za-z0-9._-]+$/.test(v[k]) || !fs.existsSync(path.join(root, v[k])))) {
      throw new Error(`config/booking-page.json: video.${k} "${v[k]}" is not a file in images/`);
    }
  }
  const HERO = (ext) => [640, 960, 1280].map((w) => `images/hero-exterior-${w}.${ext} ${w}w`).join(", ");
  const SIZES = "(min-width: 1000px) 320px, 100vw";
  const media = v.src
    ? `      <video class="bp-media" src="${v.src}" poster="${v.poster || "images/hero-exterior-960.jpg"}" muted playsinline loop autoplay preload="metadata"></video>`
    : `      <picture>
        <source type="image/webp" sizes="${SIZES}" srcset="${HERO("webp")}" />
        <img class="bp-media" src="images/hero-exterior-960.jpg" sizes="${SIZES}" srcset="${HERO("jpg")}"
             alt="Freshly detailed glossy white SUV in a Cincinnati driveway" fetchpriority="high" width="1600" height="1200" />
      </picture>`;
  const areas = loadAreas().map((a) => `          <li><a href="${pageFile(a)}">${esc(a.menu)}</a></li>`);
  if (areas.length < 3) throw new Error("render-site: the area list was not found for the booking page");
  let html = pages["booking.html"] ?? read("booking.html");
  for (const [name, body] of [["VIDEO", media], ["AREAS", areas.join("\n")], ["CONSENT", bookPageConsent(loadContactForm())]]) {
    const start = `<!-- BOOKPAGE:${name}:START -->\n`;
    const end = `<!-- BOOKPAGE:${name}:END -->`;
    const i = html.indexOf(start);
    const j = html.indexOf(end);
    if (i < 0 || j < 0) throw new Error(`render-site: BOOKPAGE:${name} markers not found in booking.html`);
    html = html.slice(0, i + start.length) + body + "\n" + html.slice(j);
  }
  fs.writeFileSync(path.join(root, "booking.html"), html);
}

/* ---------------- the Services page chooser ---------------- */

// Elijah, December 22: Services lets people pick. Interior first and biggest,
// then stains, then headlight and glass correction. A draft page is never
// linked on the live site (serviceHref).
{
  const all = loadServices(), to = (label) => serviceHref(SERVICE_MENU.find((i) => i.label === label), all, isPreviewBuild());
  const img = (src, alt) => `<img src="${src}" alt="${esc(alt)}" loading="lazy" decoding="async" />`;
  const body = `    <div class="pick">
      <a class="pick-card pick-main" href="${to("Interior")}">${img("images/tile-interior-1200.webp", "A clean front seat and dash through the open driver's door")}<span><b>Interior detailing</b><i>Seats, carpet, mats, doors and glass. What we do most.</i></span></a>
      <a class="pick-card" href="${to("Stains, spills and mold")}">${img("images/tile-stains-1200.webp", "A big stain across a light back seat")}<span><b>Stains, spills and mold</b><i>Got one stain? We can come out for just that.</i></span></a>
      <div class="pick-card">${img("images/ba-headlight-after-760.webp", "A restored headlight")}<span><b>Headlight and glass correction</b><i>Cloudy headlights, and water spots etched into glass.</i><em><a href="${to("Headlight restoration")}">Headlights</a> <a href="${to("Glass water spots")}">Water spots on glass</a></em></span></div>
    </div>
`;
  let html = read("services.html");
  const s = "<!-- CHOOSER:START -->\n", e = "<!-- CHOOSER:END -->";
  const i = html.indexOf(s), j = html.indexOf(e);
  if (i < 0 || j < 0) throw new Error("render-site: CHOOSER markers not found in services.html");
  fs.writeFileSync(path.join(root, "services.html"), html.slice(0, i + s.length) + body + html.slice(j));
}

/* ---------------- the home page's four service buttons, from config/home-services.json ---------------- */

// Elijah, November 13: four big buttons under the hero (Interior, Exterior,
// Spills and Stains, Paint Correction + Ceramic Coatings). "linkTo" decides
// where they go: "book" writes them as Book links (book.html with what the
// form starts with), so config/booking-page.json bookLinks then sends them to
// /book or opens the form in place, like every other Book link; "page" links
// each to its own page.
{
  const cfg = JSON.parse(read("config/home-services.json"));
  const bad = (why) => { throw new Error(`config/home-services.json: ${why}`); };
  if (!["book", "page"].includes(cfg.linkTo)) bad(`linkTo must be "book" or "page", not ${JSON.stringify(cfg.linkTo)}`);
  if (typeof cfg.title !== "string" || !cfg.title) bad("title is missing");
  if (!Array.isArray(cfg.buttons) || !cfg.buttons.length) bad("buttons is missing");
  const img = (src) => {
    if (typeof src !== "string" || !/^images\/[A-Za-z0-9._-]+$/.test(src) || !fs.existsSync(path.join(root, src))) bad(`"${src}" is not a file in images/`);
    // A before/after photo belongs to a gallery pair, so the photo check
    // ("reviewed" in data/gallery.json) covers it, and dropping a pair can't
    // leave its photos on the home page (validation cycle 5, November 16).
    const ba = /^images\/ba-(.+)-(?:before|after)-\d+\.(?:webp|jpg)$/.exec(src);
    if (ba && !(JSON.parse(read("data/gallery.json")).pairs ?? []).some((p) => p.slug === ba[1])) bad(`"${src}" is from "${ba[1]}", which isn't a pair in data/gallery.json`);
    return src;
  };
  // Only what is offered today (offered.ts): in season, and bookable.
  const canShow = (b) => {
    const k = b.book ?? {};
    if (k.intent) return exterior || k.intent !== "exterior";
    const item = k.addon ? findAddon(k.addon) : findPackage(k.package ?? k.interest);
    return !item || isOffered(item, exterior);
  };
  const shown = cfg.buttons.filter(canShow);
  if (!shown.length) bad("no button is offered today");
  const cards = shown.map((b, i) => {
    const where = `buttons[${i}]`;
    if (typeof b.label !== "string" || !b.label) bad(`${where}.label is missing`);
    if (typeof b.alt !== "string" || !b.alt) bad(`${where}.alt is missing`);
    const photo = b.split
      ? (Array.isArray(b.split) && b.split.length === 2 ? `<span class="pk-split"><img src="${img(b.split[0])}" alt="" loading="lazy" decoding="async" /><img src="${img(b.split[1])}" alt="" loading="lazy" decoding="async" /></span>` : bad(`${where}.split needs two photos`))
      : `<img src="${img(b.image)}" alt="" loading="lazy" decoding="async" />`;
    let attrs;
    if (typeof b.page !== "string" || !b.page) bad(`${where}.page is missing`);
    const own = loadServices().find((s) => pageFile(s) === b.page);
    if (!own && !fs.existsSync(path.join(root, b.page.split("#")[0]))) bad(`${where}.page "${b.page}" doesn't exist`);
    // A draft page isn't on the live site, so there its card starts the
    // booking, as before. Publishing the page is what switches the card over.
    if (cfg.linkTo === "page" && (!own || own.status !== "draft" || isPreviewBuild())) {
      attrs = `href="${esc(b.page)}"`;
    } else {
      const k = b.book ?? {};
      if (k.intent && !BOOK_INTENTS.includes(k.intent)) bad(`${where}.book.intent must be one of ${BOOK_INTENTS.join(", ")}`);
      if (k.package && !findPackage(k.package)) bad(`${where}.book.package "${k.package}" is not a package`);
      if (k.interest && !findPackage(k.interest)) bad(`${where}.book.interest "${k.interest}" is not a package`);
      if (k.addon && !findAddon(k.addon)) bad(`${where}.book.addon "${k.addon}" is not an add-on`);
      attrs = `href="book.html"` +
        (k.package ? ` data-book-package="${k.package}"` : k.interest ? ` data-book-interest="${k.interest}"` : k.addon ? ` data-book-addon="${k.addon}"` : k.intent ? ` data-book-intent="${k.intent}"` : "");
    }
    return `      <a class="pk" ${attrs} aria-label="${esc(b.label)}: ${esc(b.alt)}">${photo}<span class="pk-l">${esc(b.label)} <i aria-hidden="true">&rarr;</i></span></a>`;
  });
  const body = `<section class="svc-pick" aria-labelledby="svcPickH">
  <div class="wrap">
    <h2 id="svcPickH">${esc(cfg.title)}</h2>
    <div class="svc-pick-grid${cards.length === 2 ? " pk-two" : ""}">
${cards.join("\n")}
    </div>
  </div>
</section>`;
  const line = cfg.heroLine;
  if (typeof line !== "string" || !line) bad("heroLine is missing");
  // The reviews shown in full, by the name on each (config: reviews).
  const all = JSON.parse(read("data/reviews.json")).reviews;
  const quotes = (cfg.reviews ?? []).map((who) => {
    const r = all.find((x) => x.author === who);
    if (!r || !r.text || r.rating < 5) bad(`reviews: "${who}" has no 5 star review with words in data/reviews.json`);
    return r;
  });
  if (quotes.length < 1) bad("reviews must name at least one review");
  const said = `<section class="said" id="said" aria-labelledby="saidH">
  <div class="wrap">
    <h2 id="saidH">What customers say</h2>
    <div class="said-grid">
${quotes.map((r, i) => `      <figure${i ? ' class="exp-on" data-exp="home-reviews:three"' : ""}><span class="said-stars" role="img" aria-label="5 out of 5 stars">★★★★★</span><blockquote>${esc(r.text)}</blockquote><figcaption>${esc(r.author.trim().split(/\s+/)[0].replace(/^./, (c) => c.toUpperCase()))}, on Google</figcaption></figure>`).join("\n")}
    </div>
    <p class="said-more"><a href="about.html#reviews">Read every review</a></p>
  </div>
</section>`;
  let html = read("index.html");
  for (const [name, part] of [
    ["REVIEWS", said + "\n"],
    ["SERVICES", body + "\n"],
    ["HEROLINE", `      <p class="hero-sub hero-sub2 reveal exp-on" data-d="2" data-exp="home-lines:two">${esc(line).replace(/'|&#39;/g, "&rsquo;")}</p>\n`],
    // One panel needs no tabs. The add-ons link that sat beside them goes under the packages.
    ["TABS", exterior ? read("web/partials/home-tabs.html").replace(/\r\n/g, "\n").replace(/^<!--.*-->\n/, "") : ""],
    ["ADDONS", exterior ? "" : '    <p class="svc-addons-more"><a class="btn btn-ghost" href="services.html#addons">See all add-ons</a></p>\n'],
  ]) {
    const start = `<!-- HOME:${name}:START -->\n`;
    const end = `<!-- HOME:${name}:END -->`;
    const i = html.indexOf(start);
    const j = html.indexOf(end);
    if (i < 0 || j < 0) throw new Error(`render-site: HOME:${name} markers not found in index.html`);
    html = html.slice(0, i + start.length) + part + html.slice(j);
  }
  // Photos of exterior work only (every service they show is an exterior add-on or package) are left out by js/gallery.js.
  const outside = new Set([...addonsFor("exterior"), ...packagesFor("exterior")].map((x) => x.id));
  // A pair with "mainGallery": false is only for the service or area page that names it.
  const skip = JSON.parse(read("data/gallery.json")).pairs
    .filter((p) => p.mainGallery === false || (!exterior && p.services?.length && p.services.every((id) => outside.has(id)))).map((p) => p.slug);
  html = html.replace(/(<div class="ba-track" id="baGrid")(?: data-skip="[^"]*")?/, `$1${skip.length ? ` data-skip="${skip.join(" ")}"` : ""}`);
  fs.writeFileSync(path.join(root, "index.html"), html);
}

{
  const html = read("service-area.html"), s = "<!-- AREALINKS:START -->", e = "<!-- AREALINKS:END -->";
  const i = html.indexOf(s), j = html.indexOf(e);
  if (i < 0 || j < 0) throw new Error("render-site: AREALINKS markers not found in service-area.html");
  fs.writeFileSync(path.join(root, "service-area.html"), html.slice(0, i + s.length) + loadAreas().map((a) => `<a href="${pageFile(a)}">${esc(a.menu)}</a>`).join(" &middot; ") + html.slice(j));
}

// "Get a quote" on the pages written by hand; the service and area pages get it from their templates (quote.mjs).
for (const page of ["index.html", "service-area.html"]) {
  const html = read(page), s = "<!-- QUOTE:START -->\n", e = "<!-- QUOTE:END -->";
  const i = html.indexOf(s), j = html.indexOf(e);
  if (i < 0 || j < 0) throw new Error(`render-site: QUOTE markers not found in ${page}`);
  fs.writeFileSync(path.join(root, page), html.slice(0, i + s.length) + quoteBlock("") + "\n" + html.slice(j));
}

const count = offeredPackages("interior", exterior).concat(offeredPackages("exterior", exterior)).filter((p) => !p.requiresPriorDetail).length;
const bookable = ADDONS.filter((a) => isOffered(a, exterior)).length;
console.log(
  `rendered ${count} packages, ${bookable} of ${ADDONS.length} add-ons into ${PAGES.join(", ")}`,
);
