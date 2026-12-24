/**
 * config/experiments.json, checked and reduced to what the browser needs.
 *
 * render-config.mjs writes the result into js/config.js as
 * window.AC_EXPERIMENTS, and js/analytics.js runs the split. Every test reaches
 * the page, so an "off" one can still show its control version (the first),
 * but names and notes stay here.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveTests } from "../../netlify/functions/_pricing.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function checkAuto(a, bad) {
  const whole = (k, lo, hi) => { if (!Number.isInteger(a[k]) || a[k] < lo || a[k] > hi) bad("auto", `${k} must be a whole number from ${lo} to ${hi}`); };
  if (typeof a.enabled !== "boolean") bad("auto", "enabled must be true or false");
  whole("minVisitors", 50, 100000);
  whole("minWeeks", 1, 26);
  whole("maxWeeks", a.minWeeks, 52);
  for (const k of ["sure", "lean"]) if (!(a[k] > 0.5 && a[k] < 1)) bad("auto", `${k} must be between 0.5 and 1, like 0.95`);
  if (a.lean > a.sure) bad("auto", "lean can't be more than sure");
}

/** Throws with a message naming the test and the field. */
export function checkExperiments(input) {
  const bad = (where, what) => {
    throw new Error(`config/experiments.json: ${where}: ${what}`);
  };
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("the file", "is not a JSON object");
  for (const k of Object.keys(input)) if (!["_read_me", "auto", "experiments"].includes(k)) bad("the file", `unknown key "${k}" (use auto, experiments)`);
  if (input.auto !== undefined) checkAuto(input.auto, bad);
  const list = input.experiments;
  if (!Array.isArray(list)) bad("experiments", "must be a list (it can be empty: [])");
  const known = ["id", "name", "status", "sources", "versions", "labels", "winner", "note"];
  const ids = new Set();
  return list.map((x, i) => {
    if (!x || typeof x !== "object" || Array.isArray(x)) bad(`test ${i + 1}`, "must be an object");
    const id = x.id;
    const where = typeof id === "string" ? id : `test ${i + 1}`;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,29}$/.test(id)) {
      bad(where, "id must be lower case letters, digits and dashes, at most 30");
    }
    if (ids.has(id)) bad(where, "this id is used twice");
    ids.add(id);
    for (const k of Object.keys(x)) if (!known.includes(k)) bad(where, `unknown field "${k}" (use ${known.join(", ")})`);
    if (!["off", "queued", "running", "ended"].includes(x.status)) bad(where, 'status must be "off", "queued", "running" or "ended"');
    if (x.status === "queued" && !input.auto) bad(where, "a queued test needs the auto rules at the top of the file");
    const v = x.versions;
    if (!v || typeof v !== "object" || Array.isArray(v)) bad(where, 'versions must look like {"a": 50, "b": 50}');
    const versions = Object.entries(v);
    if (versions.length < 2) bad(where, "needs at least two versions");
    for (const [name, share] of versions) {
      if (!/^[a-z0-9][a-z0-9-]{0,19}$/.test(name)) bad(where, `version "${name}": lower case letters, digits and dashes, at most 20`);
      // data-exp-words names the test, so a version called "words" would read the test id as its HTML.
      if (name === "words") bad(where, 'a version can\'t be called "words"');
      if (!Number.isInteger(share) || share < 1) bad(where, `version "${name}": its share must be a whole number, 1 or more`);
    }
    for (const [name, label] of Object.entries(x.labels ?? {})) {
      if (!(name in v) || typeof label !== "string" || !label.trim()) bad(where, `labels: "${name}" must be one of its versions, with words`);
    }
    if (x.sources !== undefined) {
      if (!Array.isArray(x.sources) || !x.sources.length || x.sources.some((s) => typeof s !== "string" || !s.trim())) {
        bad(where, 'sources must be a list like ["golf"]');
      }
    }
    if (x.status === "ended" && !(x.winner in v)) bad(where, "an ended test needs a winner that is one of its versions");
    if (x.winner !== undefined && !(x.winner in v)) bad(where, `winner "${x.winner}" is not one of its versions`);
    return {
      id,
      status: x.status,
      versions,
      ...(x.sources ? { sources: x.sources.map((s) => s.trim().toLowerCase()) } : {}),
      ...(x.status === "ended" ? { winner: x.winner } : {}),
    };
  });
}

