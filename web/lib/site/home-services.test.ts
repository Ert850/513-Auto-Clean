/** The home page's four service buttons (config/home-services.json), and their link switch. */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// @ts-expect-error plain ESM build script
import { routeBookLinks } from "../../scripts/book-links.mjs";

const root = path.resolve(__dirname, "../../..");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "config/home-services.json"), "utf8"));
const season = JSON.parse(fs.readFileSync(path.join(root, "config/season.json"), "utf8"));
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
type Button = { label: string; image?: string; split?: string[]; book: { intent?: string; interest?: string } };
/** The buttons on the page now: exterior ones are out while showExterior is false. */
const isExterior = (b: Button) => b.book.intent === "exterior" || b.book.interest === "showroom-exterior";
const shown: Button[] = cfg.buttons.filter((b: Button) => season.showExterior || !isExterior(b));
const region = home.slice(home.indexOf("<!-- HOME:SERVICES:START -->"), home.indexOf("<!-- HOME:SERVICES:END -->"));

describe("the service buttons", () => {
  it("are built from the config, one per button, in order", () => {
    const labels = [...region.matchAll(/<span class="pk-l">(.*?) <i/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));
    expect(labels).toEqual(shown.map((b) => b.label));
    expect(region).toContain(`>${cfg.title}</h2>`);
  });
  it("every photo exists", () => {
    for (const b of cfg.buttons) for (const src of b.split ?? [b.image]) expect(fs.existsSync(path.join(root, src)), src).toBe(true);
  });
  it('linkTo "book": each is a Book link carrying its service, so bookLinks routes it like every other', () => {
    if (cfg.linkTo !== "book") return;
    const tags = [...region.matchAll(/<a class="pk"[^>]*>/g)].map((m) => m[0]);
    expect(tags.length).toBe(shown.length);
    for (const t of tags) expect(t).toContain('href="book.html"');
    const routed = routeBookLinks(region).html;
    expect(routed).toContain('href="/book?intent=interior"');
    if (season.showExterior) expect(routed).toContain('href="/book?interest=showroom-exterior"');
  });
});

describe("a service page's Book links", () => {
  it("all start with that page's service, the header and bottom bar too", () => {
    const page = '<header><a class="btn" href="book.html">Book Now</a></header><main data-page-book="addon:stain"><a href="book.html" data-book-package="full-interior">Book Full Interior</a></main><a class="mb-quote" href="book.html">Book</a>';
    const links = [...routeBookLinks(page).html.matchAll(/href="(\/book[^"]*)"/g)].map((m) => m[1]);
    expect(links).toEqual(["/book?addon=stain", "/book?package=full-interior", "/book?addon=stain"]);
  });
  it("every service page says what its bookings start with", () => {
    for (const f of fs.readdirSync(path.join(root, "config/services"))) {
      const s = JSON.parse(fs.readFileSync(path.join(root, "config/services", f), "utf8"));
      const [kind, id] = Object.entries(s.book)[0]!;
      expect(fs.readFileSync(path.join(root, `${s.slug}.html`), "utf8"), f).toContain(`<main data-page-book="${kind}:${id}">`);
    }
  });
});

