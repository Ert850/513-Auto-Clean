/**
 * The after-job email and its private photo page (netlify/functions/
 * _aftercare.mjs, job-photos.mjs). Stand-ins for the store, calendar and mail:
 * nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error: plain ESM Netlify function, no types
import { DELAY_MS, LINK_DAYS, checkLink, photosLink, queueAftercare, sendAftercare } from "../../netlify/functions/_aftercare.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { handle } from "../../netlify/functions/job-photos.mjs";
// @ts-expect-error: plain ESM Netlify function, no types
import { resetRateLimits } from "../../netlify/functions/_ratelimit.mjs";
import { fakeGoogle } from "./fake-gcal.js";

const blob = new Map<string, { v: string; etag: string }>();
let tick = 0;
const store = {
  get: async (k: string) => (blob.has(k) ? JSON.parse(blob.get(k)!.v) : null),
  getWithMetadata: async (k: string) => (blob.has(k) ? { data: JSON.parse(blob.get(k)!.v), etag: blob.get(k)!.etag } : null),
  setJSON: async (k: string, v: unknown, o: any = {}) => {
    const have = blob.get(k);
    if (o.onlyIfNew && have) return { modified: false };
    if (o.onlyIfMatch && have?.etag !== o.onlyIfMatch) return { modified: false };
    blob.set(k, { v: JSON.stringify(v), etag: `e${++tick}` });
    return { modified: true };
  },
  list: async ({ prefix }: { prefix: string }) => ({ blobs: [...blob.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
};
vi.mock("@netlify/blobs", () => ({ connectLambda: () => {}, getStore: () => store }));

const SECRET = "s".repeat(40), CAL = "owner-jobs@group.calendar.google.com";
const ON = { AFTERCARE: "on", AFTERCARE_SECRET: SECRET, RESEND_API_KEY: "re_fake", URL: "https://513autoclean.com" };
const NOW = Date.parse("2027-01-12T20:00:00Z");
const ADA = "owner:adajob", BEA = "owner:beajob";
const JPG = Buffer.from([0xff, 0xd8, 1, 2, 3]).toString("base64");
const saved = { ...process.env };
let g: ReturnType<typeof fakeGoogle>;
let mails: any[];
const send = async (_k: string, _f: string, to: string, mail: any) => { mails.push({ to, ...mail }); return "ok"; };
const run = (at: number, env: Record<string, string> = process.env as any) => sendAftercare({ store, env, now: at, stop: Date.now() + 10_000, send });
const open = (url: string, more: Record<string, string> = {}) => handle({ httpMethod: "GET", headers: {}, live: true, queryStringParameters: { ...Object.fromEntries(new URL(url).searchParams), ...more } });

async function finished(ref: string, photos = [{ id: `${ref.slice(6, 9)}1`, kind: "after" }]) {
  const rec = { ref, photos, payments: [], status: "closed", outcome: "done", closedAt: NOW };
  await store.setJSON(`job/${ref}`, rec);
  for (const p of photos) await store.setJSON(`photo/${ref}/${p.id}`, { data: JPG });
  return rec;
}
const queue = (ref: string, rec: any, now = NOW) => queueAftercare(store, process.env, { ref, cal: "owner" }, rec, now);
const linkIn = (m: any) => /href="(https:[^"]+job-photos[^"]+)"/.exec(m.html)![1]!.replace(/&amp;/g, "&");

beforeEach(() => {
  blob.clear(); mails = []; resetRateLimits();
  vi.useFakeTimers({ now: NOW + DELAY_MS, toFake: ["Date"] });
  Object.assign(process.env, ON, { GOOGLE_OAUTH_CLIENT_ID: "a", GOOGLE_OAUTH_CLIENT_SECRET: "b", GOOGLE_OAUTH_REFRESH_TOKEN: "c", GOOGLE_BOOKED_CALENDAR_ID: CAL });
  g = fakeGoogle();
  g.cal(CAL, "513 Auto Clean");
  g.install();
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: any, init?: any) => {
    const id = String(url).match(/\/events\/(adajob|beajob)/)?.[1];
    if (!id) return real(url, init);
    const who = id === "adajob" ? "Ada Test  (513) 555-0101  ada@example.com" : "Bea Test  (513) 555-0102  bea@example.com";
    return new Response(JSON.stringify({ id, description: `WHO  ${who}\nWHERE  1 Sample St` }));
  });
});
afterEach(() => {
  g.restore(); vi.useRealTimers(); vi.unstubAllGlobals();
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

describe("after a job: photos and the care guide", () => {
  it("is off by default: nothing queued, nothing sent, no page", async () => {
    const rec = await finished(ADA);
    for (const env of [{ AFTERCARE: "" }, { AFTERCARE: "true" }, { AFTERCARE_SECRET: "short" }]) {
      Object.assign(process.env, ON, env);
      expect(await queue(ADA, rec)).toBe(false);
      expect(await run(NOW + DELAY_MS)).toBe(0);
      expect((await open(photosLink(ON.URL, ADA, NOW + 9e9, SECRET))).statusCode).toBe(404);
    }
    expect(mails).toEqual([]);
  });

  it("only after the job is marked done, and only after the wait", async () => {
    expect(await queue(ADA, { ref: ADA, photos: [], status: "open" })).toBe(false);
    const rec = await finished(ADA);
    expect(await queue(ADA, rec, NOW + 3 * 86_400_000), "a late payment on an old job").toBe(false);
    expect(await queue(ADA, rec)).toBe(true);
    expect(await run(NOW + DELAY_MS - 1000)).toBe(0);
    expect(await run(NOW + DELAY_MS)).toBe(1);
    expect(mails[0].to).toBe("ada@example.com");
    expect(mails[0].attachments[0].filename).toBe("513-car-care-guide.pdf");
    expect(Buffer.from(mails[0].attachments[0].content, "base64").subarray(0, 4).toString()).toBe("%PDF");
    expect(mails[0].html).not.toMatch(/[\u2013\u2014]/);
  });

  it("never sends twice: two runs at once, later runs, and the job queued again", async () => {
    const rec = await finished(ADA);
    await queue(ADA, rec);
    expect((await Promise.all([run(NOW + DELAY_MS), run(NOW + DELAY_MS)])).reduce((a, b) => a + b)).toBe(1);
    expect(await queue(ADA, rec)).toBe(false);
    await run(NOW + 86_400_000);
    expect(mails).toHaveLength(1);
  });

  it("a send that fails is not tried again", async () => {
    await queue(ADA, await finished(ADA));
    let tries = 0;
    const bad = async () => { tries++; return "busy"; };
    for (let i = 0; i < 2; i++) await sendAftercare({ store, env: process.env, now: NOW + DELAY_MS, send: bad });
    expect(tries).toBe(1);
  });

  it("opens that customer's photos and no one else's", async () => {
    await queue(ADA, await finished(ADA, [{ id: "ada1", kind: "after" }, { id: "adahurt", kind: "damage" }]));
    await finished(BEA);
    await run(NOW + DELAY_MS);
    const link = linkIn(mails[0]);
    const page = await open(link);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("p=ada1");
    expect(page.body).not.toContain("adahurt");
    const img = await open(link, { p: "ada1" });
    expect([img.statusCode, img.headers["Content-Type"]]).toEqual([200, "image/jpeg"]);
    // Another customer's job with this link, another job's photo, and a damage photo.
    expect((await open(link, { j: BEA })).statusCode).toBe(404);
    expect((await open(link, { p: "bea1" })).statusCode).toBe(404);
    expect((await open(link, { p: "adahurt" })).statusCode).toBe(404);
    expect((await open(link, { s: "x".repeat(43) })).statusCode).toBe(404);
  });

  it("an expired link fails, and its date can't be moved", async () => {
    await queue(ADA, await finished(ADA));
    await run(NOW + DELAY_MS);
    const link = linkIn(mails[0]);
    vi.setSystemTime(NOW + DELAY_MS + LINK_DAYS * 86_400_000 + 1000);
    expect((await open(link)).statusCode).toBe(410);
    expect((await open(link, { p: "ada1" })).statusCode).toBe(410);
    expect((await open(link, { x: String(Date.now() + 1e9) })).statusCode).toBe(404);
    expect(checkLink(Object.fromEntries(new URL(link).searchParams), "another secret".repeat(4))).toBe("bad");
  });

  it("with no photos, the guide still goes, with no link", async () => {
    await queue(ADA, await finished(ADA, []));
    await run(NOW + DELAY_MS);
    expect(mails[0].subject).toBe("Your car care guide");
    expect(mails[0].html).not.toContain("job-photos");
  });
});
