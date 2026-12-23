/**
 * "What does yours look like?" and the wall of before and afters on a service
 * page (Elijah, December 22: let people tap the mess that looks like theirs and
 * see one like it once it's done; show many more of the interiors we've done).
 *
 * Photos: data/work.json, two files per side in images/
 * (work-NN-before-420.webp and -900.webp, 3:4). A pair is left out until the
 * owner has seen it ("reviewed": true); preview builds show it.
 * Which looks a page offers: "looks" in config/services/<page>.json.
 * js/work.js runs the taps, the filter and the big view. With no approved
 * photos both sections are left out.
 */
import fs from "node:fs";
import path from "node:path";
import { root } from "./locations.mjs";
import { stainType } from "../../netlify/functions/_pricing.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FIRST = 12;

export function workPairs(preview) {
  const f = path.join(root, "data/work.json");
  const data = JSON.parse(fs.readFileSync(f, "utf8"));
  const seen = new Set();
  for (const p of data.pairs) {
    if (!/^\d{2,3}$/.test(p.id) || seen.has(p.id)) throw new Error(`data/work.json: "${p.id}" is not a new two or three digit id`);
    seen.add(p.id);
    if (!data.groups[p.group]) throw new Error(`data/work.json: ${p.id}: no group "${p.group}"`);
    if (!p.alt) throw new Error(`data/work.json: ${p.id}: alt is missing`);
    for (const side of ["before", "after"]) for (const w of [420, 900]) {
      if (!fs.existsSync(path.join(root, `images/work-${p.id}-${side}-${w}.webp`))) throw new Error(`data/work.json: images/work-${p.id}-${side}-${w}.webp is missing`);
    }
  }
  return { groups: data.groups, pairs: data.pairs.filter((p) => p.reviewed === true || preview) };
}

const pic = (p, side, big) => `<img src="images/work-${p.id}-${side}-${big ? 900 : 420}.webp" alt="${side === "before" ? "Before" : "After"}: ${esc(p.alt)}" width="${p.wide ? (big ? 1200 : 560) : big ? 900 : 420}" height="${p.wide ? (big ? 900 : 420) : big ? 1200 : 560}" loading="lazy" decoding="async" />`;

export function workLooks(page, ctaAttrs, preview) {
  const { pairs } = workPairs(preview);
  const looks = (page.looks ?? []).map((l) => {
    for (const k of ["pair", "label", "text"]) if (!l[k]) throw new Error(`${page.file}: looks: ${k} is missing`);
    // "stain": Book Now under this one books that kind of stain (config/stain-visit.json types).
    const kind = l.stain === undefined ? null : stainType(l.stain);
    if (l.stain !== undefined && !kind) throw new Error(`${page.file}: looks: no stain type "${l.stain}"`);
    return { ...l, kind, p: pairs.find((x) => x.id === l.pair) };
  }).filter((l) => l.p);
  if (looks.length < 2) return "";
  return `
<section class="wk-look" aria-labelledby="wkLookH">
  <div class="wrap">
    <h2 id="wkLookH">${esc(page.looksH2 ?? "What does yours look like?")}</h2>
    <p class="wk-sub">${esc(page.looksSub ?? "Tap the closest one to see a car like it once we were done.")}</p>
    <div class="wk-tiles wk-n${looks.length}" role="tablist" aria-label="Pick the closest one">
${looks.map((l, i) => `      <button type="button" role="tab" class="wk-tile" id="wkT${i}" aria-controls="wkP${i}" aria-selected="${i === 0}"${i ? ' tabindex="-1"' : ""}><img src="images/work-${l.p.id}-before-420.webp" alt="" width="420" height="560" loading="lazy" decoding="async" /><span>${esc(l.label)}</span></button>`).join("\n")}
    </div>
${looks.map((l, i) => `    <div class="wk-panel${l.p.wide ? " wk-wide" : ""}" id="wkP${i}" role="tabpanel" aria-labelledby="wkT${i}"${i ? " hidden" : ""}>
      <div class="wk-pair"><figure>${pic(l.p, "before", true)}<figcaption>Before</figcaption></figure><figure>${pic(l.p, "after", true)}<figcaption>After</figcaption></figure></div>
      <div class="wk-say"><h3>${esc(l.label)}</h3><p>${esc(l.text)}</p>${l.note ? `<p class="wk-note">* ${esc(l.note)}</p>` : ""}${l.kind?.flatDollars ? `<p class="wk-flat">$${l.kind.flatDollars} flat</p>` : ""}<a class="btn btn-primary" href="book.html"${l.kind ? ` data-book-addon="stain" data-book-stain="${l.kind.id}"` : ctaAttrs}>Book Now</a><a class="wk-call" href="tel:+15132792915">Or call (513) 279-2915</a></div>
    </div>`).join("\n")}
  </div>
</section>
`;
}

export function workWall(page, preview) {
  if (!page.wall) return "";
  const { groups, pairs: shown } = workPairs(preview);
  const all = shown.filter((p) => !p.wide && !p.stainsOnly);
  const pairs = page.wall.groups ? all.filter((p) => page.wall.groups.includes(p.group) || page.wall.also?.includes(p.id)) : all;
  if (pairs.length < 6) return "";
  const used = Object.keys(groups).filter((g) => pairs.some((p) => p.group === g));
  const chips = used.length > 1 ? `
    <div class="wk-chips" role="group" aria-label="Show"><button type="button" aria-pressed="true" data-wk="">All</button>${used.map((g) => `<button type="button" aria-pressed="false" data-wk="${g}">${esc(groups[g])}</button>`).join("")}</div>` : "";
  return `
<section class="wk-wall" id="work" aria-labelledby="wkWallH">
  <div class="wrap">
    <h2 id="wkWallH">${esc(page.wall.h2.replace("{count}", pairs.length))}</h2>
    <p class="wk-sub">Before on the left, after on the right. Tap one to see it bigger.</p>${chips}
    <div class="wk-grid" data-first="${FIRST}">
${pairs.map((p, i) => `      <button type="button" class="wk-card" data-g="${p.group}" data-id="${p.id}"${i >= FIRST ? " hidden" : ""} aria-label="See it bigger: ${esc(p.alt)}">${pic(p, "before")}${pic(p, "after")}</button>`).join("\n")}
    </div>
    <button type="button" class="btn btn-ghost wk-more"${pairs.length > FIRST ? "" : " hidden"}>Show more</button>
  </div>
  <dialog class="wk-big" aria-label="Before and after"><button type="button" class="wk-x" aria-label="Close">&times;</button><div class="wk-pair"><figure><img alt="" width="900" height="1200" /><figcaption>Before</figcaption></figure><figure><img alt="" width="900" height="1200" /><figcaption>After</figcaption></figure></div><div class="wk-nav"><button type="button" class="wk-prev">&larr; Back</button><button type="button" class="wk-next">Next &rarr;</button></div></dialog>
</section>
<!-- The big view's photos, so the build ships them: ${pairs.map((p) => `images/work-${p.id}-before-900.webp images/work-${p.id}-after-900.webp`).join(" ")} -->
`;
}
