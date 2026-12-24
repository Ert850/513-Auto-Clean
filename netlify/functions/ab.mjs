import { limited } from "./_ratelimit.mjs";
import { asRequest, openStore } from "./_store.mjs";
import { AB_STORE, KINDS, addEvent, loadState, runningNow } from "./_ab.mjs";

/**
 * /api/ab. POST { e: [["quote-words","price","click"], ...] } from js/analytics.js:
 * "someone saw this version", "someone tapped". No name, no id, no address, and
 * nothing is kept from the request itself. GET tells the build which test is on.
 */
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });

export async function handle(event) {
  if (limited(event, "ab", 10)) return json(429, { error: "slow_down" });
  const store = openStore(AB_STORE, { live: event.live });
  if (event.httpMethod === "GET") {
    const s = await loadState(store);
    return json(200, { rev: s.rev, current: s.current, paused: s.paused, done: Object.fromEntries(Object.entries(s.done).map(([id, d]) => [id, { winner: d.winner }])) });
  }
  if (event.httpMethod !== "POST" || (event.body || "").length > 2000) return json(400, { error: "bad_request" });
  let list;
  try { list = JSON.parse(event.body).e; } catch { return json(400, { error: "bad_json" }); }
  if (!Array.isArray(list) || list.length > 12) return json(400, { error: "bad_request" });
  const on = runningNow(await loadState(store), !event.live);
  // One of each per request: a visitor sees one version and does each thing once.
  const good = new Map();
  for (const x of list) if (Array.isArray(x) && on.get(x[0])?.includes(x[1]) && KINDS.includes(x[2])) good.set(`${x[0]}/${x[2]}`, x);
  await Promise.all([...good.values()].map(([id, v, kind]) => addEvent(store, id, v, kind)));
  return json(200, { ok: true });
}

export default asRequest(handle);
