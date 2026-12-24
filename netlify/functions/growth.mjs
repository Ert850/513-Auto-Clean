import crypto from "node:crypto";
import { normEmail, sessionPerson, teamRequest, withOwner } from "./_admin.mjs";
import { AB_STORE, abView } from "./_ab.mjs";
import { sheetToken } from "./_booksheet.mjs";
import { CATS } from "./_books.mjs";
import { addDays, dayOf, dayStart } from "./_crew.mjs";
import { serviceAccount } from "./_gcal.mjs";
import { client } from "./_ghl.mjs";
import { ASK_SCHEMA, ASK_WORDS, AREAS, FACT_COLS, FACT_TAB, LISTS, LIST_SCHEMA, LIST_WORDS, LOG_COLS, LOG_TAB, STATUSES, SYSTEM, centsFor, digest, entryRow, factFacts, fadedFacts, jobFacts, logFacts, moneyFacts, readAnswer, readList, readTab, scrub } from "./_growth.mjs";
import { lockOn, mustUnlock } from "./_lock.mjs";
import { limited } from "./_ratelimit.mjs";
import { openStore, siteEnv } from "./_store.mjs";
import { STAGE_FACTS } from "./_stageguide.mjs";
import { lately, refresh } from "./books.mjs";
import { calendars, jobsBetween } from "./crew.mjs";

/**
 * The owner's Growth page (docs/GROWTH.md): the change log, the numbers beside
 * it, and Claude's read of both. Owners only, and only while unlocked
 * (_lock.mjs); without that lock set up it stays shut.
 *
 * NOTHING HERE IS KEPT. The change log is a private Google Sheet, read each
 * time. Everything else is asked for when it's needed, and Claude's answer goes
 * to the page and nowhere else.
 *   load | save {entry} | ask {list} or {question}
 */
const HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const json = (status, body) => ({ statusCode: status, headers: HEADERS, body: JSON.stringify(body) });
export const MODEL = "claude-opus-5-6", EFFORT = "low"; // a streamed answer gets 60 seconds from Netlify in all, so it thinks briefly
const ANSWER_MS = 44_000;
const READ = "https://www.googleapis.com/auth/spreadsheets.readonly", WRITE = "https://www.googleapis.com/auth/spreadsheets";
const wordsOf = (e) => String(e?.code || e?.message || e).slice(0, 120);
const account = (env) => serviceAccount(env.BOOKS_SERVICE_ACCOUNT_JSON);

export async function handle(event) {
  const env = siteEnv(event), secret = env.ADMIN_SESSION_SECRET || "", owner = normEmail(env.ADMIN_OWNER_EMAIL);
  if (!env.GOOGLE_CLIENT_ID || secret.length < 32 || !owner) return json(503, { error: "unconfigured" });
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "growth", 30)) return json(429, { error: "slow_down" });
  const team = openStore("admin-team", { live: event.live });
  const s = sessionPerson(event, withOwner(await team.get("people", { type: "json" }), owner), secret);
  if (!s) return json(401, { error: "signed_out" });
  if (s.person.role !== "owner") return json(403, { error: "owner_only" });
  if (!lockOn(env)) return json(503, { error: "lock_off" });
  if (await mustUnlock(event, s, env, secret, team)) return json(403, { error: "unlock" });
  let p;
  try { p = JSON.parse(event.body || "{}") || {}; } catch { return json(400, { error: "bad_json" }); }
  if (p.who && normEmail(p.who) !== s.email) return json(409, { error: "wrong_person" });
  const live = event.live, now = Date.now();
  try {
    if (p.action === "load") return json(200, await load({ env, live, now }));
    if (p.action === "save") return await save({ env, e: p.entry, by: s.person.name || "Owner" });
    if (p.action === "ask") {
      if (!env.ANTHROPIC_API_KEY) return json(503, { error: "claude_off" });
      if (limited(event, "growth-ask", 6)) return json(429, { error: "slow_down" });
      const list = Object.hasOwn(LISTS, String(p.list)) ? p.list : "", question = scrub(p.question).slice(0, 800);
      if (!list && question.length < 3) return json(400, { error: "need_question" });
      // Spaces keep the line open while Claude works. JSON takes them, so the page reads one plain answer.
      return { statusCode: 200, headers: HEADERS, body: waiting(ask({ env, live, now, list, question })) };
    }
    return json(400, { error: "unknown_action" });
  } catch (e) {
    console.error("growth", String(p.action).slice(0, 20), wordsOf(e));
    return json(502, { error: "failed" });
  }
}

