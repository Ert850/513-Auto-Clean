/**
 * The team app's how-to guides (docs/DETAILER-GUIDES.md). They're public and
 * people work from them, so: nothing private, nothing about a product or a
 * machine without a source, a guide for everything that can be booked, and the
 * file the app loads is the one this content makes.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
// @ts-expect-error plain JS build script
import { appGuides, loadGuides, problems } from "../../scripts/guides.mjs";
import { ADDONS, unavailableReason } from "../catalog/addons";
import { SEED_CATALOG } from "../catalog/seed";

const root = path.resolve(__dirname, "../../..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const after = (change: (d: Any) => void) => { const d = structuredClone(loadGuides()); change(d); return problems(d).join("\n"); };
const say = (text: string, src = "plain") => after((d) => d.guides[0].sections[0].steps.push({ text, src }));

describe("the guides file", () => {
  it("has nothing wrong with it", () => expect(problems(loadGuides())).toEqual([]));

  it("stops the build on anything private", () => {
    expect(say("Text 513 555 0100 when you leave.")).toMatch(/phone number/);
    expect(say("Send it to someone@example.com.")).toMatch(/email address/);
    expect(say("Meet at 118 Sample Ridge Ln.")).toMatch(/street address/);
    expect(say("It's in 45202.")).toMatch(/ZIP/);
    expect(say("The gate code is 4411.")).toMatch(/access code/);
    expect(say("Charge $20 more.")).toMatch(/amount of money/);
    expect(say("Your hourly rate starts here.")).toMatch(/pay/);
  });

  it("wants the owner's or the maker's source for products, machines and times", () => {
    expect(say("Leave the degreaser on for a bit.")).toMatch(/needs the owner's or the maker's source/);
    expect(say("Wait 10 minutes.")).toMatch(/needs the owner's or the maker's source/);
    expect(say("Wait 10 minutes.", "catalog")).toBe("");
    expect(say("Anything.", "someone-said")).toMatch(/isn't listed/);
    expect(after((d) => delete d.guides[0].sections[0].steps[0].src)).toMatch(/has no source/);
  });

  it("stops on a gap in what's covered", () => {
    expect(after((d) => { d.guides = d.guides.filter((g: Any) => g.id !== "ozone"); })).toMatch(/Ozone.*can be booked but has no guide/);
    expect(after((d) => { d.guides = d.guides.filter((g: Any) => g.id !== "full-interior"); })).toMatch(/Full Interior can be booked but has no guide/);
    expect(after((d) => { d.parts.blowout.steps.forEach((s: Any) => delete s.covers); })).toMatch(/doesn't cover/);
    expect(after((d) => { d.guides.find((g: Any) => g.id === "ozone").for.addons.push("ozzone"); })).toMatch(/isn't in the catalog/);
  });

  it("stops on a broken entry", () => {
    expect(after((d) => { d.guides[0].checked = "2999-01-01"; })).toMatch(/last checked/);
    expect(after((d) => { d.guides[0].checked = "soon"; })).toMatch(/last checked/);
    expect(after((d) => { d.guides[1].id = d.guides[0].id; })).toMatch(/there twice/);
    expect(after((d) => { d.guides[0].see = ["nowhere"]; })).toMatch(/doesn't exist/);
    expect(after((d) => { d.guides[0].sections[0].steps[0].photo = { file: "guide-none.webp", alt: "A mat" }; })).toMatch(/photo/);
    expect(after((d) => { d.guides[0].sections[0].steps[0].video = { url: "https://example.com/v", title: "Mats" }; })).toMatch(/YouTube/);
    expect(after((d) => { d.guides[0].sections[0].steps[0].text = "Wait \u2014 then go."; })).toMatch(/long dash/);
    expect(after((d) => { d.guides[0].group = "owner"; })).toMatch(/owner guides/);
  });
});

describe("what the app loads", () => {
  const out = appGuides(loadGuides());

  it("is built from the file as it is now (npm run build:guides)", () => {
    expect(read("js/guides.js")).toContain(JSON.stringify(out));
  });

  it("leaves the sources and the film list behind", () => {
    const t = read("js/guides.js");
    expect(t).not.toMatch(/"src"|"shot"|private calendar|job-2026/);
  });

  it("finds a guide for every line a booking can write", () => {
    const ids = new Set(out.guides.map((g: Any) => g.id));
    for (const p of SEED_CATALOG.packages.filter((x) => !x.comingSoon)) expect(ids.has(out.packs[p.name.toLowerCase()]), p.name).toBe(true);
    for (const a of ADDONS.filter((x) => !unavailableReason(x))) {
      const hit = out.adds.find(([w]: [string]) => a.name.toLowerCase().includes(w));
      expect(loadGuides().guides.find((g: Any) => g.id === hit?.[1])?.for.addons, a.name).toContain(a.id);
    }
  });

  it("gives every step in a guide its own id, so ticks can't mix", () => {
    for (const g of out.guides) { const l = g.parts.flatMap((p: Any) => p.s.map((s: Any) => s.i)); expect(new Set(l).size, g.id).toBe(l.length); }
  });

  it("loads before the app, and saves with it for no signal", () => {
    const page = read("admin.html");
    expect(page.indexOf('src="js/guides.js')).toBeGreaterThan(0);
    expect(page.indexOf('src="js/guides.js')).toBeLessThan(page.indexOf('src="js/crew.js'));
    expect(read("admin-sw.js")).toMatch(/team-pictures/);
  });
});
