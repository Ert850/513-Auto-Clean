import crypto from "node:crypto";
import { serviceAccount } from "./_gcal.mjs";
import { COLS, colIndex, csvTable, readRows } from "./_books.mjs";

/**
 * The owner's accounting sheet, read and never written (docs/BOOKS.md). It's
 * asked for the columns in COLS and nothing else, with a sign-in that can only
 * read. The calendar's own token isn't used, and this one can't touch a calendar.
 *
 * BOOKS_SERVICE_ACCOUNT_JSON is its own setting on purpose: putting an account
 * in GOOGLE_SERVICE_ACCOUNT_JSON makes the booking calendars use it too
 * (_gcal.mjs), and bookings would fail until each calendar was shared with it.
 *
 * Off until BOOKS_SHEET_ID is set. Each thing that can go wrong has its own
 * code, so the page can say which one it is:
 *   sheet_off, sheet_key (no service account), sheet_share, sheet_api, wrong_tab, sheet_down
 */
export const TAB = "Form Responses 1";
export const BUSINESS = "513 Auto Clean";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly", TOKEN = "https://oauth2.googleapis.com/token";
const b64 = (s) => Buffer.from(s).toString("base64url");
const fail = (code) => Object.assign(new Error(code), { code });
const cached = new Map();

/** A Google sign-in for one scope only. The Growth page asks for its own (growth.mjs). */
export async function sheetToken(sa, signal, scope = SCOPE) {
  const id = `${sa.email} ${scope}`, had = cached.get(id);
  if (had?.until > Date.now() + 60_000) return had.token;
  const now = Math.floor(Date.now() / 1000), unsigned = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(JSON.stringify({ iss: sa.email, scope, aud: TOKEN, iat: now, exp: now + 3600 }))}`;
  let signature;
  try { signature = crypto.createSign("RSA-SHA256").update(unsigned).end().sign(sa.key).toString("base64url"); } catch { throw fail("sheet_key"); }
  const r = await fetch(TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }), signal });
  if (!r.ok) throw fail(r.status < 500 ? "sheet_key" : "sheet_down");
  const j = await r.json();
  cached.set(id, { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

export const sheetOn = (env) => /^[\w-]{20,120}$/.test(env.BOOKS_SHEET_ID || "");

/** { entries, odd } or { error }. Never throws: the books open without the sheet. */
export async function readSheet(env) {
  if (!sheetOn(env)) return { error: "sheet_off" };
  const sa = serviceAccount(env.BOOKS_SERVICE_ACCOUNT_JSON || env.GOOGLE_SERVICE_ACCOUNT_JSON);
  if (!sa) return { error: "sheet_key" };
  try {
    const signal = AbortSignal.timeout(9000), keys = Object.keys(COLS);
    const u = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${env.BOOKS_SHEET_ID}/values:batchGet`);
    for (const k of keys) u.searchParams.append("ranges", `'${TAB}'!${COLS[k][0]}:${COLS[k][0]}`);
    u.searchParams.set("majorDimension", "COLUMNS");
    u.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
    u.searchParams.set("dateTimeRenderOption", "FORMATTED_STRING");
    const r = await fetch(u, { headers: { Authorization: `Bearer ${await sheetToken(sa, signal)}` }, signal });
    if (!r.ok) {
      const why = (await r.text()).slice(0, 2000);
      if (r.status === 400) return { error: "wrong_tab" };
      if (r.status === 401 || r.status === 403 || r.status === 404) return { error: /SERVICE_DISABLED|has not been used/.test(why) ? "sheet_api" : "sheet_share" };
      return { error: "sheet_down" };
    }
    const got = (await r.json()).valueRanges || [], col = Object.fromEntries(keys.map((k, i) => [k, got[i]?.values?.[0] || []]));
    return readRows({ rows: Math.max(...keys.map((k) => col[k].length)), cell: (i, k) => col[k][i], business: BUSINESS });
  } catch (e) {
    return { error: /^sheet_/.test(e?.code || "") ? e.code : "sheet_down" };
  }
}

/** The same rows from the file the sheet downloads as (File, Download, CSV). */
export function readCsv(text) {
  const table = csvTable(text);
  return readRows({ rows: table.length, cell: (i, k) => table[i]?.[colIndex(COLS[k][0])], business: BUSINESS });
}
