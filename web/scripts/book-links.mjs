/**
 * Where the site's Book links go (config/booking-page.json "bookLinks").
 *
 * "page" (Imperion, November 14, for the toll-free verification): every Book
 * link on every page except the booking page itself goes to /book, where the
 * SMS and marketing consent boxes are, and the form opens from there. The
 * package or interest a link carried rides along in the query
 * (/book?package=full-interior), and funnel.js applies it when the form opens.
 *
 * "inline": the links stay book.html and open the form in place, as before.
 *
 * Applied to dist/ only, like the phone number: the source pages keep
 * href="book.html", so switching back is one word and the next build.
 */
import fs from "node:fs";
import path from "node:path";
import { arrivalQuery, arrivalStainType, arrivalStainWith } from "../../netlify/functions/_pricing.mjs";

export const BOOK_PAGE = "/book";

export function bookLinksSetting(cfg) {
  const v = cfg?.bookLinks ?? "inline";
  if (v !== "page" && v !== "inline") {
    throw new Error(`config/booking-page.json: bookLinks must be "page" or "inline", not ${JSON.stringify(v)}`);
  }
  return v;
}

/**
 * Every address that means "book" (review, November 14: the home hero's Book
 * Now was a jump to the "Ready to book?" section, #quote, and the 404 page's
 * was /#book, so matching book.html alone missed both). Audit by what a link
 * SAYS (Book, booking) as well as where it points: book-links.test.ts does.
 */
const BOOK_HREF = /\bhref="(?:(?:\.\/)?book\.html|#quote|#book|\/#book|(?:\/|\.\/)?index\.html#book)"/;

/** Rewrites one page's Book links to /book, keeping what each link carried. */
export function routeBookLinks(page) {
  let n = 0;
  // A service page says what its visitors came for (render-services.mjs,
  // <main data-page-book>), so its header, menu and bottom bar Book links
  // carry that too, not only the buttons in the page (Elijah, December 22).
  const about = /<main\b[^>]*\bdata-page-book="(package|addon|intent):([a-z0-9-]+)"/.exec(page);
  const html = !about ? page : page.replace(new RegExp(`<a\\b[^>]*${BOOK_HREF.source}[^>]*>`, "g"), (tag) =>
    /\bdata-book-(?:package|interest|addon|intent|browse)\b/.test(tag) ? tag : tag.replace(/>$/, ` data-book-${about[1]}="${about[2]}" data-book-general>`));
  const out = html.replace(new RegExp(`<a\\b[^>]*${BOOK_HREF.source}[^>]*>`, "g"), (tag) => {
    n++;
    const pkg = /\bdata-book-package="([a-z0-9-]+)"/.exec(tag);
    const interest = /\bdata-book-interest="([a-z0-9-]+)"/.exec(tag);
    const addon = /\bdata-book-addon="([a-z0-9-]+)"/.exec(tag);
    const stain = /\bdata-book-stain="([a-z0-9-]+)"/.exec(tag);
    const browse = /\bdata-book-browse\b/.test(tag);
    const side = /\bdata-book-intent="([a-z0-9-]+)"/.exec(tag);
    // The address words come from config/booking-page.json bookLinkParams.
    const q = pkg && addon?.[1] === "stain" ? arrivalStainWith(pkg[1]) : pkg ? arrivalQuery("package", pkg[1]) : interest ? arrivalQuery("interest", interest[1])
      : addon?.[1] === "stain" && stain ? arrivalStainType(stain[1]) : addon ? arrivalQuery("addon", addon[1]) : side ? arrivalQuery("intent", side[1]) : browse ? arrivalQuery("browse") : "";
    return tag.replace(BOOK_HREF, `href="${BOOK_PAGE}${q}"`);
  });
  // Marks the page, so an old address that opens the form here (/#book, the
  // /book.html redirect, #schedule) is sent to /book instead (funnel.js).
  return { html: n ? out.replace(/<html\b(?![^>]*data-book-links)/, '<html data-book-links="page"') : out, count: n };
}

/** Every published page but the booking page. Returns how many links moved. */
export function routeDist(dist, cfg) {
  if (bookLinksSetting(cfg) !== "page") return 0;
  let total = 0;
  for (const f of fs.readdirSync(dist)) {
    if (!f.endsWith(".html") || f === "booking.html") continue;
    const file = path.join(dist, f);
    const { html, count } = routeBookLinks(fs.readFileSync(file, "utf8"));
    if (count) fs.writeFileSync(file, html);
    total += count;
  }
  return total;
}
