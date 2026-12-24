/**
 * Assembles the publish directory.
 *
 * Netlify used to publish the repository root, which would have made
 * context_outline.txt, docs/, the TypeScript source, the database schema and
 * (after a build) web/node_modules into public URLs the day the branch
 * deployed. A CLI deploy from a laptop would have shipped web/.env.local
 * too, because the CLI does not read .gitignore.
 *
 * So the site is now copied, file by file, into dist/, and only dist/ is
 * published. Images are copied only if something references them: the repo
 * carries about 11MB of photos that nothing on the page uses.
 *
 * Run last in `npm run build`.
 */
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stampPhone } from "./phone-stamp.mjs";
import { slimHtml } from "./slim-html.mjs";
import { applyCleanUrls, checkDist } from "./site-urls.mjs";
import { llmsTxt } from "./llms-txt.mjs";
import { SEED_CATALOG, isOffered, businessPhone } from "../../netlify/functions/_pricing.mjs";
import { routeDist } from "./book-links.mjs";
import { distPages, isPreviewBuild, unreviewedPairs } from "./locations.mjs";
import { signinPages } from "./signin.mjs";
import { GIFT_TOOL_PAGES, giftPages, loadGiftCards } from "./gift-cards.mjs";
import { choicesDistPages, offerDistPages } from "./offers.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const dist = path.join(root, "dist");

const FILES = [
  "index.html",
  "terms.html",
  "privacy.html",
  "404.html",
  "services.html",
  "about.html",
  "service-area.html",
  "faq.html",
  "contact.html",
  // Print landing pages (QR codes), not linked from the site and not in the sitemap.
  "lp-golf.html",
  "lp-prestige.html",
  // The Instagram bio link, /ig (December 22). Not in the sitemap.
  "lp-instagram.html",
  // The Google Business Profile's booking link, /book (A2P plan T7). Not in the sitemap.
  "booking.html",
  "styles.css",
  "book.css",
  "script.js",
  "robots.txt",
  "sitemap.xml",
  "manifest.webmanifest",
  // City and service pages, written by render-locations.mjs and render-services.mjs.
  // Drafts reach previews only (distPages in locations.mjs): Netlify sets
  // CONTEXT, and every other build gets published pages alone
  // (docs/SEO-COMPLIANCE.md R1).
  ...distPages(),
  // The gift card page, unless config/gift-cards.json has gift cards off, and
  // the card's own page and Elijah's lookup page, which stay either way.
  ...giftPages(),
  ...GIFT_TOOL_PAGES,
  // The team portal (docs/ADMIN-PORTAL.md): noindex, never linked.
  "admin.html",
  "team.css",
  "team.webmanifest",
  "admin-sw.js",
  // The customer's page behind a PayPal or Venmo code from the team app: noindex, never linked.
  "pay.html",
  // Ad offer pages: only the ones switched on, plus the rest on previews.
  ...offerDistPages(),
  // Every offer on one page, whenever any offer page is published.
  ...choicesDistPages(),
  // Customer sign-in, while config/signin.json has it on.
  ...signinPages(),
];
const DIRS = ["js", "data"];

