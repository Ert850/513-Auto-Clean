/** The Instagram bio link, 513autoclean.com/ig (lp-instagram.html). */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { REPO_PHONE } from "./business.js";
// @ts-expect-error plain ESM build script
import { routeBookLinks } from "../../scripts/book-links.mjs";

const root = path.resolve(__dirname, "../../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
const page = read("lp-instagram.html");

describe("the Instagram page", () => {
  it("/ig leads to it with a 302 and labels the visit", () => {
    expect(read("netlify.toml")).toMatch(
      /from = "\/ig"\r?\n\s*to = "\/lp-instagram\.html\?utm_source=instagram&utm_medium=social&utm_campaign=bio"\r?\n\s*status = 302/);
    expect(page, "analytics.js reads the label").toMatch(/<script src="js\/analytics\.js/);
  });
  it("offers three choices, in order, and nothing else", () => {
    const links = [...page.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(links).toEqual(["book.html", "index.html#gallery", `sms:${REPO_PHONE.e164}`]);
    expect(routeBookLinks(page).html).toContain('href="/book"');
  });
  it("stays out of search and the sitemap", () => {
    expect(page).toContain('<meta name="robots" content="noindex" />');
    expect(page).not.toMatch(/rel="canonical"/);
    expect(read("sitemap.xml")).not.toContain("lp-instagram");
  });
  it("its photo is a reviewed gallery photo, and the rating comes from the data", () => {
    const slug = /images\/ba-(.+?)-after-760\.webp/.exec(page)?.[1];
    const pair = JSON.parse(read("data/gallery.json")).pairs.find((p: { slug: string }) => p.slug === slug);
    expect(pair && pair.reviewed !== false).toBe(true);
    const r = JSON.parse(read("data/reviews.json"));
    expect(page).toContain(`Rated ${r.rating.toFixed(1)} from ${r.count} reviews on Google`);
  });
});
