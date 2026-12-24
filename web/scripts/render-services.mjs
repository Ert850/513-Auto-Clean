/**
 * Service pages from config/services/*.json (SEO pass B4; Imperion section B).
 * Like the city pages (render-locations.mjs): one file per page, written to
 * <slug>.html at the site root, registered everywhere by locations.mjs.
 *
 * Everything a customer could hold us to comes from the catalog, never the
 * config: package names, prices (small vehicle, "from"), what each includes and
 * leaves out, how long it takes, the size surcharges, add-on prices. The config
 * holds only the words: the intro, the steps, the honest note, the questions.
 * Before/after photos are the gallery pairs tagged with the page's services
 * (data/gallery.json "services"), shown in the hero carousel (split-hero.mjs),
 * hero.pair first.
 *
 * What fails the build: a missing field, a title over 60 or description over
 * 155 characters (as rendered), an unknown package or add-on, fewer than 3
 * steps or 3 questions, and a published page with fewer than 2 photo pairs.
 */
import { carouselHero } from "./split-hero.mjs";
import { workLooks, workWall, workPairs } from "./work-wall.mjs";
import { compareTable } from "./compare.mjs";
import { quoteBlock, quoteButton } from "./quote.mjs";
import fs from "node:fs";
import path from "node:path";
import { root, isPreviewBuild, loadServices, loadLocations, pageFile, overlap, contained, typedNumbers, configWords, mainText, normalWords } from "./locations.mjs";
import { arrivalQuery, findPackage, findAddon, componentsOf, SEED_CATALOG, vehicleSize, tierPriceFor, DEFAULT_RULES, REPO_PHONE, STAIN_VISIT, stainInterior } from "../../netlify/functions/_pricing.mjs";
import { explainsProblems, tabGuides } from "./page-links.mjs";

const SITE = "https://513autoclean.com";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const hrs = (m) => { const h = Math.round(m / 30) / 2; return `about ${h} hr${h === 1 ? "" : "s"}`; };
const gallery = JSON.parse(read("data/gallery.json")).pairs ?? [];
const reviews = JSON.parse(read("data/reviews.json"));
const pages = loadServices();
const live = (p) => p.status !== "draft";
const problems = [];
const need = (cond, p, msg) => { if (!cond) problems.push(`${p.file}: ${msg}`); };

// {price:<package>} and {addon:<id>} in the words, filled from the catalog.
function priced(text, where, page) {
  // {visit:low|high} and {rate:hour|off}: figures that live in the page's own settings.
  const own = { "visit:low": page?.visit && `$${page.visit.lowDollars}`, "visit:high": page?.visit && `$${page.visit.highDollars}`, "visit:off": page?.visit && `${page.visit.discountPercent}%`,
    "rate:hour": page?.rate && `$${page.rate.hourlyDollars}`, "rate:off": page?.rate && `${page.rate.multiVehiclePercentOff}%` };
  text = String(text).replace(/\{((?:visit|rate):[a-z]+)\}/g, (m, k) => { if (!own[k]) throw new Error(`render-services: ${where}: no setting for ${m}`); return own[k]; });
  return String(text).replace(/\{minimum\}/g, money(DEFAULT_RULES.minBookingCents)).replace(/\{(price|addon):([a-z0-9-]+)\}/g, (m, kind, id) => {
    const cents = kind === "price" ? findPackage(id)?.priceCents : findAddon(id)?.tiers?.[0]?.priceCents;
    if (typeof cents !== "number") throw new Error(`render-services: ${where}: no ${kind} "${id}"`);
    return money(cents);
  });
}
// R6 (docs/SEO-COMPLIANCE.md): a business number in the words comes from a setting, never typed.
const typed = pages.flatMap((p) => configWords(p).flatMap((t) => typedNumbers(t).map((n) => `${p.file}: "${n}" is typed; say it from a setting ({price:...}, {addon:...}) or leave it out`)));
problems.push(...typed);
for (const p of pages) {
  for (const k of ["title", "meta", "sub", "honest"]) if (p[k]) p[k] = priced(p[k], `${p.file} ${k}`, p);
  p.steps = (p.steps ?? []).map((s) => priced(s, p.file, p));
  p.faq = (p.faq ?? []).map((q) => ({ q: priced(q.q, p.file, p), a: priced(q.a, p.file, p) }));
  if (p.visit) for (const k of ["line", "packagesLine"]) p.visit[k] = priced(p.visit[k], p.file, p);
  if (p.extra) p.extra.text = p.extra.text.map((x) => priced(x, p.file, p));
}
const proofOf = (p) => (p.proofPairs ?? gallery.filter((g) => (g.services ?? []).some((s) => (p.proofServices ?? []).includes(s))).map((g) => g.slug))
  .map((slug) => gallery.find((g) => g.slug === slug)).filter(Boolean).slice(0, p.proofMax ?? 4);

