/**
 * The Meta Pixel (js/analytics.js): nothing from Facebook before Accept on a
 * banner that names it, only four standard events after, and never on a
 * private or staff page or a build that isn't the live site. The real
 * analytics.js runs in a sandbox with a fake page.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
// @ts-expect-error: plain ESM build script, no types
import { root } from "../../scripts/chrome.mjs";

const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
const SRC = read("js/analytics.js");
const ID = "2707924966392828";

/** One page view. `choice` is what an earlier visit saved. */
function page(opts: { choice?: string; isPrivate?: boolean; pixel?: string; ga?: string; blocked?: boolean } = {}) {
  const saved = new Map(opts.choice ? [["ac-analytics", opts.choice]] : []);
  const scripts: string[] = [];
  const clicks: ((e: unknown) => void)[] = [];
  let press: ((e: unknown) => void) | null = null;
  let banner: { hidden: boolean; innerHTML: string } | null = null;
  let reloads = 0;
  const doc = {
    readyState: "interactive",
    documentElement: {},
    querySelector: (s: string) => (opts.isPrivate && s === 'meta[name="ac-private"]' ? {} : null),
    querySelectorAll: () => [],
    addEventListener: (t: string, f: (e: unknown) => void) => void (t === "click" && clicks.push(f)),
    removeEventListener() {},
    createElement: (tag: string) =>
      tag === "script"
        ? { src: "", async: false }
        : { hidden: false, innerHTML: "", setAttribute() {}, addEventListener: (_t: string, f: (e: unknown) => void) => void (press = f) },
    head: { appendChild: (s: { src: string }) => void scripts.push(s.src) },
    body: { appendChild: (b: { hidden: boolean; innerHTML: string }) => void (banner = b) },
  };
  const win: Record<string, any> = {
    AC_CONFIG: { ga4MeasurementId: opts.ga ?? "G-TEST", clarityProjectId: "", metaPixelId: opts.pixel ?? ID },
  };
  const storage = {
    getItem: (k: string) => {
      if (opts.blocked) throw new Error("blocked");
      return saved.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (opts.blocked) throw new Error("blocked");
      saved.set(k, v);
    },
  };
  vm.runInNewContext(SRC, {
    window: win,
    document: doc,
    location: { search: "", reload: () => void reloads++ },
    localStorage: storage,
    sessionStorage: storage,
    URLSearchParams,
    navigator: { webdriver: true },
  });
  return {
    win,
    saved,
    reloads: () => reloads,
    banner: () => (banner && !banner.hidden ? banner.innerHTML : ""),
    facebook: () => scripts.filter((s) => s.includes("facebook")),
    google: () => scripts.filter((s) => s.includes("googletagmanager")),
    press: (v: "granted" | "denied") => press!({ target: { closest: () => ({ getAttribute: () => v }) } }),
    tap: (href: string) => clicks.forEach((f) => f({ target: { closest: () => ({ getAttribute: () => href }) } })),
    calls: (): unknown[][] => (win.fbq?.queue ?? []).map((a: ArrayLike<unknown>) => Array.from(a)),
    events: () => (win.fbq?.queue ?? []).map((a: ArrayLike<unknown>) => Array.from(a)).filter((a: unknown[]) => a[0] === "track"),
  };
}

