/**
 * Netlify Blobs for these functions: which store, and how each function
 * format reaches it. docs.netlify.com/build/data-and-storage/netlify-blobs
 *
 * Two traps, both of which broke the first version of the unfinished-booking
 * email with every test green (review, December 21):
 *  - A function exporting `handler` gets no Blobs settings until
 *    connectLambda(event) is called, and even then can't do strong reads.
 *  - One exporting `default` gets both, but only if it does NOT also export
 *    `handler` (Netlify then treats it as the old format).
 *
 * getStore is one store for the whole site, previews included, so every store
 * here has a separate preview copy: a preview never touches the live queue.
 */
import { connectLambda, getStore } from "@netlify/blobs";
import { requestHost } from "./_giftcards.mjs";

const bare = (host) => host.replace(/^www\./, "");

/** True on the site's own domain. Previews, branch deploys and anything unknown are not live. */
export function isLiveHost(host, env = process.env) {
  return bare(String(host || "")) === bare(new URL(env.URL || "https://513autoclean.com").host);
}

/** Any address Netlify gives a build of this site that isn't its own domain, Deploy Previews first. */
const TEST_HOST = /--513-auto-clean\.netlify\.app$/;
export const isTestHost = (event) => TEST_HOST.test(requestHost(event));

/**
 * The settings as this request may use them. On a test copy of the site, a
 * live key left in by mistake counts as no key, and "everyone" in the
 * GoHighLevel feed counts as the test list, so a test can't charge or text a
 * real customer. On the site's own domain nothing changes.
 */
export function siteEnv(event, env = process.env) {
  if (!isTestHost(event)) return env;
  const e = { ...env };
  if (/^(sk|rk)_live_/.test(e.STRIPE_SECRET_KEY || "")) delete e.STRIPE_SECRET_KEY;
  if (e.PAYPAL_ENV === "live") for (const k of ["PAYPAL_ENV", "PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET"]) delete e[k];
  if (e.GHL_FEED === "on") e.GHL_FEED = "test";
  return e;
}

const named = (name, live) => (live ? name : `${name}-preview`);

/**
 * Read, change, write, and start again if someone else wrote in between, so
 * two taps or two phones can't lose each other's change. `fn` may run more
 * than once.
 */
export async function changeBlob(store, key, fn) {
  for (let i = 0; i < 8; i++) {
    const have = await store.getWithMetadata(key, { type: "json" });
    const next = await fn(have ? have.data : null);
    const r = await store.setJSON(key, next, have ? { onlyIfMatch: have.etag } : { onlyIfNew: true });
    if (r?.modified !== false) return next;
  }
  throw Object.assign(new Error("too many writes at once"), { code: "busy" });
}

/** For a function with a default export (asRequest, or a schedule). Reads see the latest write. */
export function openStore(name, { live }) {
  return getStore({ name: named(name, live), consistency: "strong" });
}

/**
 * For a function that still exports `handler`. Reads of a changed or deleted
 * key can be up to 60 seconds old, so callers here only write.
 */
export function lambdaStore(name, event) {
  connectLambda(event);
  return getStore({ name: named(name, isLiveHost(requestHost(event))) });
}

/**
 * A default export around a function written for the old event shape, so its
 * code and tests stay as they are. The event also says whether this is the
 * live site.
 */
export function asRequest(handle) {
  return async (req, context = {}) => {
    const url = new URL(req.url);
    const host = req.headers.get("host") || url.host;
    const deploy = context.deploy?.context;
    const r = await handle({
      httpMethod: req.method,
      headers: { ...Object.fromEntries(req.headers), host, ...(context.ip ? { "x-nf-client-connection-ip": context.ip } : {}) },
      queryStringParameters: Object.fromEntries(url.searchParams),
      body: req.method === "GET" || req.method === "HEAD" ? null : await req.text(),
      live: isLiveHost(host) && (!deploy || deploy === "production"),
      // Work that may finish after the answer has gone out.
      after: (promise) => (context.waitUntil ? context.waitUntil(promise) : promise),
      // Work that carries on after the reply has gone (docs.netlify.com/build/functions/api).
      waitUntil: context.waitUntil?.bind(context),
    });
    return new Response(r.body || null, { status: r.statusCode, headers: r.headers });
  };
}
