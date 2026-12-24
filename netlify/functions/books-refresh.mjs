import { refresh } from "./books.mjs";

/** Once a day, on the published site only like every schedule: the books are up to date before anyone opens them (docs/BOOKS.md). */
export async function run(env = process.env, now = Date.now()) {
  await refresh({ env, live: true, now, force: true });
}
export default async () => { await run(); };
