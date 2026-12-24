/**
 * A made-up year for the owner's Books: an accounting sheet, and jobs already
 * paid in the app. Every name and number here is invented, and comes out the
 * same each time.
 */
import crypto from "node:crypto";
import { COLS } from "../../netlify/functions/_books.mjs";

const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
/** Made when the demo starts, good for nothing else. */
export const booksEnv = { BOOKS_SHEET_ID: "demo-sheet-demo-sheet-demo", BOOKS_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "books@demo.example", private_key: privateKey }), GOOGLE_MAPS_SERVER_KEY: "demo", SHOP_ORIGIN_ADDRESS: "1 Shop Example Way, Cincinnati, OH 45202" };

const HEAD = { business: "Category", type: "Type", day: "Date", cost: "Cost", why: "Purpose", price: "Job Cost", miles: "Distance", tip: "Tip", tax: "Sales Tax", who: "Who", taxed: "Sales Tax Collected?", cat: "Type of Expense", received: "Math Check", discount: "Discount calc", tipTeam: "Employee non-cash tip", tipCash: "Employee cash tip", tipOwner: "Owner tip", comp: "Card fee comp", fee: "Card fee" };
const usDay = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}/${d.slice(0, 4)}`;

/** From January 1 to two weeks ago. In the first months of a year it has the year before too. */
export function demoSheet(today) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, some = (a, b) => a + rnd() * (b - a);
  const y = Number(today.slice(0, 4)), end = new Date(Date.parse(`${today}T12:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10), rows = [HEAD];
  const add = (day, type, o) => { if (day <= end) rows.push({ business: "513 Auto Clean", type, day: usDay(day), ...o }); };
  const cost = (day, dollars, cat, why = "Supplies") => add(day, "Expense", { cost: Math.round(dollars * 100) / 100, cat, why });
  for (let year = Number(today.slice(5, 7)) < 4 ? y - 1 : y; year <= y; year++) {
    cost(`${year}-01-03`, 1240, "Depreciation/Amortization/Equipment", "Extractor"); cost(`${year}-01-03`, 415.5, "COGS");
    for (let m = 1; m <= 12; m++) {
      const d = (n) => `${year}-${String(m).padStart(2, "0")}-${String(Math.min(28, Math.max(1, Math.round(n)))).padStart(2, "0")}`, busy = [3, 4, 6, 9, 11, 12, 11, 9, 8, 9, 7, 8][m - 1];
      for (let i = 0; i < busy; i++) {
        const price = Math.round(some(14, 34)) * 10 - 1, tip = rnd() < .4 ? Math.round(some(2, 9)) * 5 : 0, tax = Math.round(price * 7) / 100, helper = m > 5 && rnd() < .3, fee = rnd() < .5 ? Math.round(price * 2.9 + 30) / 100 : 0, day = d(1 + (i * 27) / busy);
        add(day, "Income", { price, tip, tax, who: helper ? "Employee" : "Owner", taxed: "Yes", received: Math.round((price + tip + tax) * 100) / 100, tipTeam: helper ? tip : 0, tipCash: 0, tipOwner: helper ? 0 : tip, fee, comp: 0, discount: 0 });
        add(day, "Mileage", { miles: Math.round(some(8, 34)), who: "Owner" });
      }
      cost(d(4), some(45, 190), "COGS"); cost(d(17), some(25, 90), "COGS"); cost(d(8), some(30, 260), "Marketing/Advertising", "Ads"); cost(d(12), 48, "General/Administrative", "Software");
      if (m > 5) cost(d(26), some(240, 620), "Payroll/Benefits", "Payroll");
      if (m === 8) cost(d(14), 1890, "Depreciation/Amortization/Equipment", "Steam machine");
      if (m === 5 || m === 10) cost(d(20), some(60, 210), "Repairs/Maintenance", "Van");
    }
  }
  // Rows that need a look: two alike, one with no kind, one that doesn't add up, one half filled in.
  const near = (n) => new Date(Date.parse(`${end}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  cost(near(9), 36.4, "COGS"); cost(near(9), 36.4, "COGS"); cost(near(6), 82.15, "");
  add(near(5), "Income", { price: 229, tip: 20, tax: 16.03, who: "Owner", taxed: "Yes", received: 245.03, tipOwner: 20 });
  add(near(4), "Expense", { cost: "ask", cat: "COGS" });
  return rows;
}
/** What Google answers when it's asked for some columns. */
export const sheetColumns = (u, today) => ({ valueRanges: u.searchParams.getAll("ranges").map((r) => { const k = Object.keys(COLS).find((x) => r.endsWith(`!${COLS[x][0]}:${COLS[x][0]}`)); return { values: [demoSheet(today).map((row) => row[k] ?? "")] }; }) });

/** The last two weeks, in the app: [days ago, hour, whose calendar, name, address, work, price, how they paid, tip, card fee in cents]. The last one hasn't been marked as paid. */
export const PAST = [
  [12, 10, "owner", "Avery Notreal", "21 Pretend Pl, Cincinnati, OH 45208", "Full Detail", "289", "venmo", 40, 0],
  [10, 9, "Alex", "Blake Mockson", "8 Example Row, Cincinnati, OH 45230", "Full Interior", "219", "card", 25, 795],
  [8, 13, "owner", "Devon Fakely", "64 Nowhere Ln, Cincinnati, OH 45243", "Full Interior + Steam", "265", "cash", 0, 0],
  [6, 10, "Jordan", "Emery Sampleton", "15 Dummy Dr, Cincinnati, OH 45206", "Interior Refresh", "149", "card", 15, 552],
  [4, 9, "owner", "Finley Placeholder", "3 Trial Ct, Cincinnati, OH 45202", "Full Detail", "299", "zelle", 30, 0],
  [4, 14, "owner", "Gray Testcase", "90 Specimen St, Cincinnati, OH 45211", "Full Interior", "209", "card", 0, 685],
  [2, 11, "owner", "Hollis Madeup", "12 Fable Way, Cincinnati, OH 45208", "Full Interior", "235", "", 0, 0],
];
