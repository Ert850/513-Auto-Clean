/**
 * /api/lead: a quote request or a question from the site's forms, passed to
 * GoHighLevel (_ghl.mjs). script.js sends it beside the email the owner has
 * always got, which stays as it is. Workflow 02 makes the owner's task; the
 * customer gets nothing until a person sends the quote.
 *
 * Off, it answers {saved:false} and keeps nothing.
 */
import { usPhone, validEmail } from "./cart-capture.mjs";
import { clean } from "./_crew.mjs";
import { FEED_STORE, GHL_TIMEOUT_MS, feedNew, ghlOn, leadNote } from "./_ghl.mjs";
import { limited } from "./_ratelimit.mjs";
import { asRequest, openStore, siteEnv } from "./_store.mjs";

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });

export async function lead(event) {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  try { if (new URL(event.headers.origin).host !== event.headers.host) throw 0; } catch { return json(403, { error: "origin" }); }
  if (!ghlOn()) return json(200, { saved: false });
  if (limited(event, "lead", 6)) return json(429, { error: "slow_down" });
  let p;
  try { p = JSON.parse(event.body || "{}") ?? {}; } catch { return json(400, { error: "bad_json" }); }
  const name = clean(p.name, 80), phone = usPhone(p.phone), email = validEmail(p.email);
  if (p.botcheck || !name || (!phone && !email)) return json(200, { saved: false });
  const asked = [clean(p.message, 1200), p.vehicle && `Vehicle: ${clean(p.vehicle, 80)}`, p.zip && `Where: ${clean(p.zip, 60)}`, p.condition && `Condition: ${clean(p.condition, 200)}`].filter(Boolean).join("\n");
  try {
    // Only a ticked box counts. An empty one takes nothing away: these boxes are optional.
    const x = leadNote({ what: "quote", name, phone, email, asked, consent: { sms: p.sms === true, marketing: p.marketing === true }, source: "Contact form" });
    const said = await feedNew(openStore(FEED_STORE, { live: event.live }), siteEnv(event), x, { signal: AbortSignal.timeout(GHL_TIMEOUT_MS) });
    return json(200, { saved: said !== "not_sent" });
  } catch (e) {
    console.error("[ghl] lead", String(e?.name || "failed"));
    return json(200, { saved: false });
  }
}

export default asRequest(lead);
