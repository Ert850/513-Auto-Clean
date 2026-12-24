/**
 * The team app on this computer, with made-up people, jobs and payments:
 *
 *   node tools/crew-demo/server.mjs        then open http://localhost:4513
 *
 * It runs the real functions (admin.mjs, crew.mjs, books.mjs) against stand-ins for
 * Google Calendar, Stripe, Resend, GoHighLevel and storage. Nothing leaves
 * the computer and nothing is kept after it stops. The address shown for each
 * person signs you in as them. Pick "Customer pays on their phone", then open
 * /customer in another tab: that's the customer's phone, with a pretend Stripe
 * and PayPal (stripe.mjs, paypal.mjs). The owner's lock wants a code: /codes shows
 * the authenticator's and the last text (growth.mjs), or start it with
 * DEMO_NOLOCK=1. /demo?nopaypal=1 and /demo?nostripe=1
 * show it without one of them. Not part of the site: build-dist never copies it.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { PAST, booksEnv, sheetColumns } from "./books.mjs";
import { DEMO_TOTP, growthEnv, pretendGrowth, texts } from "./growth.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.DEMO_ROOT ? path.resolve(process.env.DEMO_ROOT) : path.resolve(here, "../.."); // DEMO_ROOT=dist tries the built site
const PORT = Number(process.env.PORT) || 4513;
const stub = new URL("./stubs.mjs", import.meta.url).href;
registerHooks({ resolve: (s, c, next) => (s === "@netlify/blobs" || s === "stripe" ? { url: stub, shortCircuit: true } : next(s, c)) });

const cal = (n) => `demo-${n}@group.calendar.google.com`;
const SECRET = "demo-only-secret-demo-only-secret-demo";
Object.assign(process.env, booksEnv, process.env.DEMO_NOLOCK ? {} : growthEnv, {
  GOOGLE_CLIENT_ID: "demo", ADMIN_SESSION_SECRET: SECRET, ADMIN_OWNER_EMAIL: "owner@example.com", RESEND_API_KEY: "demo", STRIPE_SECRET_KEY: "sk_test_demo",
  GOOGLE_BOOKED_CALENDAR_ID: cal("owner"), GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c",
  PAYPAL_CLIENT_ID: "demo", PAYPAL_CLIENT_SECRET: "demo", PAYPAL_ENV: "sandbox",
  GHL_FEED: "on", GHL_PRIVATE_TOKEN: "demo", GHL_LOCATION_ID: "demo",
  DETAILERS: JSON.stringify(["Alex", "Jordan"].map((name) => ({ name, availability: cal(`${name}-open`), bookings: cal(name) }))),
});
const { demoGift, stripePage } = await import("./stripe.mjs");
const { approve, pretendPaypal, sdk } = await import("./paypal.mjs");
const { seal, signToken, SESSION_COOKIE, totpAt } = await import("../../netlify/functions/_admin.mjs");
const { dayOf, dayStart } = await import("../../netlify/functions/_crew.mjs");

// ---- made-up days ----
const PEOPLE = {
  alex: ["alex@example.com", { name: "Alex Demo", role: "detailer", detailerId: "alex" }],
  jordan: ["jordan@example.com", { name: "Jordan Demo", role: "detailer", detailerId: "jordan" }],
  new: ["new@example.com", { name: "Casey Newhire", role: "detailer" }],
  owner: ["owner@example.com", { name: "Robin Owner", role: "owner" }],
};
const H = 3600_000;
const at = (add, h) => dayStart(dayOf(Date.now()), add) + h * H;
/** The booking site's tax line, at Hamilton County's rate: the priced jobs are all in Cincinnati. Drew's ZIP crosses a county line, so the owner is asked. */
const taxOf = (total) => (Math.round(Number(total) * 7.8) / 100).toFixed(2);
const ev = (id, start, hours, o) => ({
  id, summary: `${o.work[0][1][0]}, ${o.name}`, start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(start + hours * H).toISOString() },
  description: [`WHO  ${o.name}  ${o.phone}  someone@example.com`, `WHERE  ${o.where}`, "",
    ...o.work.flatMap(([car, w], i) => [`VEHICLE ${i + 1}  ${car}`, ...w.map((x) => `  ${x}`), ""]),
    ...(o.total === null ? [] : ["PRICE", `  ${o.work[0][1][0]}: $${o.total}`, `  Sales tax, 7.80%: $${taxOf(o.total)}`, `  TOTAL: $${(Number(o.total) + Number(taxOf(o.total))).toFixed(2)}`, `  ${o.paid ? "PAID IN FULL online" : "TO COLLECT on the day"}`, ""]),
    "ON ARRIVAL", ...(o.arrival || ["Outdoor tap: Yes", "Power outlet: Yes, in the garage"]).map((x) => `  ${x}`), ""].join("\n"),
});
const pat = { name: "Pat Example", phone: "(513) 555-0101", where: "118 Sample Ridge Ln, Cincinnati, OH 45202" };
const EVENTS = {
  [cal("Alex")]: [
    ev("pastpat1", at(-74, 10), 3, { ...pat, total: "210", work: [["2019 Honda CR-V  [Mid-size]", ["Full Interior"]]] }),
    ev("alexone", at(0, 10), 3.5, { ...pat, total: "235", arrival: ["Outdoor tap: Yes", "Power outlet: Yes, in the garage", "Gate code: call when you get here"], work: [["2019 Honda CR-V  [Mid-size]", ["Full Interior", "+ Pet hair, Heavy", "+ Stain removal, back seat"]]] }),
    ev("alextwo", at(0, 15), 4, { name: "Maximiliana Featherstone-Hollingsworth", phone: "(513) 555-0102", where: "4427 North Long Example Boulevard, Apartment 12B, Cincinnati, OH 45208", total: "478", work: [["2022 Toyota Sienna  [Van]", ["Full Interior + Steam", "+ Ozone Odor Reset"]], ["2017 Ford Focus  [Small]", ["Basic Interior"]]] }),
    ev("alexthree", at(1, 9), 3, { name: "Lee Sample", phone: "(513) 555-0103", where: "9 Placeholder Ct, Cincinnati, OH 45230", total: "199", paid: true, work: [["2021 Tesla Model 3  [Small]", ["Full Interior"]]] }),
    ev("alexfour", at(3, 18), 3, { name: "Drew Testerly", phone: "(513) 555-0104", where: "77 Mockup Ave, Loveland, OH 45140", total: null, work: [["2015 Ram 1500  [Large]", ["Full Interior"]]] }),
  ],
  [cal("Jordan")]: [
    ev("jordanone", at(0, 9), 3, { name: "Sky Fakename", phone: "(513) 555-0105", where: "300 Stand-in St, Cincinnati, OH 45206", total: "145", work: [["2020 Mazda 3  [Small]", ["Interior Refresh"]]] }),
    // One booking over two days, as the website writes it.
    { ...ev("jordanbig", at(0, 13), 6, { name: "Harper Twoday", phone: "(513) 555-0107", where: "5 Longjob Ln, Cincinnati, OH 45211", total: "612", work: [["2019 Chevy Suburban  [Large]", ["Full Detail", "+ Paint correction"]]] }), extendedProperties: { private: { bookingKey: "demobig" } } },
    { id: "jordanbig2", summary: "Day 2 of 2, Full Detail, Harper Twoday", description: "Day 2 of 2 of Harper Twoday's booking. The total, the contact details and the notes are on day 1.", location: "5 Longjob Ln, Cincinnati, OH 45211", start: { dateTime: new Date(at(1, 8)).toISOString() }, end: { dateTime: new Date(at(1, 11)).toISOString() }, extendedProperties: { private: { bookingKey: "demobig:day2" } } },
    ev("jordantwo", at(1, 13), 3, { ...pat, name: "Pat Example", total: "299", work: [["2023 Kia Telluride  [Large]", ["Full Detail"]]] }),
  ],
  [cal("owner")]: [ev("ownerone", at(0, 13), 3, { name: "Quinn Madeup", phone: "(513) 555-0106", where: "12 Invented Way, Cincinnati, OH 45243", total: "299", work: [["2018 BMW X5  [Large]", ["Full Detail"]]] })],
};

