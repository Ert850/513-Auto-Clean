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
import { LONGEST_DAY, fitsOneDay } from "../availability/multiDay.js";
import { SCHEDULING } from "../availability/scheduling.js";
import { ADDONS, glassOnly } from "../catalog/addons.js";
import { SEED_CATALOG, VEHICLE_SIZES } from "../catalog/seed.js";
import type { QuoteVehicle } from "./quoteLink.js";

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
  /** What a change request names it by (_changes.mjs), when the caller gives them. */
  id?: string;
  /** Its time can be changed on the site (changeFacts). */
  canChange?: boolean;
  startMs: number;
  /** Not accepted by a detailer yet (short notice). */
  requested: boolean;
  vehicles: MyVehicle[];
  /** "$253.33" as written on the booking, or "" (help me decide). */
  total: string;
  /** What "Book same detail" hands the booking form. Ids only, no prices. */
  again: {
    vs: QuoteVehicle[];
    /** Something on it can't be booked now. Never what: a person may have typed that line. */
    gone: boolean;
    /** It had a promo code, which isn't used again. */
    promo: boolean;
  };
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

/** "Full Interior + Steam" is one package's name, and " + " also joins two. */
const byLongestName = [...SEED_CATALOG.packages].sort((a, b) => b.name.length - a.name.length);

/** The VEHICLE blocks, as names to show and as ids for the booking form. */
function vehiclesOf(lines: string[]): { shown: MyVehicle[]; picks: QuoteVehicle[]; gone: boolean } {
  const shown: MyVehicle[] = [];
  const picks: QuoteVehicle[] = [];
  let gone = false;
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
        else gone = true;
        continue;
      }
      let rest = text;
      while (rest) {
        const pkg = byLongestName.find((x) => rest === x.name || rest.startsWith(`${x.name} + `));
        if (pkg) v.packages.push(pkg.name);
        if (pkg && !pkg.comingSoon) (p.p ??= []).push(pkg.id);
        else gone = true;
        rest = rest.slice((pkg?.name ?? rest.split(" + ")[0]!).length + 3);
      }
    }
  }
  for (const p of picks) {
    const sides = new Set((p.p ?? []).map((id) => SEED_CATALOG.packages.find((x) => x.id === id)!.category));
    if (sides.size > 1) p.i = "both";
    else if (sides.has("interior")) p.i = "interior";
    else if (sides.has("exterior")) p.i = "exterior";
    else if (glassOnly([], (p.a ?? []).map(([id]) => id))) p.i = "glass";
  }
  return { shown, picks, gone };
}

/** A discount line that isn't one of the automatic ones, which today's price works out again. */
const hadPromo = (lines: string[]) =>
  lines.some((l) => /^ {2}.+: -\$/.test(l) && !/^ {2}(Interior \+ exterior discount|Vehicle \d+, )/.test(l));

/**
 * What finding this booking another time needs to know, or null when that
 * takes a person: it is soon or over, more than one event (days in a row, a
 * time per vehicle), or longer than a day.
 */
export function changeFacts(e: GEvent, nowMs: number): { startMs: number; minutes: number; hasExterior: boolean; correction: boolean } | null {
  const startMs = Date.parse(e.start?.dateTime ?? "");
  const minutes = (Date.parse(e.end?.dateTime ?? "") - startMs) / 60_000;
  const title = String(e.summary ?? "").trim();
  if (!(minutes > 0 && fitsOneDay(minutes, LONGEST_DAY, 0, 0)) || !(startMs - nowMs >= SCHEDULING.shortNoticeHours * 3_600_000)) return null;
  if (!isJob(e) || e.status === "cancelled" || /^cancel/i.test(title)) return null;
  const text = plain(e.description);
  if (/\bDay \d+ of \d+\b/.test(title) || /^\s*Day 1 of \d+\. This job runs/m.test(text)) return null;
  const { picks } = vehiclesOf(text.split("\n"));
  // A stain visit is inside work, with or without a package to say so.
  const inside = /^\*\* STAIN VISIT\b/m.test(text);
  return { startMs, minutes, hasExterior: !inside && (!picks.length || picks.some((p) => p.i !== "interior")), correction: /correction/i.test(text) };
}

/** This address's bookings among these events: upcoming soonest first, past newest first. */
export function bookingsFor(events: GEvent[], email: string, { nowMs, idOf }: { nowMs: number; idOf?: (e: GEvent) => string }) {
  const me = cleanEmail(email);
  const upcoming: MyBooking[] = [];
  const past: MyBooking[] = [];
  if (!me) return { upcoming, past };
  for (const e of events) {
    const startMs = Date.parse(e.start?.dateTime ?? "");
    if (!Number.isFinite(startMs) || !isJob(e) || /^cancel/i.test(String(e.summary ?? "").trim()) || bookedEmail(e) !== me) continue;
    const text = plain(e.description);
    const lines = text.split("\n");
    const { shown, picks, gone } = vehiclesOf(lines);
    const endMs = Date.parse(e.end?.dateTime ?? "") || startMs;
    (endMs > nowMs ? upcoming : past).push({
      startMs,
      requested: endMs > nowMs && /^SHORT NOTICE/.test(String(e.summary ?? "")),
      vehicles: shown,
      total: /^\s*TOTAL:\s*(\$[\d,]+(?:\.\d\d)?)/m.exec(text)?.[1] ?? "",
      again: { vs: picks, gone, promo: hadPromo(lines) },
      ...(idOf && endMs > nowMs ? { id: idOf(e), canChange: changeFacts(e, nowMs) !== null } : {}),
    });
  }
  upcoming.sort((a, b) => a.startMs - b.startMs);
  past.sort((a, b) => b.startMs - a.startMs);
  return { upcoming, past };
}