for (const p of pages) {
  need(/^[a-z0-9-]+$/.test(p.slug ?? ""), p, "slug must be lowercase letters, digits and dashes");
  for (const k of ["name", "title", "meta", "h1", "sub"]) need(typeof p[k] === "string" && p[k].trim(), p, `${k} is missing`);
  need(p.title.length <= 60, p, `title is ${p.title.length} characters (max 60)`);
  need(p.meta.length <= 155, p, `meta is ${p.meta.length} characters (max 155)`);
  for (const id of [...(p.packages ?? []), ...(p.visit?.packages ?? [])]) need(findPackage(id), p, `no package "${id}"`);
  for (const id of [...(p.addons ?? []), ...(p.prices ?? [])]) need(findAddon(id), p, `no add-on "${id}"`);
  const bk = Object.entries(p.book ?? {});
  need(bk.length === 1 && ["package", "addon", "intent"].includes(bk[0][0]) && arrivalQuery(bk[0][0], bk[0][1]), p, 'book must be one of "package", "addon" or "intent", with something that can be booked today');
  if (p.extra) need(findAddon(p.extra.addon) && p.extra.h2 && p.extra.text.length && p.extra.for?.length, p, "extra needs an addon, an h2, text and what it is for");
  if (p.hero?.image) need(/^images\/[A-Za-z0-9._-]+\.webp$/.test(p.hero.image) && fs.existsSync(path.join(root, p.hero.image)) && p.hero.alt, p, "hero.image must be a .webp in images/, with hero.alt");
  need((p.steps ?? []).length >= 3, p, "at least 3 steps");
  need((p.faq ?? []).length >= 3, p, "at least 3 questions");
  for (const slug of p.proofPairs ?? []) need(gallery.some((g) => g.slug === slug), p, `no gallery pair "${slug}"`);
  // Every before/after on the page is work of this page's service (Emmett,
  // November 15: "Stains before and after" showed an interior reset).
  need(Array.isArray(p.proofServices) && p.proofServices.length, p, "proofServices must list the gallery service tags this page shows");
  // "interiorWork": an interior job whose package nobody has confirmed. A page may
  // name it, on interior pages only; its caption names no package.
  const ofService = (slug) => {
    const g = gallery.find((x) => x.slug === slug);
    if (g?.interiorWork) return (p.proofServices ?? []).includes("full-interior");
    return (g?.services ?? []).some((s) => (p.proofServices ?? []).includes(s));
  };
  for (const slug of [...(p.proofPairs ?? []), ...(p.hero?.pair ? [p.hero.pair] : [])]) need(ofService(slug), p, `"${slug}" isn't tagged with ${(p.proofServices ?? []).join(" or ")} in data/gallery.json`);
  if (live(p)) need(proofOf(p).length >= 2 || (p.looks ?? []).length >= 2, p, "a published page needs at least 2 before/after pairs of this service");
}
if (problems.length) throw new Error("render-services:\n  " + problems.join("\n  "));

const tpl = read("web/templates/service.html");
const cities = loadLocations().filter(live);

