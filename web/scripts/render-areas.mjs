/**
 * Area pages from config/area-pages.json (Elijah, December 22: each service
 * area gets its own page). Imported by render-locations.mjs, so it runs in the
 * same build step, before the shared header and footer are written.
 *
 * What fails the build: a missing field, a title over 60 or description over
 * 155 characters, a typed business number, a town or range ZIP with no drive
 * time, and two area pages that share too much of their words.
 */
import fs from "node:fs";
import path from "node:path";
import { root, loadAreas, pageFile, overlap, typedNumbers, configWords, mainText, normalWords, placeNames } from "./locations.mjs";
import { ZIP_RANGES, DEFAULT_RULES } from "../../netlify/functions/_pricing.mjs";
import { quoteBlock, quoteButton } from "./quote.mjs";
import { travelRange, rangeText, travelLine } from "./travel-line.mjs";
import { pairPics } from "./split-hero.mjs";

const SITE = "https://513autoclean.com";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const priced = (s) => String(s).replace(/\{minimum\}/g, `$${DEFAULT_RULES.minBookingCents / 100}`);
const gallery = JSON.parse(read("data/gallery.json")).pairs ?? [];
const areas = loadAreas();
const tpl = read("web/templates/area.html");
const problems = areas.flatMap((a) => configWords(a).flatMap((t) => typedNumbers(t).map((n) => `${a.slug}: "${n}" is typed`)));

for (const a of areas) {
  for (const k of ["slug", "menu", "name", "title", "meta", "eyebrow", "h1", "sub"]) if (!a[k]) problems.push(`${a.slug}: ${k} is missing`);
  if (a.title.length > 60) problems.push(`${a.slug}: title is ${a.title.length} characters (max 60)`);
  if (a.meta.length > 155) problems.push(`${a.slug}: meta is ${a.meta.length} characters (max 155)`);
  const zips = a.travel.zips ?? ZIP_RANGES.filter((z) => z.zip.startsWith(a.travel.prefix)).map((z) => z.zip);
  const url = `${SITE}/${a.slug}`;
  const towns = a.towns.map((g) => `      <div class="area-fees">
        <h3>${esc(g.county)}</h3>
        <ul>
${g.list.map(([name, zip]) => `          <li><span>${esc(name)}</span>${zip ? `<i>${rangeText(travelRange([zip]))}</i>` : ""}</li>`).join("\n")}
        </ul>
      </div>`).join("\n");
  const jsonld = { "@context": "https://schema.org", "@graph": [
    { "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
      { "@type": "ListItem", position: 2, name: "Service area", item: `${SITE}/service-area.html` },
      { "@type": "ListItem", position: 3, name: a.name, item: url },
    ] },
    { "@type": "Service", name: a.h1, serviceType: "Mobile car detailing", url, areaServed: { "@type": "Place", name: a.name },
      provider: { "@type": "AutoWash", "@id": `${SITE}/#business`, name: "513 Auto Clean", url: `${SITE}/` } },
  ] };
  // Jobs done in this area, drawn like the city pages' cards.
  for (const j of a.jobs ?? []) if (!gallery.some((p) => p.slug === j.pair)) throw new Error(`render-areas: ${a.slug}: no gallery pair "${j.pair}"`);
  const jobs = a.jobs?.length ? `
<section class="loc-jobs">
  <div class="wrap">
    <h2>Jobs we've done here</h2>
    <div class="loc-jobs-grid">
${a.jobs.map((j) => `      <figure class="loc-job"><span class="loc-job-pics svp-split">${pairPics(gallery.find((p) => p.slug === j.pair))}</span><figcaption><b>${esc(j.vehicle)}</b> ${esc(j.note)}</figcaption></figure>`).join("\n")}
    </div>
  </div>
</section>
` : "";
  const fill = {
    JOBS: jobs,
    TITLE: esc(a.title), META: esc(a.meta), CANONICAL: url,
    ROBOTS: a.index === true ? "" : '<meta name="robots" content="noindex" />\n',
    JSONLD: JSON.stringify(jsonld, null, 2), NAME: esc(a.name), EYEBROW: esc(a.eyebrow), H1: esc(a.h1), SUB: esc(a.sub),
    QUOTE_BTN: quoteButton(), QUOTE: quoteBlock(a.name), TRAVEL: travelLine(zips, a.name),
    PARAS: a.paragraphs.map((p) => `      <p>${esc(priced(p))}</p>`).join("\n"),
    TOWNS: towns,
    FAQ: a.faq.map((q) => `    <details class="loc-q"><summary>${esc(q.q)}</summary><p>${esc(priced(q.a))}</p></details>`).join("\n"),
    OTHERS: areas.filter((o) => o !== a).map((o) => `<a href="${pageFile(o)}">${esc(o.menu)}</a>`).join(", "),
  };
  let html = tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in fill)) throw new Error(`render-areas: no value for {{${k}}}`); return fill[k]; });
  // Keep the shared chrome the page already has, so a rebuild changes nothing.
  const out = path.join(root, pageFile(a));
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
// The same duplicate measure as the city pages (docs/SEO-COMPLIANCE.md R2), on each page's own words.
const own = areas.map((a) => ({ a, words: normalWords([a.sub, ...a.paragraphs, ...a.faq.flatMap((q) => [q.q, q.a])].join(" "), placeNames(a)) }));
for (let i = 0; i < own.length; i++) for (let k = i + 1; k < own.length; k++) {
  const o = overlap(own[i].words, own[k].words);
  if (o > 0.3) problems.push(`${own[i].a.slug} and ${own[k].a.slug} share ${o.toFixed(2)} of their words (max 0.30)`);
}
if (problems.length) throw new Error("render-areas:\n  " + problems.join("\n  "));
console.log(`areas: ${areas.length} area pages (${areas.filter((a) => a.index === true).length} open to search)`);