function waiting(work) {
  const bytes = (x) => new TextEncoder().encode(x);
  let beat;
  return new ReadableStream({
    async start(out) {
      out.enqueue(bytes(" "));
      beat = setInterval(() => { try { out.enqueue(bytes(" ")); } catch { clearInterval(beat); } }, 4000);
      const r = await work.catch((e) => { console.error("growth ask", wordsOf(e)); return { error: "claude_failed" }; });
      clearInterval(beat);
      try { out.enqueue(bytes(JSON.stringify(r))); out.close(); } catch { /* they left the page */ }
    },
    cancel() { clearInterval(beat); },
  });
}

// ---- where it all comes from ------------------------------------------------

/** Google, with the read-only account the Books use. Its own words can hold the data, so only a code comes back. */
async function google(env, scope, url, init = {}) {
  const sa = account(env);
  if (!sa) throw Object.assign(new Error("key"), { code: "key" });
  const signal = AbortSignal.timeout(9000);
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${await sheetToken(sa, signal, scope)}`, "Content-Type": "application/json" }, signal });
  if (r.ok) return r.json();
  const why = (await r.text()).slice(0, 2000);
  throw Object.assign(new Error("google"), { code: r.status >= 500 ? "down" : /SERVICE_DISABLED|has not been used/.test(why) ? "api" : r.status === 400 ? "wrong" : "share" });
}
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const idOf = (env) => (/^[\w-]{20,120}$/.test(env.GROWTH_SHEET_ID || "") ? env.GROWTH_SHEET_ID : "");
const off = () => Object.assign(new Error("off"), { code: "off" });

async function readLog(env) {
  if (!idOf(env)) throw off();
  const u = new URL(`${SHEETS}/${idOf(env)}/values:batchGet`);
  for (const t of [LOG_TAB, FACT_TAB]) u.searchParams.append("ranges", `'${t}'!A1:I2000`);
  const [log, facts] = (await google(env, READ, u)).valueRanges || [], entries = readTab(log?.values, LOG_COLS);
  if (!entries) throw Object.assign(new Error("wrong"), { code: "wrong" });
  return { entries, decisions: readTab(facts?.values, FACT_COLS) || [] };
}

async function save({ env, e, by }) {
  if (!idOf(env)) return json(409, { error: "log_off" });
  const old = String(e?.id || ""), made = entryRow(e, old || crypto.randomBytes(5).toString("hex"), old ? e.by : by);
  if (made.error) return json(409, { error: made.error });
  const base = `${SHEETS}/${idOf(env)}/values/`, body = JSON.stringify({ values: [made.row] }), at = (r) => encodeURIComponent(`'${LOG_TAB}'!${r}`);
  try {
    // RAW: what's typed is only ever text there, never a formula.
    if (old) {
      const ids = ((await google(env, READ, `${base}${at("A1:A2000")}`)).values || []).map((r) => r[0]), i = ids.indexOf(old);
      if (i < 1 || ids.lastIndexOf(old) !== i) return json(409, { error: "not_found" });
      await google(env, WRITE, `${base}${at(`A${i + 1}:I${i + 1}`)}?valueInputOption=RAW`, { method: "PUT", body });
    } else await google(env, WRITE, `${base}${at("A1:I1")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body });
    return json(200, await readLog(env));
  } catch (x) {
    console.error("growth save", wordsOf(x));
    return json(409, { error: x.code === "share" ? "log_share" : "failed" });
  }
}

async function visits(env, today) {
  if (!/^\d{5,15}$/.test(env.GA4_PROPERTY_ID || "")) throw off();
  const report = async (dimension, limit, ranges) => {
    const r = await google(env, "https://www.googleapis.com/auth/analytics.readonly", `https://analyticsdata.googleapis.com/v1beta/properties/${env.GA4_PROPERTY_ID}:runReport`, {
      method: "POST", body: JSON.stringify({ dimensions: [{ name: dimension }], metrics: ["sessions", "engagedSessions", "keyEvents"].map((name) => ({ name })), dateRanges: ranges, limit: String(limit), orderBys: [{ metric: { metricName: "sessions" }, desc: true }] }) });
    return (r.rows || []).map((x) => ({ k: String(x.dimensionValues?.[0]?.value || "").split("?")[0].slice(0, 80), v: x.metricValues.map((m) => Number(m.value) || 0) }));
  };
  const say = (rows) => rows.map((x) => `${x.k} ${x.v[0]} visits, ${x.v[1]} engaged, ${x.v[2]} key actions`).join("; ") || "none";
  const recent = [{ startDate: addDays(today, -90), endDate: addDays(today, -1) }], before = [{ startDate: addDays(today, -180), endDate: addDays(today, -91) }];
  const [now, was, pages] = await Promise.all([report("sessionDefaultChannelGroup", 10, recent), report("sessionDefaultChannelGroup", 10, before), report("landingPage", 15, recent)]);
  return [`Where visits came from, last 90 days: ${say(now)}.`, `The 90 days before that: ${say(was)}.`, `First page they saw, last 90 days: ${say(pages)}.`, "Only visitors who accepted cookies are counted, so real visits are higher."];
}