for (const p of pages) {
  const url = `${SITE}/${p.slug}`;
  // data-book-general: these say Book Now, so they only suggest this page's
  // service; anything the visitor already chose stays (js/funnel.js applyIntent).
  const [bookKind, bookId] = Object.entries(p.book)[0];
  const ctaAttrs = ` data-book-${bookKind}="${esc(bookId)}" data-book-general`;
  // The hero carousel holds every before/after of the page: the chosen first
  // pair, then the service's other pairs (they had their own row until the
  // carousel, November 15).
  const first = p.hero?.pair ? gallery.find((g) => g.slug === p.hero.pair) : null;
  const shown = [...(first ? [first] : []), ...proofOf(p).filter((g) => g !== first)];
  // No before/after of this work yet: one photo of the finished work instead.
  // "hero.work": one approved before and after from data/work.json, side by side.
  const work = p.hero?.work && workPairs(isPreviewBuild()).pairs.find((x) => x.id === p.hero.work);
  const hero = work ? `      <figure class="loc-hero-pic svp-hero-work">${["before", "after"].map((s) => `<span><img src="images/work-${work.id}-${s}-900.webp" alt="${s === "before" ? "Before" : "After"}: ${esc(work.alt)}" width="${work.wide ? 1200 : 900}" height="${work.wide ? 900 : 1200}" fetchpriority="high" decoding="async" /><b>${s === "before" ? "Before" : "After"}</b></span>`).join("")}</figure>`
    : shown.length ? carouselHero(shown)
    : p.hero?.image ? `      <figure class="loc-hero-pic"><img src="${esc(p.hero.image)}" alt="${esc(p.hero.alt)}" width="960" height="720" fetchpriority="high" decoding="async" /></figure>` : "";

  const levels = (p.packages ?? []).length ? `
<section class="svp-levels">
  <div class="wrap">
    <h2>${esc(p.levelsH2 ?? "Pick your level")}</h2>
    <div class="svp-levels-grid">
${p.packages.map((id) => {
  const k = findPackage(id);
  const parts = componentsOf(k, SEED_CATALOG).map((c) => c.name);
  return `      <article class="svp-level${k.featured ? " featured" : ""}">
        ${k.featured || k.tag ? `<span class="svc-tag">${k.featured ? "Most Popular" : esc(k.tag)}</span>` : ""}<h3>${esc(k.name)}</h3>
        <p class="svp-price"><b>from ${money(k.priceCents)}</b> <span>${hrs(k.durationMin)}</span></p>
        <p class="svp-tag">${esc(k.tagline)}</p>
        <ul>${parts.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
        ${(k.notIncluded ?? []).length ? `<p class="svp-not"><b>Not included:</b> ${esc(k.notIncluded.slice(0, 2).join("; "))}.</p>` : ""}
        <a class="btn btn-ghost btn-block" href="book.html" data-book-package="${esc(k.id)}">Book ${esc(k.name)}</a>
      </article>`;
}).join("\n")}
    </div>${compareTable(p.packages.map(findPackage), { level: 3 })}
  </div>
</section>
` : (p.prices ?? []).length ? `
<section class="svp-levels">
  <div class="wrap">
    <h2>${esc(p.levelsH2 ?? "Prices")}</h2>
    <div class="svp-levels-grid svp-prices">
${p.prices.map((id) => {
  // A service sold by the piece (glass): each option and its price, from the catalog.
  const a = findAddon(id);
  return `      <article class="svp-level">
        <h3>${esc(a.name.split(": ").pop())}</h3>
        <ul class="svp-rows">${a.tiers.filter((t) => t.priceCents !== null && !t.mix).map((t) => `<li><span>${esc(t.label)}<i>${hrs(t.durationMin)}</i></span><b>${t.asterisk ? "from " : ""}${money(t.priceCents)}</b></li>`).join("")}</ul>
        <a class="btn btn-ghost btn-block" href="book.html" data-book-addon="${esc(id)}">Book ${esc(a.name.split(": ").pop().toLowerCase())}</a>
      </article>`;
}).join("\n")}
    </div>
    <p class="cmp-note">Our smallest visit is ${money(DEFAULT_RULES.minBookingCents)}.</p>
  </div>
</section>
` : "";


  // A visit booked for one job (stains): the usual range, what we ask, and the
  // interiors that can go with it. The friendly line is the booking form's own (config/stain-visit.json).
  const v = p.visit;
  const visit = v ? `
<section class="svp-levels svp-visit" id="stain-price">
  <div class="wrap">
    <h2>${esc(v.h2)}</h2>
    <p class="svp-visit-price">${esc(v.line)}</p>
    <p>${esc(STAIN_VISIT.talk)} <a href="tel:${REPO_PHONE.e164}">Call</a> or <a href="sms:${REPO_PHONE.e164}">text us</a>.</p>
    <h3>${esc(v.askH)}</h3>
    <ul class="svp-ask">${v.ask.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
    <div class="loc-cta"><a class="btn btn-primary btn-lg" href="#get-quote" data-quote-link>${esc(v.button)}</a><a class="btn btn-ghost btn-lg" href="book.html"${ctaAttrs}>Book Now</a></div>
    <h2 class="svp-more-h">${esc(v.packagesH2)}</h2>
    <p>${esc(v.packagesLine)}</p>
    <div class="svp-levels-grid svp-prices">
${v.packages.map((id) => { const k = findPackage(id); return `      <article class="svp-level"><h3>${esc(k.name)}</h3><p class="svp-price"><b>from ${money(stainInterior(k.id).priceCents)}</b> <span>with a stain visit, <s>${money(k.priceCents)}</s></span></p><p class="svp-tag">${esc(k.tagline)}</p><a class="btn btn-ghost btn-block" href="book.html" data-book-package="${esc(k.id)}" data-book-addon="stain">Book ${esc(k.name)}</a></article>`; }).join("\n")}
    </div>
  </div>
</section>
` : "";

  // "extra": one add-on with its own section on a page about something else
  // (ozone on the stain page). Its name and price come from the catalog.
  const x = p.extra;
  const extra = x ? `
<section class="svp-levels svp-visit svp-extra" id="${esc(x.addon)}">
  <div class="wrap">
    <h2>${esc(x.h2)}</h2>
    <p class="svp-visit-price">${esc(findAddon(x.addon).name)}, ${money(findAddon(x.addon).tiers[0].priceCents)}</p>
    <h3>${esc(x.forH)}</h3>
    <ul class="svp-ask">${x.for.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
${x.text.map((t) => `    <p>${esc(t)}</p>`).join("\n")}
    <div class="loc-cta"><a class="btn btn-primary btn-lg" href="#get-quote" data-quote-link>${esc(x.button)}</a><a class="btn btn-ghost btn-lg" href="tel:${REPO_PHONE.e164}">Call us</a></div>
  </div>
</section>
` : "";

  const addonLine = (id) => {
    const a = findAddon(id);
    const t = a.tiers.filter((x) => x.priceCents !== null);
    const price = t.length > 1 ? `${money(t[0].priceCents)} to ${money(t[t.length - 1].priceCents)}`
      : t[0]?.totalWith ? `${money(findPackage(t[0].totalWith).priceCents + t[0].priceCents)}+ total with ${findPackage(t[0].totalWith).name}`
      : t[0]?.withPackage ? `${money(t[0].priceCents)} (${Object.entries(t[0].withPackage).map(([pk, c]) => `${money(c)} with ${findPackage(pk).name}`).join(", ")})`
      : t[0] ? money(t[0].priceCents) : "price on request";
    return `        <li><b>${esc(a.name)}</b>, ${esc(price)}: ${esc(a.description)}</li>`;
  };
  const sizes = ["medium", "large"].map((id) => vehicleSize(id)).filter(Boolean)
    .map((s) => `${s.label} (${s.examples}) +${money(s.upchargeCents)}`).join(", ");

  const jsonld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: "Services", item: `${SITE}/services.html` },
        { "@type": "ListItem", position: 3, name: p.name, item: url },
      ] },
      { "@type": "Service", name: p.name, serviceType: p.serviceType ?? p.name, url,
        provider: { "@type": "AutoWash", "@id": `${SITE}/#business`, name: "513 Auto Clean", url: `${SITE}/` },
        areaServed: { "@type": "Place", name: "Greater Cincinnati" },
        ...((p.packages ?? []).length ? { offers: p.packages.map((id) => { const k = findPackage(id); return { "@type": "Offer", name: k.name, priceSpecification: { "@type": "PriceSpecification", minPrice: (k.priceCents / 100).toFixed(2), priceCurrency: "USD" } }; }) } : {}) },
    ],
  };

  const fill = {
    FILE: p.file, TITLE: esc(p.title), META: esc(p.meta), CANONICAL: url,
    ROBOTS: live(p) ? "" : '<meta name="robots" content="noindex" />\n',
    JSONLD: JSON.stringify(jsonld, null, 2),
    NAME: esc(p.name), EYEBROW: esc(p.eyebrow ?? p.name), H1: esc(p.h1), SUB: esc(p.sub),
    CTA_ATTRS: ctaAttrs, PAGE_BOOK: ` data-page-book="${bookKind}:${esc(bookId)}"`,
    RATING: `${Number(reviews.rating).toFixed(1)} on Google (${reviews.count} reviews)`,
    TRUST: (p.trust ?? ["UC student-owned", "We come to you", "Pay when it's done"]).map((t) => `          <li>${esc(t)}</li>`).join("\n"),
    // "quoteFirst": a business sends its list; it doesn't book online (fleet page).
    HERO_BTNS: p.quoteFirst
      ? `          <a class="btn btn-primary btn-lg" href="#get-quote" data-quote-link>Get a quote <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
          <a class="btn btn-ghost on-dark btn-lg" href="tel:${REPO_PHONE.e164}">Call us</a>`
      : `          <a class="btn btn-primary btn-lg" href="book.html"${ctaAttrs}>Book Now <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
          ${quoteButton()}`,
    FINAL_BTN: p.quoteFirst ? `<a class="btn btn-primary btn-lg" href="#get-quote" data-quote-link>Get a quote</a>` : `<a class="btn btn-primary btn-lg" href="book.html"${ctaAttrs}>Book Now</a>`,
    QUOTE: quoteBlock(p.name, { known: true, words: p.quote }),
    HERO: hero, LEVELS: visit ? visit + extra : levels,
    LOOKS: workLooks(p, ctaAttrs, isPreviewBuild()), WALL: workWall(p, isPreviewBuild()),
    HOW_H2: esc(p.howH2 ?? "How it works"),
    STEPS: p.steps.map((s) => `        <li>${esc(s)}</li>`).join("\n"),
    HONEST: p.honest ? p.honestSmall ? `      <p class="svp-sizes">* ${esc(p.honest)}</p>` : `      <p class="svp-honest"><b>Straight answer:</b> ${esc(p.honest)}</p>` : "",
    // No add-ons on a page sold as its own visit (stains).
    ADDSIDE: (p.addons ?? []).length ? `    <aside class="loc-what" aria-labelledby="svpAddH">
      <h2 id="svpAddH">${esc(p.addonsH2 ?? "Add to it")}</h2>
      <ul class="loc-points">
${p.addons.map(addonLine).join("\n")}
      </ul>
      <p class="svp-sizes">${p.prices ? `The same price on any size of vehicle. Our smallest visit is ${money(DEFAULT_RULES.minBookingCents)}. You see your exact total, with travel and tax, before you book.` : `Prices are for a small car. ${esc(sizes)}. You see your exact total, with travel and tax, before you book.`}</p>
    </aside>` : "",
    FAQ_H2: esc(p.faqH2 ?? "Common questions"),
    FAQ: p.faq.map((q) => `    <details class="loc-q"><summary>${esc(q.q)}</summary><p>${esc(q.a)}</p></details>`).join("\n"),
    WHERE: `    <p class="svp-where">We come to you anywhere in our <a href="service-area.html">service area</a>${cities.length ? `, including ${cities.map((c) => `<a href="${pageFile(c)}">${esc(c.name)}</a>`).join(", ")}` : ""}.</p>`,
  };
  let html = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in fill)) throw new Error(`render-services: no value for {{${k}}}`); return fill[k]; });
  const out = path.join(root, pageFile(p));
  if (fs.existsSync(out)) {
    const old = fs.readFileSync(out, "utf8");
    for (const part of ["HEAD", "HEADER", "FOOTER", "SCRIPTS"]) {
      const s = `<!-- CHROME:${part}:START -->\n`, e = `\n<!-- CHROME:${part}:END -->`;
      const have = old.slice(old.indexOf(s) + s.length, old.indexOf(e));
      const i = html.indexOf(s) + s.length, j = html.indexOf(e);
      html = html.slice(0, i) + have + html.slice(j);
    }
  }
  fs.writeFileSync(out, html);
}

