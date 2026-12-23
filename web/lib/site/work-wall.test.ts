/** The picker and photo wall on the service pages (web/scripts/work-wall.mjs), and what the season switch offers. */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { workPairs, workLooks, workWall } from "../../scripts/work-wall.mjs";
import { isOffered, offeredAddons } from "../catalog/offered";
import { findPackage } from "../catalog/seed";
import { findAddon } from "../catalog/addons";

const root = path.resolve(__dirname, "../../..");
const page = JSON.parse(fs.readFileSync(path.join(root, "config/services/interior-car-detailing-cincinnati.json"), "utf8"));

describe("service page photos", () => {
  it("leaves out every photo the owner hasn't seen, except on a preview", () => {
    const seen = workPairs(false).pairs, all = workPairs(true).pairs;
    expect(seen.every((p: { reviewed: boolean }) => p.reviewed === true)).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(seen.length);
    if (seen.length < 6) expect(workWall(page, false)).toBe("");
  });
  it("shows a before and an after for each look, and promises nothing", () => {
    const html = workLooks(page, "", true);
    if (!html) return;
    expect((html.match(/<figcaption>Before/g) ?? []).length).toBe((html.match(/<figcaption>After/g) ?? []).length);
    expect(html).not.toMatch(/100%|guarantee|removes|like new/i);
  });
});

describe("what's offered (config/season.json)", () => {
  it("hides exterior work until spring, and keeps glass and interiors", () => {
    expect(isOffered(findPackage("full-exterior")!, false)).toBe(false);
    expect(isOffered(findPackage("full-interior")!, false)).toBe(true);
    // An interior add-on all year (Elijah, December 22).
    expect(isOffered(findAddon("headlight")!, false)).toBe(true);
    expect(isOffered(findAddon("glass-windshield")!, false)).toBe(true);
  });
  it("brings exterior back with the switch, but not what we can't do yet", () => {
    expect(isOffered(findPackage("full-exterior")!, true)).toBe(true);
    expect(isOffered(findAddon("scratch-reduction")!, true)).toBe(false);
    expect(isOffered(findAddon("ceramic-coating")!, true)).toBe(false);
    expect(offeredAddons("glass").map((a) => a.id)).toEqual(["glass-windows", "glass-windshield"]);
  });
});
