/**
 * What the working day passes on to other places (docs/DETAILER-APP.md):
 *
 *   GoHighLevel   the job's card in the "Website bookings" pipeline moves to
 *                 In Progress, Completed and Paid. Completed is what starts
 *                 the review request and the 10-week rebooking there. "Can't
 *                 finish" and "On my way" add a tag to the customer there.
 *   Google Drive  a copy of each before and after photo. Damage photos stay
 *                 in the app.
 *
 * Each is off until its Netlify settings exist. Nothing here can hold up or
 * fail a detailer's tap: a job is written to `sync/<ref>` first, tried after
 * the answer has gone out, and tried again by crew-sync.mjs until it works or
 * three days pass. This code never messages a customer.
 */
import { savePhoto, photosOn } from "./_photostore.mjs";

const GHL = "https://services.leadconnectorhq.com";
export const PIPELINE = "Website bookings";
const STAGES = ["booked", "confirmed", "in progress", "completed", "paid"];
const GIVE_UP_MS = 3 * 86_400_000;

export const ghlOn = (env = process.env) => Boolean(env.GHL_PRIVATE_TOKEN && env.GHL_LOCATION_ID);

async function ghl(env, method, path, body) {
  const r = await fetch(`${GHL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.GHL_PRIVATE_TOKEN}`, Version: "v3", Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`GoHighLevel ${method} ${path.split("?")[0].replace(/[A-Za-z0-9]{16,}/g, "id")} ${r.status}`);
  return r.json();
}

const same = (a, b) => String(a || "").trim().toLowerCase() === b;

/** The one card this job can be, or null. It never guesses between two. */
export function pickCard(cards, stageName, job) {
  const live = cards.filter((c) => !same(stageName(c.pipelineStageId), "cancelled"));
  const named = live.filter((c) => JSON.stringify([c.name, c.customFields || []]).includes(job.id || "\0"));
  if (named.length === 1) return named[0];
  const unpaid = live.filter((c) => !same(stageName(c.pipelineStageId), "paid"));
  return unpaid.length === 1 ? unpaid[0] : null;
}

/** Moves the card forward through each stage it hasn't had, never back. "moved", "there", or why not. */
export async function moveCard(env, job, want) {
  if (!job.phone) return "no phone";
  const loc = encodeURIComponent(env.GHL_LOCATION_ID);
  const { contact } = await ghl(env, "GET", `/contacts/search/duplicate?locationId=${loc}&number=${encodeURIComponent(`+1${job.phone}`)}`);
  if (!contact?.id) return "no contact";
  const pipe = (await ghl(env, "GET", `/opportunities/pipelines?locationId=${loc}`)).pipelines?.find((p) => same(p.name, PIPELINE.toLowerCase()));
  if (!pipe) throw new Error(`no pipeline named ${PIPELINE}`);
  const stage = (name) => pipe.stages.find((s) => same(s.name, name));
  const nameOf = (id) => pipe.stages.find((s) => s.id === id)?.name || "";
  const { opportunities = [] } = await ghl(env, "GET", `/opportunities/search?locationId=${loc}&pipelineId=${encodeURIComponent(pipe.id)}&contactId=${encodeURIComponent(contact.id)}&status=all&limit=50`);
  const card = pickCard(opportunities, nameOf, job);
  if (!card) return opportunities.length ? "not sure which card" : "no card";
  let at = STAGES.indexOf(nameOf(card.pipelineStageId).trim().toLowerCase());
  let moved = false;
  // Completed is never skipped on the way to Paid: it starts the review request.
  for (const next of want === "paid" ? ["completed", "paid"] : [want]) {
    if (at >= STAGES.indexOf(next)) continue;
    const s = stage(next);
    if (!s) throw new Error(`no stage named ${next}`);
    await ghl(env, "PUT", `/opportunities/${encodeURIComponent(card.id)}`, { pipelineId: pipe.id, pipelineStageId: s.id });
    at = STAGES.indexOf(next); moved = true;
  }
  return moved ? "moved" : "there";
}

/**
 * Adds a tag to the job's customer. "job not done" makes a task for the owner.
 * "on the way" starts one text, so it only goes to someone who said yes to
 * texts: "no texts" and "no contact" mean the detailer should reach them.
 */
