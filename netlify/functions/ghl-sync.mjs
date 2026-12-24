/**
 * Every 5 minutes, published site only, like every schedule: sends GoHighLevel
 * whatever hasn't got through yet, finishes a moved job's second step, and
 * follows jobs moved or deleted on Google Calendar (_ghl.mjs). On a Deploy
 * Preview the team app's Business screen does the first two (crew.mjs).
 */
import { FEED_STORE, drain, follow, ghlOn } from "./_ghl.mjs";
import { gcalConfigured } from "./_gcal.mjs";
import { sendMail, ownerAddress } from "./_giftmail.mjs";
import { openStore } from "./_store.mjs";

const esc = (x) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** One email about something stuck for an hour. It is still being tried. */
export const tellOwner = (env) => async (x) => Boolean(env.RESEND_API_KEY) && (await sendMail(env.RESEND_API_KEY, env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>", ownerAddress(), {
  subject: `CHECK GOHIGHLEVEL, ${x.name}`,
  html: `<p>${x.kind === "job" ? "This booking is on the calendar, but its card" : "This request"} hasn't reached GoHighLevel yet (${esc(x.error)}). The website keeps trying for 3 days, so there is nothing to type in.</p><p>If it still isn't there tomorrow, check the token in Netlify and the pipeline names in GoHighLevel.</p>`,
})) === "ok";

export async function run(env = process.env, now = Date.now()) {
  if (!ghlOn(env)) return;
  const store = openStore(FEED_STORE, { live: true });
  if (gcalConfigured()) await follow(store, env, { now }).catch((e) => console.error("[ghl] follow", String(e?.message || e).slice(0, 120)));
  await drain(store, env, { now, tell: tellOwner(env) });
}

export default async () => { await run(); };