/** What the page gets: every test, without names or notes. */
export function experimentsForPage(file = path.join(root, "config/experiments.json"), { state = null, preview = false } = {}) {
  const list = checkExperiments(JSON.parse(fs.readFileSync(file, "utf8")));
  return resolveTests(list, state, preview);
}

/**
 * Where the self-running tests are, from the live site (netlify/functions/ab.mjs).
 * Only the live build asks. If that doesn't answer, the live site's own config.js
 * says what it shows now (AC_AB_LAST), so one bad minute can't undo past winners.
 * Neither: queued tests show their first version until the nightly check rebuilds.
 */
export function abLast(state) {
  const done = Object.entries(state?.done ?? {}).map(([id, d]) => `${id}:${d.winner}`).join(",");
  return `${state?.rev ?? 0}|${state?.current && !state.paused ? state.current.id : ""}|${done}`;
}
export function readAbLast(js) {
  const m = /AC_AB_LAST\s*=\s*["'`](\d+)\|([a-z0-9-]*)\|([a-z0-9:,-]*)["'`]/.exec(js || "");
  if (!m) return null;
  const done = Object.fromEntries(m[3].split(",").filter(Boolean).map((x) => x.split(":")).map(([id, winner]) => [id, { winner }]));
  return { rev: Number(m[1]), current: m[2] ? { id: m[2] } : null, paused: false, done };
}
export async function abState(env = process.env) {
  if (env.CONTEXT !== "production" || !env.URL) return null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${env.URL}/api/ab`, { signal: AbortSignal.timeout(8000) });
      if (r.status === 404) return null; // the first build with this feature
      if (r.ok) return await r.json();
    } catch { /* try again */ }
  }
  const last = await fetch(`${env.URL}/js/config.js?last=${Date.now()}`, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.text() : ""), () => "");
  const shown = readAbLast(last);
  if (shown) return shown;
  console.warn("  A/B tests: the site didn't say which test is on. Queued tests wait for tonight's check.");
  return null;
}

/**
 * Every page that shows a test has to match the file (validation, November 16):
 * a version added in config without its words on the page would be recorded
 * under its own name while its visitors saw the control, and nothing would say so.
 *   data-exp="test:version"   the test and the version exist;
 *   data-exp-words="test"     the test exists, and every version but the control
 *                             (whose words are the element's own) has a
 *                             data-exp-<version> attribute, and no other.
 * pages: { "index.html": "<html>..." }. Throws naming the page and the test.
 */
export function checkExperimentPages(tests, pages) {
  const byId = new Map(tests.map((t) => [t.id, t]));
  const bad = (file, what) => {
    throw new Error(`${file}: ${what} (config/experiments.json, docs/AB-TESTING.md)`);
  };
  for (const [file, html] of Object.entries(pages)) {
    for (const m of html.matchAll(/<[a-zA-Z][^>]*\bdata-exp="([^"]*)"[^>]*>/g)) {
      const [id, v] = m[1].split(":");
      const t = byId.get(id);
      if (!t) bad(file, `data-exp="${m[1]}" names no test`);
      if (!t.versions.some(([name]) => name === v)) bad(file, `data-exp="${m[1]}": "${v}" is not a version of ${id}`);
      const shown = /\bclass="[^"]*\bexp-on\b/.test(m[0]), first = t.versions[0][0] === v;
      if (shown !== first) bad(file, `data-exp="${m[1]}": ${first ? 'the first version needs class="exp-on"' : "only the first version has the class exp-on"}`);
    }
    for (const m of html.matchAll(/<[a-zA-Z][^>]*\bdata-exp-words="([^"]*)"[^>]*>/g)) {
      const id = m[1];
      const t = byId.get(id);
      if (!t) bad(file, `data-exp-words="${id}" names no test`);
      const has = new Set([...m[0].matchAll(/\bdata-exp-([a-z0-9-]+)=/g)].map((a) => a[1]).filter((a) => a !== "words"));
      const need = t.versions.slice(1).map(([name]) => name);
      for (const v of need) if (!has.has(v)) bad(file, `${id}: no data-exp-${v} words for version "${v}"`);
      for (const v of has) if (!need.includes(v)) bad(file, `${id}: data-exp-${v} is not a version other than the control`);
    }
  }
}