{ const one = EVENTS[cal("Jordan")].find((e) => e.id === "jordanbig"); one.description += "\nDAYS\n  Day 1 of 2. This job runs over 2 days in a row; each day is its own event, and only this one carries the total."; }

const pastId = (x) => `past${x[3].slice(0, 4).toLowerCase()}`;
for (const x of PAST) EVENTS[cal(x[2])].push(ev(pastId(x), at(-x[0], x[1]), 3, { name: x[3], phone: "(513) 555-0110", where: x[4], total: x[6], work: [["2020 Honda Accord  [Small]", [x[5]]]] }));

// ---- stand-ins for everything the functions would call ----
const outside = [];
const realFetch = globalThis.fetch;
const ghl = { stage: {}, id: (n) => ["Booked", "Confirmed", "In Progress", "Completed", "Paid", "Cancelled"].map((name, i) => ({ id: `st${i}`, name })).find((s) => s.name === n)?.id };
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url?.url || url));
  const ok = (x) => new Response(JSON.stringify(x));
  if (u.hostname === "localhost") return realFetch(url, init);
  const grown = await pretendGrowth(u, init, state);
  if (grown) return grown;
  if (u.host === "api-m.sandbox.paypal.com") return state.paypalDown ? new Response("{}", { status: 500 }) : pretendPaypal(u, init);
  if (u.host === "oauth2.googleapis.com") return ok({ access_token: "t", expires_in: 3600 });
  if (u.host === "sheets.googleapis.com") return state.sheetDown ? new Response("{}", { status: 403 }) : ok(sheetColumns(u, dayOf(Date.now())));
  if (u.host === "routes.googleapis.com") return ok({ routes: [{ duration: "1140s", distanceMeters: 9000 + (String(init.body).length % 9) * 1700 }] });
  if (u.host === "api.resend.com") { outside.push(["email", JSON.parse(init.body).subject]); return ok({}); }
  if (u.host === "services.leadconnectorhq.com") {
    if (u.pathname.endsWith("/tags")) { outside.push(["GoHighLevel tag", JSON.parse(init.body).tags.join()]); return ok({}); }
    if (u.pathname.startsWith("/contacts")) {
      const n = u.searchParams.get("number") || decodeURIComponent(u.pathname.split("/")[2]).slice(1);
      return ok({ contact: { id: `c${n}`, phone: n, tags: ["ok service texts", "ok marketing"] } });
    }
    if (u.pathname.endsWith("/pipelines")) return ok({ pipelines: [{ id: "p1", name: "Website bookings", stages: ["Booked", "Confirmed", "In Progress", "Completed", "Paid", "Cancelled"].map((name, i) => ({ id: `st${i}`, name })) }] });
    if (init.method === "PUT") { const id = u.pathname.split("/").pop(); ghl.stage[id] = JSON.parse(init.body).pipelineStageId; outside.push(["GoHighLevel card", ghl.stage[id]]); return ok({}); }
    if (!u.pathname.endsWith("/search")) { const id = u.pathname.split("/").pop(); return ok({ opportunity: { id, pipelineStageId: ghl.stage[id] || "st0" } }); }
    const id = `o${u.searchParams.get("contactId").replace(/\D/g, "")}`;
    return ok({ opportunities: [{ id, pipelineStageId: ghl.stage[id] || "st0" }] });
  }
  const m = u.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/);
  if (!m) return new Response("{}", { status: 404 });
  if (state.calendarDown) return new Response("{}", { status: 500 });
  const list = EVENTS[decodeURIComponent(m[1])] || [];
  if (m[2]) { const e = list.find((x) => x.id === m[2]); return e ? ok(e) : new Response("{}", { status: 404 }); }
  const lo = Date.parse(u.searchParams.get("timeMin")), hi = Date.parse(u.searchParams.get("timeMax"));
  return ok({ items: list.filter((x) => Date.parse(x.end.dateTime) > lo && Date.parse(x.start.dateTime) < hi) });
};
const state = { calendarDown: false, delay: 0, offline: false };

