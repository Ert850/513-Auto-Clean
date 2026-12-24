/**
 * Which PayPal, and the way in. Shared by the booking page's orders
 * (paypal-order.mjs) and the team app's codes (_crewpay.mjs).
 *
 * NAMED, NEVER ASSUMED (review, November 23, P6).
 *
 * Anything but PAYPAL_ENV=live used to mean the sandbox, so live keys with the
 * variable forgotten talked to the sandbox, and the only sign was a PayPal
 * button that never worked. Now it must say "live" or "sandbox", or nothing
 * runs and the log says why.
 */
const API_BASE = {
  live: "https://api-m.paypal.com",
  sandbox: "https://api-m.sandbox.paypal.com",
};

export function apiBase(env = process.env) {
  return Object.hasOwn(API_BASE, env.PAYPAL_ENV ?? "") ? API_BASE[env.PAYPAL_ENV] : null;
}

export async function token(env = process.env, signal = undefined) {
  const id = env.PAYPAL_CLIENT_ID;
  const secret = env.PAYPAL_CLIENT_SECRET;
  if (!id || !secret) return null;
  if (!apiBase(env)) throw new Error("PAYPAL_ENV must be live or sandbox, to match the client id");

  const res = await fetch(`${apiBase(env)}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal,
  });
  if (res.status === 401) {
    // Live keys against the sandbox, or the other way round, land here.
    throw new Error(`PayPal auth 401: check PAYPAL_ENV (${env.PAYPAL_ENV}) matches the client id and secret`);
  }
  if (!res.ok) throw new Error(`PayPal auth ${res.status}`);
  return (await res.json()).access_token;
}
