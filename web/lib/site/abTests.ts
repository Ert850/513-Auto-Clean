/**
 * Website tests that run themselves (Elijah, December 22, 2026). Pure: no
 * clock, no storage. config/experiments.json holds the queue, _ab.mjs stores
 * where it is, ab-nightly.mjs asks `decide` once a night, and the build asks
 * `resolveTests` what the page should show. docs/AB-TESTING.md explains it.
 */
import raw from "../../../config/experiments.json" with { type: "json" };

export type Kind = "see" | "click" | "lead";
export type Counts = Record<string, Record<Kind, number>>;
export interface AbTest { id: string; name?: string; status: string; versions: Record<string, number>; labels?: Record<string, string>; winner?: string; sources?: string[] }
export interface AbAuto { enabled: boolean; minVisitors: number; minWeeks: number; maxWeeks: number; sure: number; lean: number }
export interface AbDone { winner: string; why: Why; counts: Counts; startedAt: number; endedAt: number }
export interface AbState { rev: number; current: { id: string; startedAt: number } | null; done: Record<string, AbDone>; paused: boolean; heldSince?: number }
export type Why = "clear" | "lean" | "same" | "bookings" | "uneven" | "owner";

export const AB_TESTS = raw.experiments as unknown as AbTest[];
export const AB_AUTO = raw.auto as AbAuto;
export const EMPTY_AB: AbState = { rev: 0, current: null, done: {}, paused: false };
const DAY = 86_400_000;

/** A manual test ("running" in the file) has the page to itself: the queue waits. */
const manualOn = (tests: AbTest[]) => tests.some((t) => t.status === "running");

/** The queue is standing still: paused by the owner, switched off in the file, or behind a manual test. */
export const isHeld = (tests: AbTest[], state: AbState, auto: AbAuto = AB_AUTO) => !auto.enabled || state.paused || manualOn(tests);

/**
 * Time spent standing still doesn't count toward a test's weeks. Whole days,
 * so the nightly check still lands on the end of a week.
 */
export function keepClock(tests: AbTest[], s: AbState, now: number, auto: AbAuto = AB_AUTO): AbState {
  if (isHeld(tests, s, auto)) return s.heldSince || !s.current ? s : { ...s, heldSince: now };
  if (!s.heldSince) return s;
  const { heldSince, ...rest } = s;
  if (!s.current) return rest;
  const from = Math.max(heldSince, s.current.startedAt);
  return { ...rest, current: { ...s.current, startedAt: s.current.startedAt + Math.ceil(Math.max(0, now - from) / DAY) * DAY } };
}

export function nextInQueue(tests: AbTest[], state: AbState, auto: AbAuto = AB_AUTO): string | null {
  if (isHeld(tests, state, auto)) return null;
  return tests.find((t) => t.status === "queued" && !state.done[t.id])?.id ?? null;
}

/**
 * The file's queue and the stored state, as the plain statuses the page knows.
 * `state` null: nobody could say, so queued tests show their first version and
 * record nothing. `preview`: a Deploy Preview runs the first in the queue.
 */
export function resolveTests<T extends { id: string; status: string; winner?: string }>(tests: T[], state: AbState | null, preview = false, auto: AbAuto = AB_AUTO): T[] {
  let first = preview && auto.enabled;
  return tests.map((t) => {
    if (t.status !== "queued") return t;
    const done = state?.done[t.id];
    if (done) return { ...t, status: "ended", winner: done.winner };
    const on = !!state && state.current?.id === t.id && !isHeld(tests as unknown as AbTest[], state, auto);
    if (on || (first && !state?.current)) { first = false; return { ...t, status: "running" }; }
    return { ...t, status: "off" };
  });
}

/** Chance that each version's true rate is the highest (flat Beta priors, summed over a grid). */
export function chanceBest(rows: { hits: number; of: number }[]): number[] {
  const N = 4000;
  const cells = rows.map(({ hits, of }) => {
    const h = Math.min(hits, of), logs = new Float64Array(N);
    let top = -Infinity;
    for (let i = 0; i < N; i++) {
      const p = (i + 0.5) / N;
      const v = h * Math.log(p) + (of - h) * Math.log(1 - p);
      logs[i] = v; if (v > top) top = v;
    }
    let sum = 0;
    for (let i = 0; i < N; i++) { const v = Math.exp(logs[i]! - top); logs[i] = v; sum += v; }
    for (let i = 0; i < N; i++) logs[i] = logs[i]! / sum;
    return logs;
  });
  const below = rows.map(() => 0), best = rows.map(() => 0);
  for (let i = 0; i < N; i++) {
    cells.forEach((c, k) => {
      let q = c[i]!;
      cells.forEach((d, j) => { if (j !== k) q *= below[j]! + d[i]! / 2; });
      best[k] = best[k]! + q;
    });
    cells.forEach((c, k) => { below[k] = below[k]! + c[i]!; });
  }
  const all = best.reduce((a, b) => a + b, 0);
  return best.map((b) => b / all);
}

/** Visitors far from the planned split mean something is broken (three standard errors and then some). */
function lopsided(test: AbTest, counts: Counts): boolean {
  const names = Object.keys(test.versions), n = names.reduce((a, v) => a + (counts[v]?.see ?? 0), 0);
  const share = names.reduce((a, v) => a + test.versions[v]!, 0);
  if (n < 200) return false;
  return names.some((v) => {
    const p = test.versions[v]! / share;
    return Math.abs((counts[v]?.see ?? 0) - n * p) > 3.9 * Math.sqrt(n * p * (1 - p));
  });
}

export interface Verdict { winner: string; why: Why }

/**
 * null: keep going. Looked at only when a whole week has just finished, so
 * weekends count the same for both and a lucky Tuesday can't end a test.
 */
export function decide(test: AbTest, counts: Counts, startedAt: number, now: number, auto: AbAuto = AB_AUTO): Verdict | null {
  const names = Object.keys(test.versions), first = names[0]!;
  const days = Math.floor((now - startedAt + DAY / 24) / DAY), weeks = Math.floor(days / 7);
  if (weeks < 1 || days % 7 !== 0) return null;
  if (lopsided(test, counts)) return { winner: first, why: "uneven" };
  const rows = names.map((v) => ({ of: counts[v]?.see ?? 0, hits: counts[v]?.click ?? 0, leads: counts[v]?.lead ?? 0 }));
  const last = weeks >= auto.maxWeeks;
  if (weeks < auto.minWeeks || (!last && rows.some((r) => r.of < auto.minVisitors))) return null;
  // A handful of visitors is luck, whatever the odds say: the last week still needs half the usual number.
  if (last && rows.some((r) => r.of < auto.minVisitors / 2)) return { winner: first, why: "same" };
  const odds = chanceBest(rows), k = odds.indexOf(Math.max(...odds));
  const enough = odds[k]! >= (last ? auto.lean : auto.sure);
  if (!enough) return last ? { winner: first, why: "same" } : null;
  // More taps is no win if fewer of them turn into bookings and quotes.
  if (k !== 0) {
    const [mine] = chanceBest([{ hits: rows[k]!.leads, of: rows[k]!.of }, { hits: rows[0]!.leads, of: rows[0]!.of }]);
    if (mine! < 0.1) return { winner: first, why: "bookings" };
  }
  return { winner: names[k]!, why: odds[k]! >= auto.sure ? "clear" : "lean" };
}
