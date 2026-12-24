/**
 * After a finished job: one email to that customer with a private link to the
 * before and after photos the detailer took in the team app, and the car care
 * guide attached (Elijah, December 22, 2026). Damage photos are never sent.
 *
 * OFF unless AFTERCARE is exactly "on", with AFTERCARE_SECRET (32 characters
 * or more) and RESEND_API_KEY. Off, nothing is even queued, so switching it on
 * later never emails customers of old jobs.
 *
 * crew.mjs queues a job once it is marked done; crew-sync.mjs sends it two
 * hours later, so late photo uploads are in. One record per job, kept for
 * good in the `crew` store (`aftercare/<ref>`) and claimed before sending:
 * it is tried once, so a customer can never get it twice.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { bookedCalendarId, gcalRequest } from "./_gcal.mjs";
import { businessPhone, greetingName, parseDetailers } from "./_pricing.mjs";
import { siteUrl } from "./_giftcards.mjs";
import { sendMail } from "./_giftmail.mjs";
import { CARE_GUIDE_NAME, CARE_GUIDE_PDF } from "./_careguide.mjs";

export const DELAY_MS = 2 * 3600_000;
export const LINK_DAYS = 30;
const FRESH_MS = 86_400_000;

export const aftercareOn = (env = process.env) => env.AFTERCARE === "on" && String(env.AFTERCARE_SECRET || "").length >= 32 && Boolean(env.RESEND_API_KEY);

const signature = (secret, ref, exp) => createHmac("sha256", secret).update(`photos|${ref}|${exp}`).digest("base64url");

/** A link that opens one job's photos until `exp` (ms), and nothing else. */
export function photosLink(site, ref, exp, secret) {
  return `${site}/.netlify/functions/job-photos?${new URLSearchParams({ j: ref, x: String(exp), s: signature(secret, ref, exp) })}`;
}

/** "ok", "expired" or "bad". */
export function checkLink({ j = "", x = "", s = "" } = {}, secret, now = Date.now()) {
  const want = Buffer.from(signature(secret, j, x)), got = Buffer.from(String(s));
  if (!j || got.length !== want.length || !timingSafeEqual(got, want)) return "bad";
  return Number(x) > now ? "ok" : "expired";
}

export const sharable = (rec) => (rec?.photos || []).filter((p) => p.kind === "before" || p.kind === "after");

/** Queues a finished job, once. A job finished more than a day ago is left alone (a late payment is not news). */
export async function queueAftercare(store, env, job, rec, now = Date.now()) {
  if (!aftercareOn(env)) return false;
  const doneAt = Math.max(0, rec?.closedAt || 0, ...Object.values(rec?.parts || {}).map((p) => p.closedAt || 0));
  if (!doneAt || now - doneAt > FRESH_MS) return false;
  const ref = job.root || job.ref;
  const r = await store.setJSON(`aftercare/${ref}`, { ref, cal: job.cal, state: "waiting", due: now + DELAY_MS }, { onlyIfNew: true });
  return r?.modified !== false;
}

/** Name and email from the booking's own "WHO" line. Never guessed from anything else on the event. */
export function customerOnEvent(ev) {
  const d = String(ev?.description || "").replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n").replace(/<\/?[a-z][^>@]*>/gi, "");
  const who = d.match(/^WHO {2}(.+)$/m)?.[1] || "";
  const email = who.match(/[^\s<>"()]+@[^\s<>"()]+\.[a-z]{2,}/i)?.[0] || "";
  const name = who.replace(email, "").replace(/(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]?\d{3}[-. ]?\d{4}/, "").trim();
  return { email, name };
}

export const calendarOf = (env, cal) => (cal === "owner" ? bookedCalendarId() : parseDetailers(env.DETAILERS).crew.find((d) => d.id === cal)?.bookingsCalendarId);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function aftercareMail({ name, link }) {
  const p = (words) => `<p style="margin:0 0 14px">${words}</p>`;
  const hi = greetingName(name), phone = businessPhone();
  return {
    subject: link ? "Photos from your detail" : "Your car care guide",
    html: `<div style="max-width:560px;margin:0 auto;font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#14171d;padding:16px">
${p(hi ? `Hi ${esc(hi)},` : "Hi,")}
${p("Thanks again for trusting 513 Auto Clean with your vehicle.")}
${link ? `${p("Here are the photos we took of your vehicle.")}
<p style="margin:20px 0"><a href="${esc(link)}" style="display:inline-block;background:#c41414;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700">See your photos</a></p>
${p(`This private link stops working after ${LINK_DAYS} days, so save any photos you want to keep.`)}` : ""}
${p("Our car care guide is attached, to help keep it clean between details.")}
${p("Elijah, 513 Auto Clean")}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e2e4df;font-size:13px;color:#5a6069">Questions? Reply, or text or call <a href="sms:${phone.e164}" style="color:#c41414">${phone.display}</a>.</p>
</div>`,
    attachments: [{ filename: CARE_GUIDE_NAME, content: CARE_GUIDE_PDF }],
  };
}

/** Sends everything that's due. Returns how many went. */
export async function sendAftercare({ store, env, now = Date.now(), stop = Date.now() + 10_000, send = sendMail }) {
  if (!aftercareOn(env)) return 0;
  let sent = 0;
  for (const b of (await store.list({ prefix: "aftercare/" })).blobs) {
    if (Date.now() > stop) break;
    const had = await store.getWithMetadata(b.key, { type: "json" });
    const x = had?.data;
    if (x?.state !== "waiting" || x.due > now) continue;
    const put = (state, o) => store.setJSON(b.key, { ...x, state, at: now }, o);
    try {
      const rec = await store.get(`job/${x.ref}`, { type: "json" });
      if (!rec) continue;
      const calendarId = calendarOf(env, x.cal);
      const ev = calendarId ? await gcalRequest("GET", calendarId, `/${encodeURIComponent(x.ref.slice(x.ref.indexOf(":") + 1))}`, { signal: AbortSignal.timeout(7000) }) : null;
      const who = ev?.ok ? customerOnEvent(ev.data) : null;
      if (!who?.email) {
        // A calendar that can't be read is tried again for three days. No address on the booking is final.
        if (who || !calendarId || now - x.due > 3 * FRESH_MS) await put(who ? "no email" : "no booking", { onlyIfMatch: had.etag });
        continue;
      }
      // Claimed before sending: whoever loses this write sends nothing.
      if ((await put("sending", { onlyIfMatch: had.etag }))?.modified === false) continue;
      const link = sharable(rec).length ? photosLink(siteUrl(env), x.ref, now + LINK_DAYS * FRESH_MS, env.AFTERCARE_SECRET) : "";
      const result = await send(env.RESEND_API_KEY, env.RESEND_FROM || "513 Auto Clean <onboarding@resend.dev>", who.email, aftercareMail({ name: who.name, link }));
      await put(result === "ok" ? "sent" : "failed");
      if (result === "ok") sent++;
      else console.error("aftercare not sent", result);
    } catch (e) { console.error("aftercare", String(e?.message || e).replace(/\S+@\S+/g, "<email>").slice(0, 200)); }
  }
  return sent;
}
