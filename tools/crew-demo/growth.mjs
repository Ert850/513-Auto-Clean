// Made-up answers for the Growth page and the owner's lock while the demo runs
// (server.mjs): the change log sheet, Google Analytics, Search Console, a text
// message and Claude. Nothing leaves the computer.
import { FACT_COLS, FACT_TAB, LOG_COLS, LOG_TAB } from "../../netlify/functions/_growth.mjs";

export const DEMO_TOTP = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", DEMO_PHONE = "5135550199";
export const growthEnv = { ADMIN_PHONES: `owner@example.com=${DEMO_PHONE}`, GROWTH_SHEET_ID: "demo_growth_sheet_000000", GA4_PROPERTY_ID: "123456789", SEARCH_CONSOLE_SITE: "sc-domain:example.com", ANTHROPIC_API_KEY: "demo" };
const day = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const LOG = [LOG_COLS,
  ["e1", day(3), "Prices", "Testing", "Sample price change", "A made-up package went from $115 to $145.", "It took as long as the bigger one.", "", "Robin"],
  ["e2", day(24), "Marketing", "Live", "Sample cards and signs ordered", "Business cards and 4 yard signs.", "", "", "Robin"],
  ["e3", day(41), "Website", "Live", "New sample website", "Prices, travel and tax show before booking. <b>Not bold</b>", "Surprise totals were the top reason people didn’t book.", "Too early to say.", "Robin"],
  ["e4", day(76), "Equipment", "Live", "Bought a sample steamer", "$219.", "", "", "Robin"],
  ["e5", day(118), "Marketing", "Ended", "Sample directory ads stopped", "About $1,900 over five months.", "Few of the leads booked.", "", "Robin"],
  ["e6", day(170), "Team", "Ended", "First sample helper", "Worked June to August.", "", "June was the busiest month.", "Robin"]];
const FACTS = [FACT_COLS, ["d1", day(30), "Services", "No exteriors in winter", "Back in March.", "Too cold."], ["d2", "", "Marketing", "No discounts for reviews", "Everyone gets the same link.", "It’s against the rules."]];
export const texts = [];

const item = (title, why, evidence, o) => ({ title, why, evidence, confidence: "medium", difficulty: "easy", time: "An afternoon", costLow: 0, costHigh: 0, revenueLow: 200, revenueHigh: 450, leadsLow: 2, leadsHigh: 4, basis: "One or two more average jobs a month.", next: "Turn on the missed call text.", ...o });
const LIST = { items: [
  item("Slow replies lose jobs", "Leads that booked heard back in about 9 minutes. The ones that didn’t waited about an hour.", ["B1", "L1", "C3"]),
  item("Winter work isn’t replaced", "Exteriors stop and nothing takes their place, so the calendar thins out. It may also just be the season.", ["B2", "D1", "P3"], { confidence: "low", difficulty: "medium", time: "Two weeks", costLow: 150, costHigh: 400, revenueLow: 300, revenueHigh: 90_00 }),
  item("Money went into gear before jobs", "Equipment was bought ahead of the work that would use it.", ["P4"], { difficulty: "hard", time: "A few months", costLow: null, costHigh: null, revenueLow: null, revenueHigh: null, leadsLow: null, leadsHigh: null }),
  item("Ads stopped, and nothing took their place", "Jobs were higher in the months the ads ran. They also cost a lot for each job.", ["F1", "C5"], { confidence: "low" }),
  item("This one names a fact nobody sent", "It should never be on the page.", ["Z99"]),
], missing: "Where each lead heard about you." };
const ANSWER = { answer: "It came after exteriors stopped, and fall is often slower. The numbers are small, so two or three jobs make most of the difference.", points: [{ text: "Fewer jobs, about the same average price.", evidence: ["B1", "B2"] }], confidence: "low", next: "Text past customers who said yes to offers.", missing: "" };

/** What Claude's API sends back, in the pieces it really comes in. */
export function claudeStream(json, stop = "end_turn") {
  const text = JSON.stringify(json), half = Math.floor(text.length / 2), usage = { input_tokens: 900, cache_creation_input_tokens: 5200, cache_read_input_tokens: 0, output_tokens: 1 };
  const events = [
    { type: "message_start", message: { id: "msg_demo", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    ...[text.slice(0, half), text.slice(half)].map((t) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } })),
    { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1400 } }, { type: "message_stop" }];
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });
}

/** An answer for one of these, or null when it's somebody else's to give. */
export async function pretendGrowth(u, init, state = {}) {
  const ok = (x) => new Response(JSON.stringify(x)), body = init.body ? String(init.body) : "";
  if (u.host === "sheets.googleapis.com" && u.pathname.includes(growthEnv.GROWTH_SHEET_ID)) {
    if (state.logDown) return new Response("{}", { status: 403 });
    const range = decodeURIComponent(u.pathname.split("/values/")[1] || "");
    if (init.method === "PUT") { LOG[Number(range.match(/!A(\d+)/)[1]) - 1] = JSON.parse(body).values[0]; return ok({}); }
    if (init.method === "POST") { LOG.push(JSON.parse(body).values[0]); return ok({}); }
    if (range) return ok({ values: LOG.map((r) => [r[0]]) });
    return ok({ valueRanges: u.searchParams.getAll("ranges").map((r) => ({ values: r.includes(FACT_TAB) ? FACTS : r.includes(LOG_TAB) ? LOG : [] })) });
  }
  if (u.host === "analyticsdata.googleapis.com") return ok({ rows: [["Organic Search", 310, 190, 21], ["Direct", 144, 60, 5], ["Paid Social", 58, 20, 1]].map(([k, ...v]) => ({ dimensionValues: [{ value: k }], metricValues: v.map((x) => ({ value: String(x) })) })) });
  if (u.pathname.includes("/searchAnalytics/query")) return ok({ rows: [{ keys: ["mobile detailing sample"], clicks: 40, impressions: 900, ctr: .04, position: 8.2 }] });
  if (u.host === "services.leadconnectorhq.com" && u.pathname === "/conversations/messages") { texts.push(JSON.parse(body).message); console.log("Text message:", texts.at(-1).split("\n")[0]); return ok({ messageId: "m1" }); }
  if (u.host === "services.leadconnectorhq.com" && u.pathname === "/opportunities/search" && !u.searchParams.get("contactId")) return ok({ opportunities: [["website", 4], ["phone", 20], ["website", 33], ["", 61]].map(([source, n], i) => ({ id: `x${i}`, source, status: i ? "won" : "open", createdAt: `${day(n)}T12:00:00Z` })) });
  if (u.host === "api.anthropic.com") {
    const asked = JSON.parse(body);
    if (state.claudeDown) return new Response('{"type":"error","error":{"type":"overloaded_error","message":"demo"}}', { status: 529 });
    await new Promise((r) => setTimeout(r, state.think ?? 1200));
    return claudeStream(asked.output_config.format.schema.properties.items ? LIST : ANSWER);
  }
  return null;
}
