/** Writes the ad offer pages (lp-*.html) from config/ad-offers.json. See offers.mjs. */
import fs from "node:fs";
import path from "node:path";
import { OFFERS } from "../../netlify/functions/_pricing.mjs";
import { root } from "./chrome.mjs";
import { CHOICES_PAGE, choicesHtml, offerHtml } from "./offers.mjs";

for (const o of OFFERS) fs.writeFileSync(path.join(root, `${o.page}.html`), offerHtml(o));
fs.writeFileSync(path.join(root, CHOICES_PAGE), choicesHtml());
console.log(`offers: ${OFFERS.length} pages, ${OFFERS.filter((o) => o.active).length} switched on`);
