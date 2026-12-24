/**
 * What the working day passes on to other places (docs/DETAILER-APP.md):
 *
 *   GoHighLevel   the job's card in the "Website bookings" pipeline moves to
 *                 In Progress, Completed and Paid. Completed is what starts
 *                 the review request and the 10-week rebooking there. "Can't
 *                 finish" and "On my way" add a tag to the customer there, and
 *                 "Customer cancelled" moves the card to Cancelled. Who may be
 *                 sent at all, and the card's own record: _ghl.mjs.
 *   Google Drive  a copy of each before and after photo. Damage photos stay
 *                 in the app.
 *
 * Each is off until its Netlify settings exist. Nothing here can hold up or
 * fail a detailer's tap: a job is written to `sync/<ref>` first, tried after
 * the answer has gone out, and tried again by crew-sync.mjs until it works or
 * three days pass. This code never messages a customer.
 */
import { savePhoto, photosOn } from "./_photostore.mjs";
import { GHL_PIPELINE, STAGES, allowed, client, ghlOn, hasTag, noTexts, same } from "./_ghl.mjs";

export const PIPELINE = GHL_PIPELINE;
export { ghlOn };
const GIVE_UP_MS = 3 * 86_400_000;
/** Past this, "sorry we missed you" would come out of nowhere: the owner gets a task instead. */
export const SORRY_MS = 12 * 3_600_000;

/** The one card this job can be, or null. It never guesses between two. */
export function pickCard(cards, stageName, job) {
  const live = cards.filter((c) => !same(stageName(c.pipelineStageId), "cancelled"));
  const named = live.filter((c) => JSON.stringify([c.name, c.customFields || []]).includes(job.id || "\0"));
  if (named.length === 1) return named[0];
  const unpaid = live.filter((c) => !same(stageName(c.pipelineStageId), "paid"));
  return unpaid.length === 1 ? unpaid[0] : null;
}

/** Moves the card forward through each stage it hasn't had, never back. "moved", "there", or why not. `feed`: the store with the bookings' own cards. */
export async function moveCard(env, job, want, feed) {
  if (!job.phone) return "no phone";
  if (!allowed(env, job)) return "not on the test list";
  const gh = client(env);
  const own = await feed?.get(`job/${job.id}`, { type: "json" });
  if (own?.gone) return "cancelled";
  // The booking itself hasn't got through yet: this waits its turn.
  if (own && !own.made && !own.dead) throw new Error("the card isn't made yet");
  const pipe = await gh.pipeline(PIPELINE);
  if (!pipe) throw new Error(`no pipeline named ${PIPELINE}`);
  const nameOf = (id) => String(pipe.stages.find((s) => s.id === id)?.name || "").trim().toLowerCase();
  let card;
  if (own?.made) card = await gh.card(own.cardId);
  else {
    const contact = await gh.find({ phone: job.phone });
    if (!contact) return "no contact";
    if (!allowed(env, { phone: job.phone, email: contact.email })) return "not on the test list";
    const cards = await gh.cards(pipe.id, contact.id);
    card = pickCard(cards, nameOf, job);
    if (!card) return cards.length ? "not sure which card" : "no card";
  }
  const now = nameOf(card.pipelineStageId);
  if (now === "cancelled") return "cancelled";
  let at = STAGES.indexOf(now);
  if (want === "cancelled" && at >= STAGES.indexOf("completed")) return "already done";
  let moved = false;
  // Completed is never skipped on the way to Paid: it starts the review request.
  for (const next of want === "paid" ? ["completed", "paid"] : [want]) {
    if (next !== "cancelled" && at >= STAGES.indexOf(next)) continue;
    const s = pipe.stages.find((x) => same(x.name, next));
    if (!s) throw new Error(`no stage named ${next}`);
    await gh.setCard(own?.made ? own.cardId : card.id, { pipelineId: pipe.id, pipelineStageId: s.id });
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
/** What was picked under "Can't finish" and texts the customer by itself. "We didn't make it" is not here: its text offers money off, so only the owner sends it (_ownertexts.mjs). Anything else is a task for the owner. */
export const CANT = { not_home: "missed, not home" };
export async function tagCustomer(env, job, tag) {
  if (!job.phone) return "no phone";
  if (!allowed(env, job)) return "not on the test list";
  const gh = client(env), contact = await gh.find({ phone: job.phone });
  if (!contact) return "no contact";
  if (!allowed(env, { phone: job.phone, email: contact.email })) return "not on the test list";
  if (tag === ON_WAY && (!hasTag(contact, "ok service texts") || noTexts(contact))) return "no texts";
  if (hasTag(contact, tag)) return "there";
  await gh.addTags(contact.id, [tag]);
  return "tagged";
}

/** Leaves a note of what's still to pass on. Only the furthest stage is kept. `tag`: which "couldn't do it" tag, for `notDone`. */
export async function queueSync(store, change, env, job, { stage = "", photo = null, notDone = false, tag = NOT_DONE } = {}, now = Date.now()) {
  const wantStage = stage && ghlOn(env), wantPhoto = photo && photosOn(env), wantTag = notDone && ghlOn(env);
  if (!wantStage && !wantPhoto && !wantTag) return false;
  await change(store, `sync/${job.ref}`, (x) => {
    const n = x || { ref: job.ref, photos: [] };
    n.job = { ref: job.ref, id: job.id, phone: job.phone, day: job.day, vehicles: job.vehicles };
    if (wantStage && n.stage !== "cancelled" && (stage === "cancelled" || STAGES.indexOf(stage) > STAGES.indexOf(n.stage || ""))) { n.stage = stage; n.stageAt = now; }
    if (wantPhoto) n.photos.push({ ...photo, at: now });
    if (wantTag) { n.notDoneAt = now; n.tag = tag; }
    n.next = 0; delete n.emptyAt;
    return n;
  });
  return true;
}

/** One job's waiting work. What fails stays for the next run, further apart each time. */
export async function syncOne(store, change, env, ref, now = Date.now(), feed = null) {
  const key = `sync/${ref}`;
  const x = await store.get(key, { type: "json" });
  if (!x || (x.next || 0) > now) return;
  let error = "", result = x.result || "";
  let stageDone = !x.stage;
  if (x.stage) {
    try { result = await moveCard(env, x.job, x.stage, feed); stageDone = true; } catch (e) { error = String(e?.message || e); }
    if (now - x.stageAt > GIVE_UP_MS) stageDone = true;
  }
  let tagDone = !x.notDoneAt;
  if (x.notDoneAt) {
    try {
      // The booking hasn't got through yet, so the customer may not be there to tag.
      const own = await feed?.get(`job/${x.job.id}`, { type: "json" });
      if (own && !own.made && !own.dead && !own.gone) throw new Error("the card isn't made yet");
      await tagCustomer(env, x.job, now - x.notDoneAt > SORRY_MS ? NOT_DONE : x.tag || NOT_DONE);
      tagDone = true;
    } catch (e) { error ||= String(e?.message || e); }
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
