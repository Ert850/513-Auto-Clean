import { AB_TESTS, decide, isHeld, keepClock, nextInQueue } from "./_pricing.mjs";
import { openStore } from "./_store.mjs";
import { AB_STORE, canRebuild, changeState, countAll, endTest, loadState, rebuild } from "./_ab.mjs";

/**
 * Once a night: has the running test got an answer? If so the winner is saved,
 * the next test starts and the site is rebuilt with both. Does nothing without
 * the build hook, so a winner is never announced that the page can't show.
 */
export async function run({ store, now = Date.now(), site = process.env.URL, env = process.env } = {}) {
  if (!canRebuild(env)) return "no build hook";
  let s = await loadState(store);
  const test = s.current && AB_TESTS.find((t) => t.id === s.current.id && t.status === "queued");
  if (s.current && !test) s = await changeState(store, (x) => ({ ...x, current: null, rev: x.rev + 1 })); // taken out of the file
  if (keepClock(AB_TESTS, s, now) !== s) s = await changeState(store, (x) => keepClock(AB_TESTS, x, now));
  if (test && !isHeld(AB_TESTS, s)) {
    const counts = await countAll(store, test);
    const verdict = decide(test, counts, s.current.startedAt, now);
    if (verdict) s = await endTest(store, test.id, verdict, counts, now);
  }
  if (!s.current) {
    const id = nextInQueue(AB_TESTS, s);
    if (id) s = await changeState(store, (x) => (x.current ? x : { ...x, current: { id, startedAt: now }, rev: x.rev + 1 }));
  }
  // Does the site show what the state says? Also catches a build that failed last night.
  const live = await fetch(`${site}/js/config.js?ab=${now}`).then((r) => (r.ok ? r.text() : ""), () => "");
  const shown = Number(/AC_EXPERIMENTS_REV\s*=\s*(\d+)/.exec(live)?.[1] ?? -1);
  const out = shown === s.rev ? "nothing to change" : (await rebuild("website test", env)) ? "rebuilding" : "rebuild failed";
  // Finished tests keep their totals; the single entries go. Last, so a slow night can't skip the rebuild.
  for (const id of [...Object.keys(s.done), ...AB_TESTS.filter((t) => t.status === "ended").map((t) => t.id)]) {
    const { blobs } = await store.list({ prefix: `e/${id}/` });
    for (let i = 0; i < Math.min(blobs.length, 1000); i += 50) await Promise.all(blobs.slice(i, i + 50).map((b) => store.delete(b.key)));
  }
  return out;
}

export default async () => {
  const out = await run({ store: openStore(AB_STORE, { live: true }) });
  console.log("ab-nightly", out);
  return new Response(out);
};
