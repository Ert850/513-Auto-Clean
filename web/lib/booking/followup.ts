/**
 * What may go into the unfinished-booking email, and its settings
 * (config/followup.json). No network here: netlify/functions/_followup.mjs
 * queues and sends.
 *
 * Anyone can post any name, address and cart to cart-capture, and the email
 * goes to that address. So nothing typed is ever passed on: the greeting is
 * one plain word or nothing, and the link is rebuilt here from ids the
 * catalog knows (review, December 21: a typed "name" and "picked" put a
 * stranger's link in our own email).
 */
import raw from "../../../config/followup.json" with { type: "json" };
import { findAddon, findCoatingTerm, findCorrectionTier } from "../catalog/addons.js";
import { liveOffer } from "../catalog/offers.js";
import { findPackage, vehicleSize } from "../catalog/seed.js";
import { findPromo } from "../pricing/promos.js";
import { decodeQuote, quoteUrl, type QuotePayload } from "./quoteLink.js";

export interface FollowupSettings {
  delayMinutes: number;
  expireMinutes: number;
  quietDays: number;
  linkDays: number;
  perIpPerDay: number;
  perDay: number;
}

export function readFollowup(from: Record<string, unknown>): FollowupSettings {
  const n = (field: keyof FollowupSettings) => {
    const v = from[field];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
      throw new Error(`config/followup.json: ${field}: must be a whole number, 1 or more`);
    }
    return v;
  };
  return {
    delayMinutes: n("delayMinutes"), expireMinutes: n("expireMinutes"), quietDays: n("quietDays"),
    linkDays: n("linkDays"), perIpPerDay: n("perIpPerDay"), perDay: n("perDay"),
  };
}

export const FOLLOWUP: FollowupSettings = readFollowup(raw);

/** The first name for "Hi Sarah,", or "" when it isn't one plain word of letters. */
export function greetingName(typed: unknown): string {
  const first = String(typed ?? "").trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}\p{M}'\u2019-]{0,19}$/u.test(first) ? first : "";
}

/**
 * The email's link and the package it names. `resume` is the shared quote
 * link the form sent: only sizes, packages, extras, a time and a known code
 * survive, with the greeting name and the address this email goes to. Never
 * the street, the phone, the notes or a vehicle's typed label. Without a
 * package there is nothing to reopen, so the link is the booking page.
 */
export function finishLink(
  resume: unknown,
  { email, name, site, nowMs = Date.now() }: { email: string; name: string; site: string; nowMs?: number },
): { url: string; packageName: string } {
  const plain = { url: `${site}/book`, packageName: "" };
  const frag = /#q=([A-Za-z0-9_-]+)$/.exec(String(resume ?? "").slice(0, 8000));
  const got = frag ? decodeQuote(frag[1]!, nowMs) : null;
  if (!got?.ok || !got.payload) return plain;
  const p = got.payload;

  const vs: QuotePayload["vs"] = [];
  for (const v of p.vs.slice(0, 6)) {
    if (!v || typeof v !== "object") continue;
    const ids = (Array.isArray(v.p) ? v.p : []).filter((id) => typeof id === "string" && findPackage(id)).slice(0, 4);
    if (!ids.length) continue;
    const addons = (Array.isArray(v.a) ? v.a : [])
      .filter((a) => Array.isArray(a) && findAddon(a[0])?.tiers.some((t) => t.id === a[1]))
      .map((a): [string, string] => [a[0], a[1]]).slice(0, 20);
    vs.push({
      ...(typeof v.z === "string" && vehicleSize(v.z) ? { z: v.z } : {}),
      ...(v.i === "interior" || v.i === "exterior" || v.i === "both" ? { i: v.i } : {}),
      p: ids,
      ...(addons.length ? { a: addons } : {}),
      ...(typeof v.c === "string" && findCorrectionTier(v.c) ? { c: v.c } : {}),
      ...(typeof v.t === "string" && findCoatingTerm(v.t) ? { t: v.t } : {}),
      ...(v.g ? { g: 1 as const } : {}),
    });
  }
  const first = vs[0]?.p?.[0];
  if (!first) return plain;

  // Someone who came from an ad goes back to that page and price, while it's on.
  const live = liveOffer(p.of);
  const offer = live && live.packageId === first ? live : null;
  const promo = typeof p.pc === "string" ? findPromo(p.pc).promo : null;
  return {
    url: quoteUrl({
      v: p.v,
      ts: Math.floor(nowMs / 1000),
      h: FOLLOWUP.linkDays * 24,
      vs,
      ct: [name, "", email],
      ...(typeof p.sl === "number" && p.sl > nowMs ? { sl: Math.round(p.sl) } : {}),
      ...(promo ? { pc: promo.code } : {}),
      ...(offer ? { of: offer.id } : {}),
    }, `${site}/${offer ? offer.page : "book"}`),
    packageName: offer ? offer.name : findPackage(first)!.name,
  };
}