describe("Meta Pixel consent", () => {
  it("undecided: nothing from Facebook, whatever happens on the page", () => {
    const p = page();
    p.win.AC_TRACK("booking_complete", {}, "bk_1");
    p.tap("tel:+15135550100");
    expect(p.banner()).toContain("Meta Pixel");
    expect(p.banner()).not.toContain("never used for advertising");
    expect(p.facebook()).toEqual([]);
    expect(p.win.fbq).toBeUndefined();
  });

  it("decline: nothing from Facebook, now or on the next page", () => {
    const p = page();
    p.press("denied");
    p.win.AC_TRACK("question_sent", {});
    expect(p.saved.get("ac-analytics")).toBe("denied");
    expect(p.win.fbq).toBeUndefined();
    const next = page({ choice: "denied" });
    expect(next.banner()).toBe("");
    expect(next.facebook()).toEqual([]);
    expect(next.win.fbq).toBeUndefined();
  });

  it("accept: automatic events off before init, then one PageView", () => {
    const p = page();
    p.press("granted");
    expect(p.saved.get("ac-analytics")).toBe("granted-ads");
    expect(p.facebook()).toEqual(["https://connect.facebook.net/en_US/fbevents.js"]);
    // Init takes the id alone: no advanced matching data.
    expect(p.calls()).toEqual([["set", "autoConfig", false, ID], ["init", ID], ["track", "PageView"]]);
    expect(p.win.fbq.disablePushState).toBe(true);
    const next = page({ choice: "granted-ads" });
    expect(next.banner()).toBe("");
    expect(next.facebook()).toHaveLength(1);
    expect(next.google()).toHaveLength(1);
  });

  it("an earlier yes to analytics only is not a yes to the pixel: asked again", () => {
    const p = page({ choice: "granted" });
    expect(p.google()).toHaveLength(1);
    expect(p.facebook()).toEqual([]);
    expect(p.banner()).toContain("Meta Pixel");
    p.press("granted");
    expect(p.facebook()).toHaveLength(1);
    expect(p.google()).toHaveLength(1);
    const no = page({ choice: "granted" });
    no.press("denied");
    expect(no.reloads()).toBe(1);
    expect(no.facebook()).toEqual([]);
  });

  it("changing the answer to Decline reloads, to stop what is running", () => {
    const p = page({ choice: "granted-ads" });
    // The footer link reopens the same banner; here its button is pressed directly.
    const fresh = page();
    fresh.press("granted");
    fresh.press("denied");
    expect(fresh.reloads()).toBe(1);
    expect(p.reloads()).toBe(0);
  });

  it("loads with storage blocked, from the press itself", () => {
    const p = page({ blocked: true });
    p.press("granted");
    expect(p.facebook()).toHaveLength(1);
  });

  it("works with the pixel as the only id", () => {
    const p = page({ ga: "" });
    p.press("granted");
    expect(p.facebook()).toHaveLength(1);
    expect(p.google()).toEqual([]);
  });

  it("no pixel id (a preview): the old banner, and an old yes stays answered", () => {
    const p = page({ pixel: "" });
    expect(p.banner()).toContain("never used for advertising");
    p.press("granted");
    expect(p.saved.get("ac-analytics")).toBe("granted");
    expect(p.facebook()).toEqual([]);
    expect(page({ pixel: "", choice: "granted" }).banner()).toBe("");
  });

  it("staff and private pages: no banner and nothing from Facebook, even after an earlier Accept", () => {
    const p = page({ isPrivate: true, choice: "granted-ads" });
    p.win.AC_TRACK("booking_complete", {}, "bk_1");
    expect(p.banner()).toBe("");
    expect(p.facebook()).toEqual([]);
    expect(p.win.fbq).toBeUndefined();
    for (const f of ["admin.html", "my-bookings.html", "gift-certificate.html"]) expect(read(f), f).toContain('name="ac-private"');
    expect(read("gift-admin.html")).not.toContain("analytics.js");
  });
});

describe("Meta Pixel events", () => {
  it("Lead, Schedule and Contact, with the booking's event id and nothing else", () => {
    const p = page({ choice: "granted-ads" });
    const personal = { name: "Pat", phone: "5135550100", email: "pat@example.com", value: 200 };
    p.win.AC_TRACK("question_sent", personal);
    p.win.AC_TRACK("booking_request", personal, "bk_1");
    p.win.AC_TRACK("booking_complete", personal, "bk_2");
    p.tap("tel:+15135550100");
    // Not asked for: texts, emails and every other event.
    p.tap("sms:+15135550100");
    p.tap("mailto:pat@example.com");
    p.win.AC_TRACK("booking_step", { step: "time" });
    expect(p.events().slice(1)).toEqual([
      ["track", "Lead", {}, {}],
      ["track", "Lead", {}, { eventID: "bk_1" }],
      ["track", "Schedule", {}, { eventID: "bk_2" }],
      ["track", "Contact", {}, {}],
    ]);
  });

  it("the booking form hands over the booking's own key", () => {
    expect(read("js/funnel.js")).toMatch(/source: source\(\) \|\| '\(none\)'\s*\}, bookingKey\(\)\);/);
  });
});

describe("Meta Pixel in the shipped files", () => {
  it("no page carries a Facebook tag or a noscript image of its own", () => {
    for (const f of fs.readdirSync(root).filter((f: string) => f.endsWith(".html"))) {
      expect(read(f), f).not.toMatch(/facebook\.com\/tr|connect\.facebook\.net|fbevents/);
    }
  });

  it("the id is filled in on the live build only", () => {
    expect(read("js/config.template.js")).toContain("metaPixelId: '{{META_PIXEL_ID}}'");
    const build = read("web/scripts/render-config.mjs");
    expect(build).toContain(`META_PIXEL_ID: "${ID}"`);
    expect(build).toContain('name === "META_PIXEL_ID" && process.env.CONTEXT !== "production" ? ""');
  });

  it("the content security policy allows the script and the hits, and no frames", () => {
    const csp = read("netlify.toml").split("\n").find((l) => l.includes("Content-Security-Policy"))!;
    const part = (name: string) => csp.split(name + " ")[1]!.split(";")[0];
    expect(part("script-src")).toContain("https://connect.facebook.net");
    expect(part("img-src")).toContain("https://www.facebook.com");
    expect(part("connect-src")).toContain("https://www.facebook.com");
    expect(part("frame-src")).not.toContain("facebook");
  });

  it("the privacy policy names it", () => {
    const html = read("privacy.html");
    expect(html).toContain("Meta Pixel");
    expect(html).not.toContain("runs no advertising");
  });
});
