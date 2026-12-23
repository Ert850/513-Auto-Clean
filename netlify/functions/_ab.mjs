import { AB_AUTO, AB_TESTS, EMPTY_AB, isHeld, nextInQueue, resolveTests } from "./_pricing.mjs";
import { changeBlob } from "./_store.mjs";

/**
 * Where the website tests are, and their counts (docs/AB-TESTING.md).
 * One small entry per event, so two visitors at once can't lose each other's.
 * An entry holds the test, the version, what happened and the day. Never who.
 */
export const AB_STORE = "ab-tests";
const STATE = "state";
export const KINDS = ["see", "click", "lead"];

export const loadState = async (store) => ({ ...EMPTY_AB, ...((await store.get(STATE, { type: "json" })) || {}) });
export const changeState = (store, fn) => changeBlob(store, STATE, (s) => {
  const now = { ...EMPTY_AB, ...(s || {}) };
  return fn(now) || now;
});

/** What the page is meant to be running now: { id: [versions] }. */
export function runningNow(state, preview, tests = AB_TESTS) {
  return new Map(resolveTests(tests, state, preview).filter((t) => t.status === "running").map((t) => [t.id, Object.keys(t.versions)]));
}

/**
 * Anyone can post to a public counter, so each version stops counting a thing
 * at DAY_CAP a day. That is far above our traffic, and keeps a flood from
 * filling the store until the nightly check can't read it.
 */
export const DAY_CAP = 300;
export async function addEvent(store, id, version, kind, now = Date.now()) {
  const day = `e/${id}/${version}/${kind}/${new Date(now).toISOString().slice(0, 10)}-`;
  if ((await store.list({ prefix: day })).blobs.length >= DAY_CAP) return;
  await store.set(day + crypto.randomUUID(), "1");
}

export async function countAll(store, test) {
  const out = Object.fromEntries(Object.keys(test.versions).map((v) => [v, { see: 0, click: 0, lead: 0 }]));
  const { blobs } = await store.list({ prefix: `e/${test.id}/` });
  for (const { key } of blobs) {
    const [, , v, kind] = key.split("/");
    if (out[v] && kind in out[v]) out[v][kind]++;
  }
  return out;
}

/** The winner is saved, and the next test starts, in one write. */
export function endTest(store, id, verdict, counts, now) {
  return changeState(store, (s) => {
    if (s.current?.id !== id) return s; // someone else ended it first
    const done = { ...s.done, [id]: { ...verdict, counts, startedAt: s.current.startedAt, endedAt: now } };
    const next = nextInQueue(AB_TESTS, { ...s, done });
    return { ...s, done, current: next ? { id: next, startedAt: now } : null, rev: s.rev + 1 };
  });
}

/**
 * The page's own HTML and config carry the winner, so a change needs a fresh
 * build. Uses the build hook the gift card sale already has (GIFT_REBUILD_HOOK).
 */
export const canRebuild = (env = process.env) => /^https:\/\/api\.netlify\.com\/build_hooks\/[A-Za-z0-9]+$/.test(env.GIFT_REBUILD_HOOK || "");
export async function rebuild(why, env = process.env) {
  if (!canRebuild(env)) return false;
  const r = await fetch(`${env.GIFT_REBUILD_HOOK}?trigger_title=${encodeURIComponent(why)}`, { method: "POST" });
  return r.ok;
}

/** For the owner's screen: every test in the file, in the order they run. */
export async function abView(store, { preview, env = process.env } = {}) {
  const state = await loadState(store);
  const on = runningNow(state, preview);
  const tests = await Promise.all(AB_TESTS.filter((t) => t.status !== "off").map(async (t) => {
    const done = state.done[t.id];
    const held = state.current?.id === t.id && isHeld(AB_TESTS, state);
    const live = on.has(t.id) || held;
    return {
      id: t.id, name: t.name, labels: t.labels || {}, versions: Object.keys(t.versions), byHand: t.status !== "queued", held,
      status: done || t.status === "ended" ? "done" : live ? "on" : "next",
      winner: done?.winner || t.winner || "", why: done?.why || "",
      startedAt: done?.startedAt || (live && state.current?.id === t.id ? state.current.startedAt : 0), endedAt: done?.endedAt || 0,
      counts: done?.counts || (live ? await countAll(store, t) : null),
    };
  }));
  return { tests, paused: state.paused, ready: canRebuild(env), rules: AB_AUTO };
}
