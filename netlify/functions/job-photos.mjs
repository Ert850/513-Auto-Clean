/**
 * The private page behind the after-job email (_aftercare.mjs): one job's
 * before and after photos, only with a signed link that hasn't expired. A
 * link opens its own job and no other, and damage photos are never shown.
 */
import { aftercareOn, checkLink, sharable } from "./_aftercare.mjs";
import { asRequest, openStore } from "./_store.mjs";
import { limited } from "./_ratelimit.mjs";

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const page = (status, inner) => ({
  statusCode: status,
  headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" },
  body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your photos | 513 Auto Clean</title><style>body{margin:0 auto;max-width:640px;padding:20px;font:16px/1.5 -apple-system,'Segoe UI',Arial,sans-serif;color:#14171d}h1{font-size:24px}h2{font-size:18px;margin:24px 0 8px}img{display:block;width:100%;height:auto;border-radius:10px;margin:0 0 12px}</style></head><body>${inner}</body></html>`,
});

export async function handle(event) {
  const env = process.env;
  const gone = () => page(404, "<h1>This link doesn't work</h1><p>Text or call us and we'll send your photos.</p>");
  if (!aftercareOn(env)) return gone();
  if (event.httpMethod !== "GET") return { statusCode: 405, headers: HEADERS, body: "" };
  if (limited(event, "job-photos", 200)) return { statusCode: 429, headers: HEADERS, body: "" };
  const q = event.queryStringParameters || {};
  const ok = checkLink(q, env.AFTERCARE_SECRET);
  if (ok === "expired") return page(410, "<h1>This link has expired</h1><p>Text or call us and we'll send your photos again.</p>");
  if (ok !== "ok") return gone();
  const store = openStore("crew", { live: event.live });
  const photos = sharable(await store.get(`job/${q.j}`, { type: "json" }));
  if (q.p) {
    const img = photos.some((x) => x.id === q.p) ? await store.get(`photo/${q.j}/${q.p}`, { type: "json" }) : null;
    return img ? { statusCode: 200, headers: { ...HEADERS, "Content-Type": "image/jpeg" }, body: Buffer.from(img.data, "base64") } : gone();
  }
  const base = new URLSearchParams({ j: q.j, x: q.x, s: q.s });
  const block = (kind, title) => {
    const list = photos.filter((x) => x.kind === kind);
    return list.length ? `<h2>${title}</h2>${list.map((x, i) => `<img loading="lazy" alt="${title} photo ${i + 1}" src="?${base}&amp;p=${encodeURIComponent(x.id)}">`).join("")}` : "";
  };
  return page(200, `<h1>Your photos</h1>${block("after", "After")}${block("before", "Before")}${photos.length ? "" : "<p>No photos yet.</p>"}`);
}

export default asRequest(handle);
