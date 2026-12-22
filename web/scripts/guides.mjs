/**
 * The team app's how-to guides (docs/DETAILER-GUIDES.md): reads
 * config/detailer-guides.json, checks it, and turns it into what the app
 * loads (js/guides.js). render-guides.mjs writes the file; the build stops on
 * anything problems() finds.
 *
 * Two rules matter most. The repo and that file are public, so nothing private
 * gets through. And a step about a product, a time or a machine has to say
 * which of the owner's notes or which maker's page it came from: "plain"
 * (everyday good practice) isn't enough.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADDONS, SEED_CATALOG, unavailableReason } from "../../netlify/functions/_pricing.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const loadGuides = () => JSON.parse(fs.readFileSync(path.join(root, "config/detailer-guides.json"), "utf8"));

export const KINDS = ["owner", "app", "catalog", "policy", "maker", "official", "plain", "gap"];
export const ICONS = ["ok", "person", "warn", "camera", "star", "cash", "out", "cloud", "note", "book", "today", "road", "text", "add", "x", "days", "week"];
const ACTS = { report: ["damage", "injury", "time", "other"] };
const MAX = 260;

/** What must never be in a public file, with the words the build says. */
const PRIVATE = [
  [/\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b|\b\d{10}\b/, "a phone number"],
  [/[\w.+-]+@[\w-]+\.\w+/, "an email address"],
  [/\b\d{1,5}\s+(?:[NSEW]\.?\s+)?[A-Z][a-z]+(?:\s[A-Z][a-z]+)*\s(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Blvd|Way|Pl|Pike)\b/, "a street address"],
  [/\b4[015]\d{3}(?:-\d{4})?\b/, "a ZIP code"],
  [/\$\s?\d|\b\d+\s?dollars\b/i, "an amount of money (prices live in the catalog)"],
  [/\b(?:hourly|per hour|an hour pay|wage|payroll|salary|commission)\b/i, "something about pay"],
  [/\b(?:gate|door|garage|access|lock ?box|alarm)\s+code\s+(?:is\s+)?[#\d]/i, "an access code"],
  [/drive\.google|docs\.google|onedrive|sharepoint|1drv\.ms|calendar\.google\.com/i, "a private link"],
  [/\b(?:Elijah|Kris|Emmett|Corbin|Patrick)\b/, "a person's name (say \"the owner\")"],
  [/@[A-Za-z]\w+/, "a payment name"],
];
const STYLE = [[/\u2014|\u2013/, "a long dash"], [/\b100%/, "\"100%\""], [/\blicensed\b/i, "\"licensed\""]];
/** Products, machines, mixing, waiting times and temperatures: only from the owner, the maker, the catalog or a written rule. */
const RISKY = /\b(?:dwell|dilut\w*|mix(?:ed|ing)?|APC|degreaser|shampoo|ozone|distilled|steam(?:er|ing)?|iron remover|clay|acid|enzyme|bleach|cleaner|chemicals?|sealant|coating|airbag|label|\d+ ?(?:seconds?|minutes?|hours?))\b|°/i;

const bold = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const html = (s) => bold(esc(s));
const stepId = (text) => crypto.createHash("sha1").update(text).digest("hex").slice(0, 7);
const sectionsOf = (d, g) => g.sections.map((s) => (s.part ? d.parts?.[s.part] : s));
const bookable = () => ADDONS.filter((a) => !unavailableReason(a));
const sellable = () => SEED_CATALOG.packages.filter((p) => !p.comingSoon);
const gallery = () => { const g = JSON.parse(fs.readFileSync(path.join(root, "data/gallery.json"), "utf8")); return Array.isArray(g) ? g : g.pairs; };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

/** Everything wrong with the file, in plain words. Empty means it can be built. */
export function problems(d, { now = today() } = {}) {
  const bad = [];
  const say = (where, what) => bad.push(`${where}: ${what}`);
  const words = (where, text, max = MAX) => {
    if (typeof text !== "string" || !text.trim()) return say(where, "has no words");
    if (text.length > max) say(where, `is ${text.length} characters, over ${max}`);
    for (const [re, name] of PRIVATE) if (re.test(text)) say(where, `has ${name}: "${text.slice(0, 60)}"`);
    for (const [re, name] of STYLE) if (re.test(text)) say(where, `has ${name}: "${text.slice(0, 60)}"`);
    if ((text.match(/\*\*/g) || []).length % 2) say(where, "has an unfinished **bold**");
    if (/<|https?:/.test(text)) say(where, "has HTML or a link in its words");
  };
  const src = d.sources || {};
  for (const [k, s] of Object.entries(src)) {
    if (!KINDS.includes(s.kind)) say(`source ${k}`, `kind "${s.kind}" isn't one of ${KINDS.join(", ")}`);
    if (!s.what) say(`source ${k}`, "doesn't say what it is");
    if (["maker", "official"].includes(s.kind) && !/^https:\/\/\S+$/.test(s.url || "")) say(`source ${k}`, "is a public page with no https link");
    for (const [re, name] of PRIVATE.filter(([, n]) => !/link|name/.test(n))) if (re.test(s.what || "")) say(`source ${k}`, `has ${name}`);
  }
  const groups = new Set((d.groups || []).map((g) => g.id));
  const ids = new Set();
  const pairs = gallery();
  const step = (where, s) => {
    words(where, s.text);
    const from = src[s.src];
    if (!from) { say(where, s.src ? `source "${s.src}" isn't listed` : "has no source"); return; }
    if (from.kind === "plain" && RISKY.test(s.text)) say(where, `is about a product, a machine or a time (${s.text.match(RISKY)[0]}) and needs the owner's or the maker's source, not "${s.src}"`);
    if (Boolean(s.gap) !== (from.kind === "gap")) say(where, "a step with a gap needs the \"gap\" source, and only that");
    if (s.link && !["maker", "official"].includes(from.kind)) say(where, "links to a source that isn't a public page");
    if (s.act && !(ACTS[s.act[0]]?.includes(s.act[1]) && s.act[2])) say(where, `button ${JSON.stringify(s.act)} isn't one the app has`);
    if (s.photo) {
      if (!/^guide-[a-z0-9-]+\.webp$/.test(s.photo.file || "") || !fs.existsSync(path.join(root, "images", s.photo.file))) say(where, `photo "${s.photo.file}" isn't images/guide-<name>.webp`);
      words(`${where} photo`, s.photo.alt);
    }
    if (s.video) {
      if (!/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]+$/.test(s.video.url || "")) say(where, "video isn't a YouTube link");
      words(`${where} video`, s.video.title);
    }
  };
  const section = (where, s) => {
    words(`${where} title`, s.title, 60);
    if (!s.steps?.length) return say(where, "has no steps");
    s.steps.forEach((x, i) => step(`${where} "${s.title}" step ${i + 1}`, x));
    if (s.pair && !pairs.some((p) => p.slug === s.pair && p.reviewed !== false)) say(where, `photo pair "${s.pair}" isn't an approved one in data/gallery.json`);
  };
  const used = new Set();
  for (const [k, p] of Object.entries(d.parts || {})) section(`part ${k}`, p);
  for (const g of d.guides || []) {
    const at = `guide ${g.id}`;
    if (!/^[a-z][a-z0-9-]+$/.test(g.id || "")) say(at, "id has to be lowercase words with dashes");
    if (ids.has(g.id)) say(at, "is there twice");
    ids.add(g.id);
    if (!groups.has(g.group)) say(at, `group "${g.group}" isn't listed`);
    if (!ICONS.includes(g.icon)) say(at, `icon "${g.icon}" isn't one the app has`);
    if (g.who && g.who !== "owner") say(at, "who can only be \"owner\"");
    if ((g.group === "owner") !== (g.who === "owner")) say(at, "owner guides go in the owner group, and only they do");
    if (g.keeps && g.keeps !== "always") say(at, "keeps can only be \"always\"");
    if (g.phase && !["before", "after"].includes(g.phase)) say(at, "phase is \"before\" or \"after\"");
    words(`${at} title`, g.title, 44); words(`${at} summary`, g.summary, 110);
    if (!/^\d{4}-\d\d-\d\d$/.test(g.checked || "") || Number.isNaN(Date.parse(g.checked)) || g.checked > now) say(at, `"last checked" date "${g.checked}" isn't a real day up to today`);
    if (g.pair && !pairs.some((p) => p.slug === g.pair && p.reviewed !== false)) say(at, `photo pair "${g.pair}" isn't an approved one in data/gallery.json`);
    if (!g.sections?.length) { say(at, "has no sections"); continue; }
    g.sections.forEach((s) => { if (!s.part) section(at, s); else if (!d.parts?.[s.part]) say(at, `part "${s.part}" doesn't exist`); else used.add(s.part); });
    const steps = sectionsOf(d, g).filter(Boolean).flatMap((s) => s.steps || []);
    const seen = new Set();
    for (const s of steps) { if (seen.has(s.text)) say(at, `says "${s.text.slice(0, 50)}" twice`); seen.add(s.text); }
    // Every part of a package is in its guide, so a change to the catalog shows up here.
    const covers = new Set(steps.flatMap((s) => s.covers || []));
    for (const c of covers) if (!SEED_CATALOG.components[c]) say(at, `covers "${c}", which isn't in the catalog`);
    for (const id of g.for?.packages || []) {
      const p = SEED_CATALOG.packages.find((x) => x.id === id);
      if (!p) { say(at, `package "${id}" isn't in the catalog`); continue; }
      for (const c of p.componentIds) if (!covers.has(c)) say(at, `doesn't cover "${SEED_CATALOG.components[c]?.name || c}", which is part of ${p.name}`);
    }
    for (const id of g.for?.addons || []) if (!ADDONS.some((a) => a.id === id)) say(at, `extra "${id}" isn't in the catalog`);
  }
  for (const k of Object.keys(d.parts || {})) if (!used.has(k)) say(`part ${k}`, "isn't used by any guide");
  for (const g of d.guides || []) for (const s of g.see || []) if (!ids.has(s)) say(`guide ${g.id}`, `points to "${s}", which doesn't exist`);
  const does = (kind) => new Set((d.guides || []).flatMap((g) => g.for?.[kind] || []));
  for (const p of sellable()) if (!does("packages").has(p.id)) say("guides", `${p.name} can be booked but has no guide`);
  for (const a of bookable()) {
    if (!does("addons").has(a.id)) say("guides", `${a.name} can be booked but has no guide`);
    const w = d.jobWords?.[a.id];
    if (!w?.length) say("jobWords", `${a.name} has no words to find it by on a job`);
    else if (!w.some((x) => a.name.toLowerCase().includes(x))) say("jobWords", `none of ${a.name}'s words are in its own name, so its guide would never show on a job`);
  }
  return bad;
}

/** What the app gets: words ready to show, no sources, no film list. */
export function appGuides(d) {
  const guides = d.guides.map((g) => {
    const ps = (g.for?.packages || []).map((id) => SEED_CATALOG.packages.find((p) => p.id === id)), p = ps[0];
    const o = { id: g.id, group: g.group, title: esc(g.title), icon: g.icon, sum: html(g.summary), checked: g.checked };
    for (const k of ["who", "keeps", "phase", "see", "pair"]) if (g[k]) o[k] = g[k];
    if (g.checklist) o.list = 1;
    if (p) { o.has = p.componentIds.map((c) => esc(SEED_CATALOG.components[c].name)); o.not = (p.notIncluded || []).map(esc); }
    o.parts = sectionsOf(d, g).map((s) => ({
      t: esc(s.title), ...(s.pair ? { pair: s.pair } : {}),
      s: s.steps.map((x) => {
        const y = { i: stepId(x.text), x: html(x.text) };
        if (x.warn) y.w = 1;
        if (x.gap) y.q = 1;
        if (x.note) y.n = 1;
        if (x.act) y.do = x.act;
        if (x.photo) y.pic = [x.photo.file, esc(x.photo.alt)];
        if (x.video) y.vid = [x.video.url, esc(x.video.title)];
        if (x.link) y.url = [d.sources[x.src].url, d.sources[x.src].kind === "maker" ? "From the maker" : "Where this is from"];
        return y;
      }),
    }));
    return o;
  });
  const by = (kind) => Object.fromEntries(d.guides.flatMap((g) => (g.for?.[kind] || []).map((id) => [id, g.id])));
  const packs = by("packages"), adds = by("addons");
  return {
    groups: d.groups.map((g) => [g.id, esc(g.name)]), guides,
    // How a job's own lines find their guides: a package by its whole name, an extra by its words.
    packs: Object.fromEntries(SEED_CATALOG.packages.filter((p) => packs[p.id]).map((p) => [p.name.toLowerCase(), packs[p.id]])),
    adds: Object.entries(d.jobWords).filter(([id]) => adds[id]).flatMap(([id, ws]) => ws.map((w) => [w, adds[id]])),
  };
}

/** The pictures guides still need, for whoever films next. */
export const filmList = (d) => [...new Set([...Object.values(d.parts), ...d.guides.flatMap((g) => g.sections.filter((s) => !s.part))].flatMap((s) => s.steps.map((x) => x.shot).filter(Boolean)))];
