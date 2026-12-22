/**
 * A customer's own bookings, read back from the calendar events
 * send-confirmation.mjs writes, and the settings for signing in
 * (config/signin.json; docs/CUSTOMER-SIGNIN.md). No network here.
 *
 * Only what the confirmation email already told that address comes out:
 * never the name, phone, street, vehicle label or notes.
 */
import raw from "../../../config/signin.json" with { type: "json" };
import { isJob, type GEvent } from "../availability/masterCalendar.js";
import { ADDONS } from "../catalog/addons.js";
import { SEED_CATALOG, VEHICLE_SIZES } from "../catalog/seed.js";
import { QUOTE_VERSION, quoteUrl, type QuoteVehicle } from "./quoteLink.js";

const NUMBERS = ["linkMinutes", "sessionDays", "pastMonths", "rememberDays", "perEmailPerDay", "perIpPerDay", "perDay"] as const;
export type SigninSettings = { enabled: boolean } & Record<(typeof NUMBERS)[number], number>;

export function readSignin(from: Record<string, unknown>): SigninSettings {
  if (typeof from.enabled !== "boolean") throw new Error("config/signin.json: enabled: must be true or false");
  const out = { enabled: from.enabled } as SigninSettings;
  for (const f of NUMBERS) {
    const v = from[f];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new Error(`config/signin.json: ${f}: must be a whole number, 1 or more`);
    out[f] = v;
  }
  return out;
}
export const SIGNIN: SigninSettings = readSignin(raw);

/** An address as we compare it, or "" when it isn't one. */
export function cleanEmail(typed: unknown): string {
  const e = typeof typed === "string" ? typed.trim().toLowerCase() : "";
  return e.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(e) ? e : "";
}

export interface MyVehicle { size: string; packages: string[]; extras: string[] }
export interface MyBooking {
  startMs: number;
  /** Not accepted by a detailer yet (short notice). */
  requested: boolean;
  vehicles: MyVehicle[];
  /** "$253.33" as written on the booking, or "" (help me decide). */
  total: string;
  /** Opens the booking form with the same picks. */
  again: string;
}

/** Google Calendar turns a description edited by hand into HTML. */
const plain = (s: unknown) =>
  String(s ?? "")
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n").replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** The email an event was booked with: the end of its first WHO line, or "". */
export function bookedEmail(e: GEvent): string {
  const who = plain(e.description).split("\n").find((l) => l.startsWith("WHO "));
  return cleanEmail(who?.trim().split(/\s+/).pop());
}

const extraIds = new Map<string, [string, string]>();
for (const a of ADDONS) {
  for (const t of a.tiers) extraIds.set(a.tiers.length > 1 ? `${a.name}, ${t.label}` : a.name, [a.id, t.id]);
}

/** The VEHICLE blocks, as names to show and as ids for a quote link. */
function vehiclesOf(lines: string[]): { shown: MyVehicle[]; picks: QuoteVehicle[] } {
  const shown: MyVehicle[] = [];
  const picks: QuoteVehicle[] = [];
  let inside = false;
  for (const line of lines) {
    if (/^VEHICLE \d+/.test(line)) {
      const label = /\[([^\]]+)\]\s*$/.exec(line)?.[1];
      const size = VEHICLE_SIZES.find((s) => s.label === label);
      shown.push({ size: size?.label ?? "", packages: [], extras: [] });
      picks.push(size ? { z: size.id } : {});
      inside = true;
    } else if (!line.startsWith("  ")) {
      inside = false;
    } else if (inside) {
      const v = shown[shown.length - 1]!;
      const p = picks[picks.length - 1]!;
      const text = line.trim();
      if (text.startsWith("+ ")) {
        const ids = extraIds.get(text.slice(2));
        if (ids) { v.extras.push(text.slice(2)); (p.a ??= []).push(ids); }
        continue;
      }
      for (const name of text.split(" + ")) {
        const pkg = SEED_CATALOG.packages.find((x) => x.name === name);
        if (!pkg) continue;
        v.packages.push(name);
        if (!pkg.comingSoon) (p.p ??= []).push(pkg.id);
      }
    }
  }
  for (const p of picks) {
    const sides = new Set((p.p ?? []).map((id) => SEED_CATALOG.packages.find((x) => x.id === id)!.category));
    if (sides.size > 1) p.i = "both";
    else if (sides.has("interior")) p.i = "interior";
    else if (sides.has("exterior")) p.i = "exterior";
  }
  return { shown, picks: picks.filter((p) => p.p?.length) };
}

/** This address's bookings among these events: upcoming soonest first, past newest first. */
export function bookingsFor(events: GEvent[], email: string, { nowMs, site }: { nowMs: number; site: string }) {
  const me = cleanEmail(email);
  const upcoming: MyBooking[] = [];
  const past: MyBooking[] = [];
  if (!me) return { upcoming, past };
  for (const e of events) {
    const startMs = Date.parse(e.start?.dateTime ?? "");
    if (!Number.isFinite(startMs) || !isJob(e) || /^cancel/i.test(String(e.summary ?? "").trim()) || bookedEmail(e) !== me) continue;
    const text = plain(e.description);
    const { shown, picks } = vehiclesOf(text.split("\n"));
    const endMs = Date.parse(e.end?.dateTime ?? "") || startMs;
    (endMs > nowMs ? upcoming : past).push({
      startMs,
      requested: endMs > nowMs && /^SHORT NOTICE/.test(String(e.summary ?? "")),
      vehicles: shown,
      total: /^\s*TOTAL:\s*(\$[\d,]+(?:\.\d\d)?)/m.exec(text)?.[1] ?? "",
      again: picks.length
        ? quoteUrl({ v: QUOTE_VERSION, ts: Math.floor(nowMs / 1000), vs: picks, ct: ["", "", me] }, `${site}/book`)
        : `${site}/book`,
    });
  }
  upcoming.sort((a, b) => a.startMs - b.startMs);
  past.sort((a, b) => b.startMs - a.startMs);
  return { upcoming, past };
}