describe("showExterior, the home page's exterior switch (Elijah, December 22)", () => {
  /** Runs the real render-site.mjs on a copy of the site, with the switch in each position. */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "home-ext-"));
  for (const d of ["web/scripts", "web/partials", "config", "data"]) fs.cpSync(path.join(root, d), path.join(tmp, d), { recursive: true });
  fs.mkdirSync(path.join(tmp, "netlify/functions"), { recursive: true });
  fs.copyFileSync(path.join(root, "netlify/functions/_pricing.mjs"), path.join(tmp, "netlify/functions/_pricing.mjs"));
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith(".html"))) fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  fs.mkdirSync(path.join(tmp, "images")); // render-site only checks that a photo exists
  for (const f of fs.readdirSync(path.join(root, "images"))) fs.writeFileSync(path.join(tmp, "images", f), "");
  const render = (showExterior: boolean, env: Record<string, string> = { CONTEXT: "production" }) => {
    fs.writeFileSync(path.join(tmp, "config/season.json"), JSON.stringify({ ...season, showExterior }));
    execFileSync(process.execPath, [path.join(tmp, "web/scripts/render-site.mjs")], { stdio: "pipe", env: { ...process.env, PREVIEW_BUILD: "", ...env } });
    return Object.fromEntries(["index.html", "services.html", "faq.html", "booking.html"].map((f) => [f, fs.readFileSync(path.join(tmp, f), "utf8")]));
  };
  const off = render(false), on = render(true), offAgain = render(false);
  const body = (h: string) => h.slice(h.indexOf("CHROME:HEADER:END"), h.indexOf("CHROME:FOOTER:START"));

  it("off: no exterior package, button, tab, offer or Register interest on the home page", () => {
    // The hero photo's file name is the only "exterior" left in the visible page.
    const text = body(off["index.html"]!).replace(/images\/hero-exterior[^" ]*/g, "").replace(/<!--[\s\S]*?-->/g, "");
    expect(text).not.toMatch(/exterior|register interest|paint correction|ceramic/i);
    expect(text.match(/student-owned team you can trust/g)).toHaveLength(1);
    expect(text).toContain("We detail your car inside and out, at your home or work.");
    expect(off["index.html"]).toMatch(/id="baGrid" data-skip="infiniti-floor muddy-back-floor rusty-wheel headlight-hood sunman-driver-floor sunman-back-floor indian-hill-back-seat west-price-hill-front-floor west-price-hill-cargo-floor"/);
    expect(text).toContain("See all add-ons");
    expect(text).toContain("Book Full Interior");
  });
  it("on: everything is back, and off again gives the same page", () => {
    const text = body(on["index.html"]!);
    for (const w of ["Book Full Exterior", 'data-panel="exterior"', "together?"]) expect(text, w).toContain(w);
    // Not ready to sell: it shows in neither position (owner, December 22).
    for (const h of [on, off]) for (const f of Object.keys(h)) expect(body(h[f]!), f).not.toMatch(/Register interest|Paint Correction and Protection|Paint Correction \+|coming soon/i);
    // The pairs only an area page uses, or held back, stay out. The two pairs only an area page uses stay out ("mainGallery": false).
    expect(text).toMatch(/id="baGrid" data-skip="infiniti-floor muddy-back-floor rusty-wheel headlight-hood sunman-driver-floor sunman-back-floor indian-hill-back-seat west-price-hill-front-floor west-price-hill-cargo-floor"/);
    expect(text.match(/See all add-ons/g)).toHaveLength(1);
    expect(offAgain).toEqual(off);
  });
  it("a card opens its service page on a preview; live, a page still in draft is never linked", () => {
    const cards = (h: string) => [...h.matchAll(/<a class="pk" href="([^"]*)"/g)].map((m) => m[1]);
    expect(cards(render(false, { CONTEXT: "deploy-preview" })["index.html"]!)).toEqual(["interior-car-detailing-cincinnati.html", "car-stain-odor-treatment-cincinnati.html"]);
    const drafts = fs.readdirSync(path.join(root, "config/services")).map((f) => JSON.parse(fs.readFileSync(path.join(root, "config/services", f), "utf8"))).filter((s) => s.status === "draft");
    for (const d of drafts) expect(cards(off["index.html"]!)).not.toContain(`${d.slug}.html`);
  });
  it("changes every page that lists services, and what search engines read there", () => {
    expect(on["services.html"]).toContain("Full Exterior");
    expect(body(off["services.html"]!).replace(/<!-- EXTERIOR:START -->[\s\S]*?<!-- EXTERIOR:END -->/g, "").replace(/<!--[\s\S]*?-->/g, "")).not.toMatch(/Full Exterior|Basic Exterior|Express Exterior/);
    const head = (h: string) => h.slice(0, h.indexOf("</head>"));
    expect(head(on["index.html"]!)).toContain('"name": "Full Exterior"');
    expect(head(off["index.html"]!)).not.toContain("Exterior\"");
  });
});