function copy(rel) {
  const from = path.join(root, rel);
  const to = path.join(dist, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return fs.statSync(to).size;
}

// A gift card page whose buy buttons do nothing must never reach the live
// site: previews may show it while the checkout is being built.
{
  const gc = loadGiftCards();
  if (gc.mode !== "off" && !gc.checkout.enabled && !isPreviewBuild()) {
    console.error('build-dist: config/gift-cards.json has gift cards on but checkout.enabled is false. Switch the checkout on, or set mode "off".');
    process.exit(1);
  }
}

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

let bytes = 0;
let count = 0;

for (const f of FILES) {
  if (!fs.existsSync(path.join(root, f))) throw new Error(`build-dist: missing ${f}`);
  bytes += copy(f);
  count++;
}

for (const d of DIRS) {
  for (const f of fs.readdirSync(path.join(root, d))) {
    if (f.endsWith(".map")) continue;
    // Source for the build, not part of the site. Publishing it would put a
    // second copy of the config on the web, with {{PLACEHOLDERS}} in it,
    // which is only ever confusing.
    if (f.endsWith(".template.js")) continue;
    bytes += copy(path.join(d, f));
    count++;
  }
}

/*
 * MINIFY THE HAND WRITTEN JAVASCRIPT ON THE WAY OUT.
 *
 * js/funnel.js is 220KB of plain browser JavaScript, most of it the comments
 * that make it maintainable, and every one of those bytes was being sent to
 * every visitor. The pricing bundle has been minified by esbuild since the
 * day it existed; these files simply never went through it.
 *
 * Minified in dist/ only, so what is read, edited, diffed and reviewed is
 * always the readable file. The ?v= stamps are hashes of the SOURCE, which
 * is correct: minification is deterministic, so the same source always
 * produces the same output, and the stamp still changes whenever the file
 * that anyone actually edits does.
 *
 * Not bundled, only minified. The load order in index.html is deliberate and
 * these files talk to each other through globals.
 */
const MINIFY = ["script.js", ...fs.readdirSync(path.join(root, "js")).filter((f) => f.endsWith(".js")).map((f) => path.join("js", f))];

let saved = 0;
for (const rel of MINIFY) {
  const to = path.join(dist, rel);
  if (!fs.existsSync(to)) continue;
  const source = fs.readFileSync(to, "utf8");
  try {
    // The JS API rather than the CLI: on Windows node_modules/.bin/esbuild is
    // a shell script, and spawning it fails with ENOENT.
    const out = await esbuild.transform(source, { minify: true, target: "es2018", loader: "js" });
    fs.writeFileSync(to, out.code);
    saved += Buffer.byteLength(source) - Buffer.byteLength(out.code);
  } catch (err) {
    // A file esbuild will not parse is a file the browser would also have
    // refused. Better to stop the build than to publish it unminified and
    // wonder later why the numbers moved.
    throw new Error("build-dist: could not minify " + rel + ": " + err.message);
  }
}
bytes -= saved;

// Exterior work in a page's own words: left out of the built site while config/season.json has it off.
const SEASON = JSON.parse(fs.readFileSync(path.join(root, "config/season.json"), "utf8"));
const inSeason = (html) => SEASON.showExterior ? html : html.replace(/<!-- EXTERIOR:START -->[\s\S]*?<!-- EXTERIOR:END -->/g, "");

// Pages: comments and indentation out, everything visible unchanged (slim-html.mjs).
for (const rel of FILES.filter((f) => f.endsWith(".html"))) {
  const to = path.join(dist, rel);
  const source = fs.readFileSync(to, "utf8");
  const out = slimHtml(inSeason(source));
  fs.writeFileSync(to, out);
  saved += Buffer.byteLength(source) - Buffer.byteLength(out);
  bytes -= Buffer.byteLength(source) - Buffer.byteLength(out);
}

// Where the Book links go: config/booking-page.json "bookLinks" (see book-links.mjs).
{
  const moved = routeDist(dist, JSON.parse(fs.readFileSync(path.join(root, "config/booking-page.json"), "utf8")));
  if (moved) console.log(`book links: ${moved} links now go to /book`);
}

// One address per page, then the AI guide that lists them (site-urls.mjs,
// llms-txt.mjs). Both write into dist/, so they come BEFORE the phone stamp:
// its "no trace of the old number" check only covers files that exist when
// it runs (validation, November 18: llms.txt and _redirects were written
// after it).
const cleanPageCount = applyCleanUrls(dist).length;
fs.writeFileSync(path.join(dist, "llms.txt"), llmsTxt({
  dist,
  catalog: { ...SEED_CATALOG, packages: SEED_CATALOG.packages.filter((p) => isOffered(p, SEASON.showExterior)) },
  phone: businessPhone().display, // reads BUSINESS_PHONE itself; the stamp below then checks no old number is left
}));

// The published phone number: BUSINESS_PHONE in Netlify, swapped into every
// page, script and generated file here (A2P plan T1). Unset, nothing changes.
// Runs after everything that writes into dist/. See phone-stamp.mjs.
{
  const { phone, changed } = stampPhone(dist);
  if (changed.length) console.log(`phone: ${phone.display} (BUSINESS_PHONE) written into ${changed.length} files`);
}

// Everything a crawler reads agrees (site-urls.mjs).
{
  const problems = checkDist(dist);
  if (problems.length) {
    console.error("build-dist: the published pages disagree about their addresses or headings:\n  " + problems.join("\n  "));
    process.exit(1);
  }
  console.log(`addresses: ${cleanPageCount} pages at clean addresses, llms.txt written`);
}

/* ---- images: only what the page can reach ---- */

const textFiles = [
  ...FILES.filter((f) => /\.(html|css|js|xml)$/.test(f)),
  ...fs.readdirSync(path.join(root, "js")).map((f) => path.join("js", f)),
  ...fs.readdirSync(path.join(root, "data")).map((f) => path.join("data", f)),
];
const referenced = new Set([
  // Linked from the manifest and the head, so no stylesheet or script names
  // them and the scan below would leave them behind.
  "apple-touch-icon.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  // The logo at the top of the booking emails (send-confirmation.mjs SHELL):
  // no page names it, so the scan below would leave it out.
  "email-logo.png",
]);
for (const f of textFiles) {
  const text = fs.readFileSync(path.join(root, f), "utf8");
  // mp4 and webm: the booking page's video (config/booking-page.json).
  for (const m of text.matchAll(/images\/([A-Za-z0-9._-]+\.(?:jpg|jpeg|png|webp|avif|svg|mp4|webm))/g)) {
    referenced.add(m[1]);
  }
}
/*
 * The gallery names its pairs by slug and builds the paths in JS, so nothing
 * above can see them.
 *
 * Only the RESIZED files ship. The full size exports stay in the repo as the
 * masters to re-cut from, and are about 250KB each: twelve of them was three
 * megabytes on a page where the widest a card is ever painted is around 560
 * points.
 */
{
  const gallery = JSON.parse(fs.readFileSync(path.join(root, "data/gallery.json"), "utf8"));
  const unchecked = unreviewedPairs(gallery);
  if (unchecked.length && !isPreviewBuild()) {
    console.error(`build-dist: photos not checked yet in data/gallery.json: ${unchecked.join(", ")}.\n` +
      `  A person checks each pair against the list in data/gallery.json _howToAdd (A to G), then sets "reviewed": true or removes it.\n` +
      `  To build a preview anyway: PREVIEW_BUILD=1 npm run build.`);
    process.exit(1);
  }
}
try {
  const gallery = JSON.parse(fs.readFileSync(path.join(root, "data/gallery.json"), "utf8"));
  for (const p of gallery.pairs ?? []) {
    for (const side of ["before", "after"]) {
      for (const w of p.widths ?? [420, 760]) {
        referenced.add(`ba-${p.slug}-${side}-${w}.webp`);
      }
      // One JPEG, for the few browsers with no WebP.
      referenced.add(`ba-${p.slug}-${side}-760.jpg`);
    }
  }
} catch {
  /* no gallery, nothing to add */
}

let imgBytes = 0;
let skipped = 0;
for (const f of fs.readdirSync(path.join(root, "images"))) {
  if (!referenced.has(f)) {
    skipped++;
    continue;
  }
  imgBytes += copy(path.join("images", f));
  count++;
}

console.log(
  `dist/: ${count} files, ${(bytes / 1024).toFixed(0)}KB of code and data ` +
    `(${(saved / 1024).toFixed(0)}KB minified away), ` +
    `${(imgBytes / 1024 / 1024).toFixed(1)}MB of images (${skipped} unreferenced images left out)`,
);
