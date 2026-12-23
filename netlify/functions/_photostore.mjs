/**
 * Where a job's photos are copied to. Google Drive for now; the NAS may take
 * over later, and then only this file changes. The app's own copy (Netlify
 * Blobs) is written first, so this is always a second copy.
 *
 * A folder per job, named by date and vehicle ("2026-11-13 Honda CR-V"), as
 * the shared photo folder already is. Never the customer's name.
 *
 * Google's service accounts have no storage in a personal Drive, so this uses
 * the owner's own sign-in with the `drive.file` permission: it can reach only
 * the files it made. That is why it makes its own top folder ("513 job
 * photos"). Move that folder anywhere in Drive and it keeps working.
 */
export const photosOn = (env = process.env) => Boolean(env.DRIVE_CLIENT_ID && env.DRIVE_CLIENT_SECRET && env.DRIVE_REFRESH_TOKEN);

const API = "https://www.googleapis.com";
const FOLDER = "application/vnd.google-apps.folder";
let cached = null;

async function token(env) {
  if (cached && cached.until > Date.now()) return cached.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: env.DRIVE_CLIENT_ID, client_secret: env.DRIVE_CLIENT_SECRET, refresh_token: env.DRIVE_REFRESH_TOKEN }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Google Drive sign-in ${r.status}`);
  const j = await r.json();
  cached = { token: j.access_token, until: Date.now() + (j.expires_in || 3600) * 1000 - 60_000 };
  return cached.token;
}

async function drive(env, url, init = {}) {
  const r = await fetch(`${API}${url}`, { ...init, headers: { Authorization: `Bearer ${await token(env)}`, ...init.headers }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`Google Drive ${r.status}`);
  return r.json();
}

/** Finds the folder this app made under that key, or makes it. */
async function folder(env, key, name, parent) {
  const q = `appProperties has { key='crew' and value='${key.replace(/[\\']/g, "")}' } and trashed = false`;
  const hit = (await drive(env, `/drive/v3/files?fields=files(id)&q=${encodeURIComponent(q)}`)).files?.[0];
  if (hit) return hit.id;
  return (await drive(env, "/drive/v3/files?fields=id", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER, appProperties: { crew: key }, ...(parent ? { parents: [parent] } : {}) }),
  })).id;
}

export function folderName(job) {
  const car = (job.vehicles?.[0]?.label || "").replace(/\[[^\]]*\]/g, "").replace(/\b(19|20)\d\d\b/g, "").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  return `${job.day} ${car || "Detail"}`.slice(0, 100);
}

export async function savePhoto(store, env, job, photo, bytes) {
  const top = await folder(env, "top", "513 job photos");
  // Drive's appProperties hold 124 bytes, key and value together.
  const dir = await folder(env, `job-${String(job.id).slice(-80)}`, folderName(job), top);
  const name = `${photo.kind}-${photo.id}.jpg`;
  const there = (await drive(env, `/drive/v3/files?fields=files(id)&q=${encodeURIComponent(`'${dir}' in parents and name = '${name}' and trashed = false`)}`)).files?.[0];
  if (there) return;
  const edge = `crew${photo.id}`;
  const body = Buffer.concat([
    Buffer.from(`--${edge}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [dir] })}\r\n--${edge}\r\nContent-Type: image/jpeg\r\n\r\n`),
    bytes, Buffer.from(`\r\n--${edge}--`),
  ]);
  await drive(env, "/upload/drive/v3/files?uploadType=multipart&fields=id", { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${edge}` }, body });
}