// R2 on what a visitor reads (docs/SEO-COMPLIANCE.md): each service page's
// visible text against the others and against the pages it could copy from.
// The city pages are written first (build:locations), so they're compared too
// (validation cycle 3), as fixed pages: city against city is render-locations' job.
const versus = [...pages.map((p) => ({ name: p.slug, text: mainText(read(pageFile(p))) })),
  ...["services.html", "index.html", "faq.html", "about.html", ...loadLocations().map(pageFile)].map((f) => ({ name: f, text: mainText(read(f)), fixed: true }))];
for (let i = 0; i < versus.length; i++) for (let k = i + 1; k < versus.length; k++) {
  const A = versus[i], B = versus[k];
  if (A.fixed && B.fixed) continue;
  const a = normalWords(A.text, []), b = normalWords(B.text, []);
  const o = overlap(a, b), c = Math.max(contained(a, b), contained(b, a));
  if (o > 0.3) problems.push(`${A.name} and ${B.name} share ${o.toFixed(2)} of their text (max 0.30)`);
  if (c > 0.5) problems.push(`${A.name} and ${B.name}: over half of one page's text is in the other`);
}
problems.push(...explainsProblems(pages, findAddon));
if (problems.length) throw new Error("render-services:\n  " + problems.join("\n  "));