process.env.GIFT_REBUILD_HOOK ||= "https://api.netlify.com/build_hooks/demo"; // only ever called on the live site
const { getStore } = await import("./stubs.mjs");
const { checkExperiments } = await import("../../web/scripts/experiments.mjs");
const { AB_AUTO, AB_TESTS, resolveTests } = await import("../../netlify/functions/_pricing.mjs");
for (const x of AB_TESTS) if (x.status === "running") Object.assign(x, { status: "ended", winner: Object.keys(x.versions)[0] });
async function reset() {
  globalThis.__demoBlobs.clear();
  await getStore({ name: "admin-team-preview" }).setJSON("people", Object.fromEntries(Object.values(PEOPLE).map(([e, p]) => [e, { ...p, totp: seal(DEMO_TOTP, SECRET), sv: "1" }])));
  await getStore({ name: "crew-preview" }).setJSON("settings", { venmo: "demo-handle", cashapp: "demohandle", paypal: "", zelle: "pay@example.com", reviewUrl: "https://g.page/r/demo/review" });
  const crew = getStore({ name: "crew-preview" });
  for (const x of PAST.filter((p) => p[7])) {
    const [ago, h, who, name, , title, total, method, tip, fee] = x, ref = `${who.toLowerCase()}:${pastId(x)}`, when = at(-ago, h + 3), price = Math.round((Number(total) + Number(taxOf(total))) * 100);
    await crew.setJSON(`job/${ref}`, { ref, job: { name, title, cal: who.toLowerCase(), startMs: at(-ago, h) }, workers: {}, outcome: "done", payments: [{ id: `demo-${pastId(x)}`, method, amountCents: price, tipCents: tip * 100, note: "", at: when, by: "", ...(fee ? { proof: "stripe" } : {}) }] });
    if (fee) await getStore({ name: "books-preview" }).setJSON("facts", { ...(await getStore({ name: "books-preview" }).get("facts")), [`demo-${pastId(x)}`]: { at: Date.now(), fee, refunds: ago === 10 ? [{ id: "r1", cents: 3000, at: when + 86_400_000 }] : [] } });
  }
  // GoHighLevel: a booking waiting for a yes, one confirmed, and a quote request.
  const f = getStore({ name: "ghl-feed-preview" }), job = (id, name, phone, atMs, o) => f.setJSON(`job/${id}`, { kind: "job", id, name, phone, email: "", at: Date.now(), slotMs: atMs, windowMin: 0, made: true, contactId: `c+1${phone}`, cardId: `o1${phone}`, yes: false, tries: 0, ...o });
  await job("alexfour", "Drew Testerly", "5135550104", at(3, 18));
  await job("alexthree", "Lee Sample", "5135550103", at(1, 9), { yes: true }); ghl.stage.o15135550103 = "st1";
  await f.setJSON("lead/" + "a".repeat(32), { kind: "lead", what: "quote", id: "a".repeat(32), name: "Robin Askwell", phone: "5135550108", email: "", asked: "Two dogs, back seat is bad. Can you do Saturday?\nVehicle: 2018 Honda CR-V", at: Date.now() - 40 * 60_000, contactId: "c+15135550108", done: true, tries: 0 });
  // Website tests: one finished, one running with a few hundred made-up visitors.
  const s = getStore({ name: "ab-tests-preview" }), day = 86_400_000;
  await s.setJSON("state", { rev: 1, paused: false, current: { id: "home-reviews", startedAt: Date.now() - 9 * day }, done: { "quote-words": { winner: "price", why: "clear", startedAt: Date.now() - 30 * day, endedAt: Date.now() - 9 * day, counts: { quote: { see: 312, click: 34, lead: 9 }, price: { see: 298, click: 55, lead: 13 } } } } });
  for (const [v, n] of [["three", { see: 141, click: 19, lead: 5 }], ["one", { see: 137, click: 24, lead: 6 }]]) for (const k in n) for (let i = 0; i < n[k]; i++) await s.set(`e/home-reviews/${v}/${k}/demo-${i}`, "1");
}
await reset();
const fns = { admin: (await import("../../netlify/functions/admin.mjs")).default, crew: (await import("../../netlify/functions/crew.mjs")).default, books: (await import("../../netlify/functions/books.mjs")).default, lock: (await import("../../netlify/functions/lock.mjs")).default, growth: (await import("../../netlify/functions/growth.mjs")).default, pay: (await import("../../netlify/functions/crew-pay.mjs")).default, ab: (await import("../../netlify/functions/ab.mjs")).default };