export const NOT_DONE = "job not done", ON_WAY = "on the way";
export async function tagCustomer(env, job, tag) {
  if (!job.phone) return "no phone";
  const { contact } = await ghl(env, "GET", `/contacts/search/duplicate?locationId=${encodeURIComponent(env.GHL_LOCATION_ID)}&number=${encodeURIComponent(`+1${job.phone}`)}`);
  if (!contact?.id) return "no contact";
  const has = (t) => (contact.tags || []).some((x) => same(x, t));
  if (tag === ON_WAY && (!has("ok service texts") || has("stopped") || has("no messages") || contact.dnd === true || contact.dndSettings?.SMS?.status === "active")) return "no texts";
  if (has(tag)) return "there";
  await ghl(env, "POST", `/contacts/${encodeURIComponent(contact.id)}/tags`, { tags: [tag] });
  return "tagged";
}

/** Leaves a note of what's still to pass on. Only the furthest stage is kept. */
export async function queueSync(store, change, env, job, { stage = "", photo = null, notDone = false } = {}, now = Date.now()) {
  const wantStage = stage && ghlOn(env), wantPhoto = photo && photosOn(env), wantTag = notDone && ghlOn(env);
  if (!wantStage && !wantPhoto && !wantTag) return false;
  await change(store, `sync/${job.ref}`, (x) => {
    const n = x || { ref: job.ref, photos: [] };
    n.job = { ref: job.ref, id: job.id, phone: job.phone, day: job.day, vehicles: job.vehicles };
    if (wantStage && STAGES.indexOf(stage) > STAGES.indexOf(n.stage || "")) { n.stage = stage; n.stageAt = now; }
    if (wantPhoto) n.photos.push({ ...photo, at: now });
    if (wantTag) n.notDoneAt = now;
    n.next = 0; delete n.emptyAt;
    return n;
  });
  return true;
}

/** One job's waiting work. What fails stays for the next run, further apart each time. */
export async function syncOne(store, change, env, ref, now = Date.now()) {
  const key = `sync/${ref}`;
  const x = await store.get(key, { type: "json" });
  if (!x || (x.next || 0) > now) return;
  let error = "", result = x.result || "";
  let stageDone = !x.stage;
  if (x.stage) {
    try { result = await moveCard(env, x.job, x.stage); stageDone = true; } catch (e) { error = String(e?.message || e); }
    if (now - x.stageAt > GIVE_UP_MS) stageDone = true;
  }
  let tagDone = !x.notDoneAt;
  if (x.notDoneAt) {
    try { await tagCustomer(env, x.job, NOT_DONE); tagDone = true; } catch (e) { error ||= String(e?.message || e); }
    if (now - x.notDoneAt > GIVE_UP_MS) tagDone = true;
  }
  const sent = new Set();
  for (const p of x.photos) {
    try {
      const img = await store.get(`photo/${ref}/${p.id}`, { type: "json" });
      if (img) await savePhoto(store, env, x.job, p, Buffer.from(img.data, "base64"));
      sent.add(p.id);
    } catch (e) {
      error ||= String(e?.message || e);
      if (now - p.at > GIVE_UP_MS) sent.add(p.id); else break;
    }
  }
  if (error) console.error("crew sync", error.slice(0, 200));
  await change(store, key, (y) => {
    const n = y || x;
    if (stageDone && n.stage === x.stage) n.stage = "";
    if (tagDone && n.notDoneAt === x.notDoneAt) delete n.notDoneAt;
    n.photos = n.photos.filter((p) => !sent.has(p.id));
    n.result = result; n.error = error.slice(0, 200);
    n.tries = error ? (n.tries || 0) + 1 : 0;
    n.next = error ? now + Math.min(6 * 3600_000, 2 ** n.tries * 60_000) : 0;
    // Kept empty for a day, not deleted here: something new could be added in between and go with it.
    if (!n.stage && !n.notDoneAt && !n.photos.length) { n.emptyAt = now; n.next = now + 366 * 86_400_000; }
    return n;
  });
}

/** How the owner's settings page says each one is doing. */
export async function syncState(store, readAll, env) {
  const waiting = (await readAll(store, "sync/")).map((x) => x.data);
  return {
    ghl: { on: ghlOn(env), waiting: waiting.filter((x) => x.stage || x.notDoneAt).length, error: waiting.find((x) => (x.stage || x.notDoneAt) && x.error)?.error || "" },
    photos: { on: photosOn(env), waiting: waiting.reduce((n, x) => n + x.photos.length, 0), error: waiting.find((x) => x.photos.length && x.error)?.error || "" },
  };
}