// Services page tab row: links to the published pages that explain a tab (page-links.mjs).
{
  let s = read("services.html");
  const a = "<!-- SERVICEGUIDES:START -->", b = "<!-- SERVICEGUIDES:END -->";
  if (s.indexOf(a) < 0 || s.indexOf(b) < 0) throw new Error("render-services: SERVICEGUIDES markers not found in services.html");
  s = s.slice(0, s.indexOf(a) + a.length) + tabGuides(pages) + s.slice(s.indexOf(b));
  fs.writeFileSync(path.join(root, "services.html"), s);
}

const published = pages.filter(live);
let sm = read("sitemap.xml");
const a = "<!-- SERVICEPAGES:START -->", b = "<!-- SERVICEPAGES:END -->";
if (sm.indexOf(a) < 0 || sm.indexOf(b) < 0) throw new Error("render-services: SERVICEPAGES markers not found in sitemap.xml");
sm = sm.slice(0, sm.indexOf(a) + a.length) + published.map((p) => `\n  <url>\n    <loc>${SITE}/${p.slug}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>0.7</priority>\n  </url>`).join("") + "\n  " + sm.slice(sm.indexOf(b));
fs.writeFileSync(path.join(root, "sitemap.xml"), sm);
console.log(`services: ${pages.length} service pages (${published.length} published, ${pages.length - published.length} draft)`);
