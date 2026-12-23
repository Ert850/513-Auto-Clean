/**
 * "What's in each package": the packages across the top, every part of the
 * work down the side, a check or an X for each (Elijah, December 22). Only the
 * sides being offered are shown. Prices, times and parts come from the catalog.
 */
import { SEED_CATALOG, componentsOf } from "../../netlify/functions/_pricing.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (c) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const hrs = (m) => { const h = Math.round(m / 30) / 2; return `${h} hr${h === 1 ? "" : "s"}`; };

// The bigger package does the same job more thoroughly under another name.
const COVERED_BY = {
  "int-blowout": ["int-vac-deep"], "int-mats-clean": ["int-mats-dress"],
  "int-surfaces": ["int-vac-deep"], "int-grime": ["int-vac-deep"],
  "ext-rinse-hubcaps": ["ext-wheels"], "ext-handwash-gentle": ["ext-handwash"], "ext-towel-dry": ["ext-blow-towel"],
};
// Said once: a second row that means the same thing only makes the list longer.
const SAME = ["int-vac-deep"];
const WORDS = {
  "int-blowout": "Blowout and vacuum: seats, carpet, trunk", "int-surfaces": "Surfaces wiped down", "int-grime": "Visible grime taken off",
  "int-mats-clean": "Mats cleaned", "int-engrained": "Ground-in dirt worked out of the carpet", "int-shampoo": "Seats and carpet scrubbed",
  "int-minor-stains": "Minor stains treated", "int-mats-dress": "Mats washed and dressed", "int-leather": "Leather conditioned",
  "int-glass": "Inside glass cleaned", "int-jams": "Door jambs cleaned", "int-console": "Glove box and center console cleaned", "int-crevice": "Every crevice brushed out",
  "int-steam-full": "Whole cabin steam cleaned", "int-light-extract": "Light stain extraction",
};

export function compareRows(packages) {
  const parts = packages.map((p) => componentsOf(p, SEED_CATALOG));
  const seen = new Map();
  for (const list of parts) for (const c of list) if (!SAME.includes(c.id)) seen.set(c.id, WORDS[c.id] ?? c.name);
  return [...seen].map(([id, name]) => {
    const ids = [id, ...(COVERED_BY[id] ?? [])];
    return { id, name, on: parts.map((list) => list.some((c) => ids.includes(c.id))) };
  });
}

const YES = '<svg class="cmp-y" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19.5 7"/></svg><span class="cmp-sr">Included</span>';
const NO = '<svg class="cmp-n" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg><span class="cmp-sr">Not included</span>';

export function compareTable(packages, { level = 3, name = "" } = {}) {
  const list = packages.filter((p) => !p.requiresPriorDetail && !p.comingSoon);
  if (list.length < 2) return "";
  const heads = list.map((p) => `<th scope="col"${p.featured ? ' class="cmp-top"' : ""}><span>${esc(p.name)}</span><b>${money(p.priceCents)}</b><i>${hrs(p.durationMin)}</i></th>`).join("");
  const rows = compareRows(list).map((r) => `          <tr><th scope="row">${esc(r.name)}</th>${r.on.map((y) => `<td>${y ? YES : NO}</td>`).join("")}</tr>`).join("\n");
  const books = list.map((p) => `<td><a class="btn ${p.featured ? "btn-primary" : "btn-ghost"}" href="book.html" data-book-package="${esc(p.id)}" aria-label="Book ${esc(p.name)}">Book Now</a></td>`).join("");
  return `
    <div class="cmp reveal">
      <h${level} class="cmp-h">${esc(name || "What's in each package")}</h${level}>
      <table class="cmp-t">
        <thead><tr><td></td>${heads}</tr></thead>
        <tbody>
${rows}
        </tbody>
        <tfoot><tr><td></td>${books}</tr></tfoot>
      </table>
      <p class="cmp-note">Starting prices, for a small car.</p>
    </div>`;
}
