/**
 * js/config.js, built from js/config.template.js and the environment.
 *
 * The keys in that file are all public by design, but they were still
 * committed, which meant two bad days: Netlify's secret scanner failed every
 * build on sight of an `AIza...`, and there was no way to give a Deploy
 * Preview a test Stripe key while production had a live one, because there
 * was only ever one file.
 *
 * So: one place for every key, the Netlify environment, and nothing in the
 * repo to leak or to scan. An unset variable becomes an empty string, which
 * every consumer already treats as "that feature is off" rather than as an
 * error.
 *
 * RUNS BEFORE build:stamp, deliberately. The stamp is a hash of the file's
 * contents and js/* is served immutable for a year, so writing the keys in
 * after stamping would pin browsers to a stale config until the cache
 * expired. Order matters more here than it looks.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { abLast, abState, checkExperimentPages, experimentsForPage } from "./experiments.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TEMPLATE = path.join(root, "js/config.template.js");
const OUT = path.join(root, "js/config.js");

/**
 * The calendar id is not a key and the site is useless without it, so it
 * keeps a default. Everything else defaults to empty and degrades.
 */
const DEFAULTS = {
  GOOGLE_CALENDAR_ID:
    "75726fed82aa92a27201386beda7b3a15f550a3a5691e5e6cfc51382f0f0b9cf@group.calendar.google.com",
  // Public, like the other analytics ids.
  META_PIXEL_ID: "2707924966392828",
};

/** What a missing value costs, so the build log says something useful. */
const COSTS = {
  GOOGLE_CALENDAR_API_KEY: "standard time slots instead of real openings",
  GOOGLE_PLACES_API_KEY: "no address autocomplete",
  STRIPE_PUBLISHABLE_KEY: "no card field at all",
  PAYPAL_CLIENT_ID: "no PayPal or Venmo",
  TURNSTILE_SITE_KEY: "no bot check",
  GA4_MEASUREMENT_ID: "no Google Analytics",
  CLARITY_PROJECT_ID: "no Clarity heatmaps or recordings",
  META_PIXEL_ID: "no Meta Pixel",
  GOOGLE_API_KEY: null, // legacy fallback, absence is normal
};

const template = fs.readFileSync(TEMPLATE, "utf8");

const found = [];
const missing = [];

const out = template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_m, name) => {
  // The Meta Pixel is for the live site only: a preview or local build would
  // count test visits and test bookings against the ads.
  const raw = name === "META_PIXEL_ID" && process.env.CONTEXT !== "production" ? "" : process.env[name] ?? DEFAULTS[name] ?? "";
  const value = String(raw).trim();

  if (value) found.push(name);
  else if (COSTS[name]) missing.push(name);

  // Into a single-quoted JS string. A stray quote or backslash in a pasted
  // key would otherwise break the file silently, and a newline would end the
  // statement somewhere unhelpful.
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/[\r\n]+/g, "");
});

if (/\{\{[A-Z0-9_]+\}\}/.test(out)) {
  throw new Error("render-config: a placeholder survived substitution");
}

// js/config.js is public, and netlify.toml tells the secret scanner to skip
// this variable (SECRETS_SCAN_OMIT_KEYS), so nothing else would stop a secret
// key pasted into the publishable slot from being served to every visitor
// (review, November 23, P10). The value itself is never printed.
{
  const pk = String(process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
  if (pk && !pk.startsWith("pk_")) {
    console.error(
      "render-config: STRIPE_PUBLISHABLE_KEY does not start with pk_" +
        (/^(sk|rk)_/.test(pk) ? " and looks like a SECRET key. Roll it in Stripe, then" : ".") +
        " Set it to the publishable key (pk_live_ or pk_test_) in Netlify.",
    );
    process.exit(1);
  }
}

// The A/B tests (config/experiments.json), checked here so a mistake fails the
// build. JSON is valid JavaScript, and the ids and version names are limited
// to letters, digits and dashes, so nothing in it can end the statement.
const testState = await abState();
const experiments = experimentsForPage(undefined, { state: testState, preview: process.env.CONTEXT === "deploy-preview" });
// And every page's test markup against the file.
checkExperimentPages(
  experiments,
  Object.fromEntries(
    fs.readdirSync(root).filter((f) => f.endsWith(".html")).map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]),
  ),
);

// The rush fee and discount code files are checked when the pricing code
// loads. esbuild bundles them without running anything, so load the server
// bundle here: a mistake in config/rush-fee.json or config/promo-codes.json
// stops the build instead of shipping a booking function that throws.
const { parseDetailers } = await import("../../netlify/functions/_pricing.mjs");

// DETAILERS (Netlify) is checked with the same parser the site and the
// functions use. A typo there used to drop a detailer, or their fee-free
// starts, with only a warning in a visitor's browser console (audit,
// November 12). Unset is fine: the owner alone, as before.
{
  const { problems } = parseDetailers(process.env.DETAILERS);
  if (problems.length) {
    console.error("render-config: DETAILERS has a problem, fix it in Netlify:\n  " + problems.join("\n  "));
    process.exit(1);
  }
}

// The master calendar (ALL_JOBS_CALENDAR_ID, docs/MASTER-CALENDAR-SETUP.md) is
// only ever written. As one of the calendars the site reads, every copy would
// block time a second time and the copier would mirror its own copies.
{
  const { masterClash } = await import("../../netlify/functions/_mastercal.mjs");
  if (masterClash()) {
    console.error("render-config: ALL_JOBS_CALENDAR_ID is also a calendar the site reads (GOOGLE_*_CALENDAR_ID, GOOGLE_BUSY_ONLY_CALENDAR_IDS or DETAILERS). Give 513 All Jobs its own calendar.");
    process.exit(1);
  }
}
const outWithTests = out + "\nwindow.AC_EXPERIMENTS = " + JSON.stringify(experiments) + ";\nwindow.AC_EXPERIMENTS_REV = " + Number(testState?.rev ?? 0) + ";\nwindow.AC_AB_LAST = " + JSON.stringify(abLast(testState)) + ";\n";

fs.writeFileSync(OUT, outWithTests);

const shape = (n) => {
  const v = String(process.env[n] ?? DEFAULTS[n] ?? "");
  return v.length > 14 ? `${v.slice(0, 10)}...` : v ? "set" : "";
};

console.log(
  `js/config.js: ${found.length} set${found.length ? " (" + found.map((n) => `${n} ${shape(n)}`).join(", ") + ")" : ""}`,
);
console.log(`  A/B tests: ${experiments.map((x) => `${x.id} ${x.status}`).join(", ") || "none"}`);
if (missing.length) {
  for (const n of missing) console.log(`  not set: ${n}, so ${COSTS[n]}`);
}
