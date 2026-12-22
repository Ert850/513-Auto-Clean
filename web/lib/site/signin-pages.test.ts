/** While config/signin.json is off, nothing on the site mentions signing in (docs/CUSTOMER-SIGNIN.md). */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import signin from "../../../config/signin.json" with { type: "json" };
// @ts-ignore: plain ESM build script, no types
import { CHROME_PAGES, root } from "../../scripts/chrome.mjs";
// @ts-ignore: plain ESM build script, no types
import { signinFooterLink, signinMenuLink, signinPages } from "../../scripts/signin.mjs";

describe("the sign-in page and its links", () => {
  it("come and go with the switch", () => {
    expect([signinPages(false), signinFooterLink(false), signinMenuLink(false)]).toEqual([[], "", ""]);
    expect(signinPages(true)).toEqual(["my-bookings.html"]);
    for (const link of [signinFooterLink(true), signinMenuLink(true)]) expect(link).toContain('href="my-bookings.html"');
  });
  it("match the switch on every committed page, the privacy policy included", () => {
    for (const page of (CHROME_PAGES as string[]).filter((p) => p !== "my-bookings.html")) {
      expect(fs.readFileSync(path.join(root, page), "utf8").includes('href="my-bookings.html"'), page).toBe(signin.enabled);
    }
    expect(fs.readFileSync(path.join(root, "privacy.html"), "utf8").includes("sign-in link")).toBe(signin.enabled);
  });
  it("has no em-dashes in what a customer reads", () => {
    for (const f of ["my-bookings.html", "js/mybookings.js"]) expect(fs.readFileSync(path.join(root, f), "utf8"), f).not.toContain("\u2014");
  });
});
