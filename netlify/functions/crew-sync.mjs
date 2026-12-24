import { changeBlob, openStore } from "./_store.mjs";
import { settle, waiting } from "./_cards.mjs";
import { apiBase } from "./_paypal.mjs";
import { money, workDone } from "./_crew.mjs";
import { ghlOn, queueSync, syncOne } from "./_sync.mjs";
import { FEED_STORE } from "./_ghl.mjs";
import { photosOn } from "./_photostore.mjs";
import { sendAftercare } from "./_aftercare.mjs";

/**
 * Every 10 minutes, published site only, like every schedule: hears the end of
 * card and PayPal payments whose screen was closed (_cards.mjs), then tries again whatever
 * crew.mjs couldn't pass on to GoHighLevel or Google Drive (_sync.mjs).
 */
export async function run(env = process.env, now = Date.now()) {
  const store = openStore("crew", { live: true }), giftStore = openStore("gift-locks", { live: true });
  const stop = Date.now() + 20_000;
  for (const b of env.STRIPE_SECRET_KEY || apiBase(env) ? (await store.list({ prefix: "cards/" })).blobs : []) {
    if (Date.now() > stop) break;
    try {
      const had = await store.get(`job/${b.key.slice(6)}`, { type: "json" });
      if (!had) continue;
      const rec = await settle({ store, giftStore, env, rec: had, now });
      if (rec === had && !waiting(had)) await store.delete(b.key);
      if (rec.payments.length > had.payments.length && workDone(rec) && money(rec.job, rec).due === 0) await queueSync(store, changeBlob, env, { ...rec.job, id: rec.ref.slice(rec.ref.indexOf(":") + 1) }, { stage: "paid" }, now);
    } catch (e) { console.error("crew card", String(e?.message || e).slice(0, 120)); }
  }
  // Off unless AFTERCARE is on (_aftercare.mjs).
  await sendAftercare({ store, env, now, stop }).catch((e) => console.error("aftercare", String(e?.message || e).slice(0, 120)));
  if (!ghlOn(env) && !photosOn(env)) return 0;
  const feed = openStore(FEED_STORE, { live: true });
  let n = 0;
  for (const b of (await store.list({ prefix: "sync/" })).blobs) {
    if (Date.now() > stop) break;
    const x = await store.get(b.key, { type: "json" });
    if (x?.emptyAt) { if (now - x.emptyAt > 86_400_000) await store.delete(b.key); continue; }
    await syncOne(store, changeBlob, env, b.key.slice(5), now, feed);
    n++;
  }
  return n;
}

export default async () => { await run(); };
