import { changeBlob } from "./crew.mjs";
import { openStore } from "./_store.mjs";
import { ghlOn, syncOne } from "./_sync.mjs";
import { photosOn } from "./_photostore.mjs";

/**
 * Tries again whatever crew.mjs couldn't pass on to GoHighLevel or Google
 * Drive (_sync.mjs). Every 10 minutes, published site only, like every
 * schedule. Does nothing while neither is set up.
 */
export async function run(env = process.env, now = Date.now()) {
  if (!ghlOn(env) && !photosOn(env)) return 0;
  const store = openStore("crew", { live: true });
  const { blobs } = await store.list({ prefix: "sync/" });
  const stop = Date.now() + 20_000;
  let n = 0;
  for (const b of blobs) {
    if (Date.now() > stop) break;
    await syncOne(store, changeBlob, env, b.key.slice(5), now);
    n++;
  }
  return n;
}

export default async () => { await run(); };