async function searches(env, today) {
  const site = env.SEARCH_CONSOLE_SITE || "";
  if (!/^(sc-domain:[\w.-]+|https:\/\/[\w.-]+\/)$/.test(site)) throw off();
  const q = async (from, to, dimensions, rowLimit) => ((await google(env, "https://www.googleapis.com/auth/webmasters.readonly", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { method: "POST", body: JSON.stringify({ startDate: addDays(today, from), endDate: addDays(today, to), dimensions, rowLimit }) })).rows || []);
  const say = (rows) => rows.map((r) => `${r.keys?.[0] ? `"${String(r.keys[0]).replace(/^https?:\/\/[^/]+/, "").slice(0, 80)}" ` : ""}${r.clicks} clicks, shown ${r.impressions}, place ${Number(r.position || 0).toFixed(1)}`).join("; ") || "none";
  const [now, was, words, pages] = await Promise.all([q(-92, -3, [], 1), q(-182, -93, [], 1), q(-92, -3, ["query"], 25), q(-92, -3, ["page"], 12)]);
  return [`Google search, last 90 days: ${say(now)}.`, `The 90 days before: ${say(was)}.`, `What people searched: ${say(words)}.`, `Pages shown: ${say(pages)}.`];
}

async function leads(env, today) {
  if (!env.GHL_PRIVATE_TOKEN || !env.GHL_LOCATION_ID) throw off();
  const got = (await client(env).call("GET", `/opportunities/search?locationId=${encodeURIComponent(env.GHL_LOCATION_ID)}&limit=100&order=added_desc`)).opportunities || [], since = addDays(today, -180);
  const list = got.map((o) => ({ day: String(o.createdAt || o.dateAdded || "").slice(0, 10), source: scrub(o.source) || "no source", status: /^[a-z]{3,12}$/.test(o.status) ? o.status : "open" })).filter((o) => o.day >= since);
  const count = (k) => Object.entries(list.reduce((n, x) => ({ ...n, [k(x)]: (n[k(x)] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([a, n]) => `${a} ${n}`).join(", ") || "none";
  return { leads: got.length < 100 ? list : [], facts: [`Leads and bookings in GoHighLevel, up to the latest 100, last 180 days: ${list.length}. Some may be tests.`, `By month: ${count((x) => x.day.slice(0, 7))}.`, `By source: ${count((x) => x.source)}.`, `By result: ${count((x) => x.status)}.`] }; // with 100 the older ones are cut off, so then and now can't be compared
}

async function reviews(env) {
  if (!env.GOOGLE_MAPS_SERVER_KEY || !env.GOOGLE_PLACE_ID) throw off();
  const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(env.GOOGLE_PLACE_ID)}`, { headers: { "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY, "X-Goog-FieldMask": "rating,userRatingCount" }, signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw Object.assign(new Error("reviews"), { code: "down" });
  const p = await r.json();
  return [`Google rating ${p.rating} from ${p.userRatingCount} reviews today.`];
}

async function tests(live) {
  const v = await abView(openStore(AB_STORE, { live }), { preview: !live });
  return (v.tests || []).filter((t) => t.counts).map((t) => `Website test "${t.name}", ${t.status === "done" ? `ended${t.winner ? `, kept ${t.winner}` : ", no winner"}` : "running"}: ${Object.entries(t.counts).map(([k, n]) => `${k} seen ${n.see}, tapped ${n.click}, leads ${n.lead}`).join("; ")}.`);
}

/** Every source at once. One that's off or down is named, and the rest still work. */
async function gather({ env, live, now, log }) {
  const today = dayOf(now);
  const one = async (id, name, fn) => {
    try { const x = await fn(); return { id, name, ok: true, ...(Array.isArray(x) ? { facts: x } : x) }; } catch (e) {
      const why = ["off", "key", "share", "api", "wrong"].includes(e?.code) ? e.code : "down";
      if (why === "down") console.error("growth", name, wordsOf(e));
      return { id, name, ok: false, why };
    }
  };
  return Promise.all([
    one("B", "Books by month", async () => { const months = await lately({ store: openStore("books", { live }), now }); if (!months.length) throw off(); return { months, facts: moneyFacts(months, CATS, today) }; }),
    one("J", "Job calendars", async () => { const { ok, jobs } = await jobsBetween(calendars(env), dayStart(today, -120), dayStart(today, 45)); if (!ok) throw new Error("calendar"); return { facts: jobFacts(jobs, today), jobs, names: [...new Set(jobs.map((j) => j.name).filter(Boolean))] }; }),
    one("L", "Leads", () => leads(env, today)),
    one("W", "Website visits", () => visits(env, today)),
    one("S", "Google search", () => searches(env, today)),
    one("T", "Website tests", () => tests(live)),
    one("R", "Google reviews", () => reviews(env)),
    one("C", "Change log", async () => { const x = await log; return { ...x, facts: logFacts(x.entries) }; }),
    one("D", "Decisions and facts", async () => ({ facts: factFacts((await log).decisions) })),
    one("P", "Business stage guides", async () => STAGE_FACTS),
  ]);
}
const start = (env) => { const log = readLog(env); log.catch(() => {}); return log; };

async function load({ env, live, now }) {
  const log = start(env);
  await refresh({ env, live, now }).catch((e) => console.error("growth books", wordsOf(e)));
  const got = await gather({ env, live, now, log }), of = (id) => got.find((x) => x.id === id);
  return {
    today: dayOf(now), entries: of("C").entries || [], decisions: of("C").decisions || [], areas: AREAS, statuses: STATUSES,
    months: (of("B").months || []).slice(-12).map((m) => ({ month: m.month, jobs: m.jobs, salesCents: m.salesCents, profitCents: m.profitCents })),
    sources: got.map((x) => ({ id: x.id, name: x.name, ok: x.ok, why: x.why || "", n: x.facts?.length || 0 })),
    lists: Object.entries(LISTS).map(([id, x]) => ({ id, name: x.name })), claude: Boolean(env.ANTHROPIC_API_KEY),
    sheet: idOf(env) ? `https://docs.google.com/spreadsheets/d/${idOf(env)}/edit` : "",
  };
}

async function ask({ env, live, now, list, question }) {
  const sources = await gather({ env, live, now, log: start(env) }), of = (id) => sources.find((x) => x.id === id) || {}, names = of("J").names || [];
  // Without the calendar there are no names to blank, so nothing people typed goes to Claude.
  if (!of("J").ok) {
    if (question) return { error: "names_off" };
    for (const id of ["C", "D"]) Object.assign(of(id), { ok: false, facts: [], entries: [] });
    if (of("L").ok) Object.assign(of("L"), { leads: [], facts: of("L").facts.filter((x) => !x.startsWith("By source")) });
  }
  const faded = fadedFacts({ months: of("B").months, cats: CATS, jobs: of("J").jobs, leads: of("L").leads, entries: of("C").entries, today: dayOf(now) });
  sources.push({ id: "F", name: "Done less than before", ok: true, facts: faded.length ? faded : ["Nothing in the books, bookings, leads or change log has clearly dropped off."] });
  const { text, facts } = digest(sources, names);
  question = scrub(question, names);
  // The guides and the comparison are always there. Without this business's own facts there's nothing to say.
  if (Object.keys(facts).filter((x) => !/^[PF]/.test(x)).length < 5) return { error: "no_facts" };
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const claude = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
  let m;
  try {
    m = await claude.beta.messages.stream({
      model: MODEL, max_tokens: 8000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: list ? LIST_SCHEMA : ASK_SCHEMA } },
      // The facts come first and are the same for every list, so a second list soon after costs less.
      messages: [{ role: "user", content: [{ type: "text", text: `Today is ${dayOf(now)}.\n\n<facts>\n${text}\n</facts>`, cache_control: { type: "ephemeral" } }, { type: "text", text: list ? LIST_WORDS(LISTS[list].ask) : ASK_WORDS(question) }] }],
    }, { signal: AbortSignal.timeout(ANSWER_MS) }).finalMessage();
  } catch (e) {
    console.error("growth claude", e?.status || "", e?.name || "");
    if (e instanceof Anthropic.APIUserAbortError || e instanceof Anthropic.APIConnectionTimeoutError) return { error: "claude_slow" };
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: "claude_key" };
    if (e instanceof Anthropic.RateLimitError) return { error: "claude_busy" };
    if (e instanceof Anthropic.BadRequestError && /credit balance|spend/i.test(e.message)) return { error: "claude_money" };
    return { error: "claude_failed" };
  }
  if (m.stop_reason !== "end_turn") { console.error("growth claude stopped", m.stop_reason); return { error: m.stop_reason === "refusal" ? "claude_no" : "claude_failed" }; }
  let got;
  try { got = JSON.parse(m.content.filter((b) => b.type === "text").map((b) => b.text).join("")); } catch { return { error: "claude_failed" }; }
  const months = sources[0].months?.filter((x) => !dayOf(now).startsWith(x.month)).slice(-6) || [], usual = months.reduce((n, x) => n + x.salesCents, 0) / 100 / (months.length || 1);
  const out = list ? readList(got, facts, usual) : readAnswer(got, facts);
  const used = [...new Set([...(out.items || out.points).flatMap((x) => x.evidence)])];
  return { ...out, list, question, facts: Object.fromEntries(used.map((k) => [k, facts[k]])), without: sources.filter((x) => !x.ok).map((x) => x.name), cents: centsFor(m.usage), at: Date.now() };
}

export default teamRequest(handle);