let customer = ""; // the last code a detailer made
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".webp": "image/webp" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const end = (code, body, headers = {}) => { res.writeHead(code, { "Cache-Control": "no-store", ...headers }); res.end(body); };
  if (url.pathname === "/" ) return end(200, `<meta name=viewport content="width=device-width"><body style="font:18px system-ui;padding:2rem"><h1>Demo</h1>${Object.entries(PEOPLE).map(([k, [, p]]) => `<p><a href="/as/${k}">${p.name} (${p.role})</a>`).join("")}<p><a href="/customer">The customer’s phone (after a code is up)</a><p><a href="/reset">Start over</a>`, { "Content-Type": "text/html" });
  if (url.pathname.startsWith("/as/") && PEOPLE[url.pathname.slice(4)]) {
    return end(302, "", { "Set-Cookie": `${SESSION_COOKIE}=${signToken({ email: PEOPLE[url.pathname.slice(4)][0], sv: "1", exp: Date.now() + 1e9 }, SECRET)}; Path=/; HttpOnly`, Location: "/admin" });
  }
  if (url.pathname === "/codes") return end(200, JSON.stringify({ app: totpAt(DEMO_TOTP, Date.now() / 1000), text: texts.at(-1)?.match(/\d{6}/)?.[0] || "", gift: demoGift }));
  if (url.pathname === "/reset") { await reset(); return end(302, "", { Location: "/" }); }
  if (url.pathname === "/demo") { for (const [k, v] of url.searchParams) state[k] = Number(v); process.env.PAYPAL_ENV = state.nopaypal ? "" : "sandbox"; process.env.STRIPE_SECRET_KEY = state.nostripe ? "" : "sk_test_demo"; return end(200, JSON.stringify({ state, outside, stages: ghl.stage }), { "Content-Type": "application/json" }); }
  if (url.pathname === "/customer") return customer ? end(302, "", { Location: customer }) : end(200, "Pick Customer pays on their phone on the detailer's screen first.", { "Content-Type": "text/plain" });
  if (url.pathname === "/demo-stripe") {
    const p = stripePage(url.searchParams.get("cs"), url.searchParams.get("do"), (x) => x.replace(/^https:\/\/[^/]+/, `http://${req.headers.host}`));
    return p.to ? end(p.code, "", { Location: p.to }) : end(p.code, p.body, { "Content-Type": TYPES[".html"] });
  }
  if (url.pathname === "/demo-paypal.js") return end(200, sdk, { "Content-Type": TYPES[".js"] });
  if (url.pathname === "/demo-paypal") return end(200, JSON.stringify(approve(url.searchParams.get("order"), url.searchParams.get("do"))), { "Content-Type": "application/json" });
  const fn = fns[url.pathname.replace("/api/", "")];
  if (fn && url.pathname.startsWith("/api/")) {
    if (state.offline) return req.socket.destroy();
    const chunks = []; for await (const c of req) chunks.push(c);
    if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
    const r = await fn(new Request(url, { method: req.method, headers: req.headers, body: Buffer.concat(chunks) }), { ip: "127.0.0.1" });
    const headers = Object.fromEntries(r.headers); if (r.headers.getSetCookie().length) headers["set-cookie"] = r.headers.getSetCookie();
    // The code opens this computer's copy of the pay page, not the real site's.
    const text = (await r.text()).replace(/https:\/\/[^"/]+(\/pay\?t=[\w-]+)/, (_, x) => `http://${req.headers.host}${customer = x}`)
      .replace(/https:\/\/checkout\.stripe\.com\/c\/pay\/(\w+)/, (_, id) => `http://${req.headers.host}/demo-stripe?cs=${id}`);
    return end(r.status, text, headers);
  }
  const rel = url.pathname === "/admin" ? "admin.html" : url.pathname === "/pay" ? "pay.html" : url.pathname.slice(1);
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !TYPES[path.extname(file)] || !fs.existsSync(file)) return end(404, "not here");
  if (rel === "js/config.js") return end(200, fs.readFileSync(file, "utf8") + `\nwindow.AC_EXPERIMENTS = ${JSON.stringify(resolveTests(checkExperiments({ auto: AB_AUTO, experiments: AB_TESTS }), await getStore({ name: "ab-tests-preview" }).get("state")))};`, { "Content-Type": TYPES[".js"] });
  if (rel === "js/pay.js") return end(200, fs.readFileSync(file, "utf8").replace("https://www.paypal.com/sdk/js", "/demo-paypal.js"), { "Content-Type": TYPES[".js"] });
  end(200, fs.readFileSync(file), { "Content-Type": TYPES[path.extname(file)] });
}).listen(PORT, () => console.log(`Team app demo: http://localhost:${PORT}`));
