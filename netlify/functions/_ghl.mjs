/**
 * The GoHighLevel feed (docs/GHL-SETUP.md): a job just written to the
 * calendar becomes a GHL contact and an opportunity at "Booked". One way, and
 * after everything else: the calendar stays the truth.
 *
 * OFF unless GHL_FEED is exactly "on" and GHL_PRIVATE_TOKEN and
 * GHL_LOCATION_ID are set, each per deploy context in Netlify.
 *
 * It never sends a message and never touches a contact's do-not-disturb
 * setting, so a STOP stays a STOP. What it passes on is the customer's two
 * answers, as tags; the workflows in GHL send only to contacts with the tag.
 *
 * API: marketplace.gohighlevel.com/docs, Version v3 (read December 21, 2026).
 */
const API = "https://services.leadconnectorhq.com";

/** Names Imperion sets up in GHL. Tags are lower case there. */
export const GHL_PIPELINE = "Website bookings";
export const GHL_STAGE = "Booked";
export const SERVICE_TAG = "ok service texts";
export const MARKETING_TAG = "ok marketing";

/** The most the feed may add to a booking's reply. */
export const GHL_TIMEOUT_MS = 4000;

export function ghlOn(env = process.env) {
  return env.GHL_FEED === "on" && Boolean(env.GHL_PRIVATE_TOKEN && env.GHL_LOCATION_ID);
}

/** Throws a short reason. GHL's error text can repeat what was sent, so only its code is kept. */
async function call(method, path, body, signal, env) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`, Version: "v3", "Content-Type": "application/json", Accept: "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = [data?.code, data?.error].find((c) => /^[A-Z_]{3,60}$/.test(String(c))) || "";
    throw new Error(`${path.split("?")[0].split("/")[1]} ${res.status}${code ? ` ${code}` : ""}`);
  }
  return data;
}

const named = (list, name) => (list ?? []).find((x) => String(x.name).trim().toLowerCase() === name.toLowerCase());

export async function feedGhl({ contact, address, consent = {}, title, slotMs, totalCents, detailerName, key }, { signal, env = process.env } = {}) {
  const locationId = env.GHL_LOCATION_ID;
  const [firstName, ...rest] = contact.name.trim().split(/\s+/);

  // Matched on phone or email by GHL. `tags` is left out on purpose: sent
  // here, the list REPLACES every tag the contact has.
  const { contact: saved } = await call("POST", "/contacts/upsert", {
    locationId,
    firstName,
    ...(rest.length ? { lastName: rest.join(" ") } : {}),
    phone: `+1${String(contact.phone).replace(/\D/g, "").slice(-10)}`,
    ...(contact.email ? { email: contact.email } : {}),
    ...(address ? { address1: address.line1, city: address.city, state: address.region, postalCode: address.zip, country: "US" } : {}),
    source: "Website booking",
  }, signal, env);
  if (!saved?.id) throw new Error("contacts no id");

  // The latest booking's answers win, both ways. Take away before adding: if
  // this stops half way, the contact has fewer permissions, never more.
  const answers = [[SERVICE_TAG, consent.sms === true], [MARKETING_TAG, consent.marketing === true]];
  const tags = (yes) => answers.filter(([, a]) => a === yes).map(([t]) => t);
  if (tags(false).length) await call("DELETE", `/contacts/${saved.id}/tags`, { tags: tags(false) }, signal, env);
  if (tags(true).length) await call("POST", `/contacts/${saved.id}/tags`, { tags: tags(true) }, signal, env);

  const { pipelines } = await call("GET", `/opportunities/pipelines?locationId=${encodeURIComponent(locationId)}`, null, signal, env);
  const pipeline = named(pipelines, GHL_PIPELINE);
  const stage = named(pipeline?.stages, GHL_STAGE);
  if (!stage) throw new Error("pipeline or stage not found");

  // Created, never upserted: an upsert without an id rewrites the contact's
  // last job. A repeat customer needs "allow duplicate opportunities" on.
  await call("POST", "/opportunities/", {
    locationId,
    pipelineId: pipeline.id,
    pipelineStageId: stage.id,
    contactId: saved.id,
    name: title.slice(0, 255),
    status: "open",
    monetaryValue: totalCents / 100,
    forecastExpectedCloseDate: new Date(slotMs).toLocaleDateString("en-CA", { timeZone: "America/New_York" }),
    // Ignored by GHL until fields with these keys exist.
    customFields: [
      { key: "booking_key", fieldValue: key },
      { key: "detailer", fieldValue: detailerName },
    ],
  }, signal, env);
}
