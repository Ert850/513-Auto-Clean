/**
 * Writes js/guides.js from config/detailer-guides.json (guides.mjs), or stops
 * the build and says what's wrong. After build:server, for the catalog; before
 * build:stamp, for the file's version.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appGuides, loadGuides, problems } from "./guides.mjs";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../js/guides.js");
const d = loadGuides(), bad = problems(d);
if (bad.length) {
  console.error(`config/detailer-guides.json has ${bad.length} problem${bad.length === 1 ? "" : "s"}:\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
fs.writeFileSync(out, `/* Generated from config/detailer-guides.json by web/scripts/render-guides.mjs. Edit that, never this. */\nwindow.TeamGuides = ${JSON.stringify(appGuides(d))};\n`);
const old = d.guides.filter((g) => Date.now() - Date.parse(g.checked) > 180 * 86400000).map((g) => g.title);
console.log(`guides: ${d.guides.length} written to js/guides.js${old.length ? `. Not checked in 6 months: ${old.join(", ")}` : ""}`);
