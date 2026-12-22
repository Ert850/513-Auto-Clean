import crypto from "node:crypto";
import { changeBlob } from "./_store.mjs";

/**
 * One change to a gift card at a time. Stripe can't say "only if nobody else
 * changed it", so two phones could spend one balance twice (review, December
 * 22). Both places that change a card (crew.mjs, gift-admin.mjs) go through
 * here, and it keeps each amount taken by its request id, so a try whose
 * answer was lost is never taken twice.
 *
 * gift/<payment id>: { until, by, used: {requestId: cents}, pending: {id, cents, at} }
 */
const HOLD_MS = 30_000, WAIT_MS = 8_000, SURE_MS = 40_000;
export class CardBusy extends Error { constructor() { super("card busy"); this.code = "busy"; } }

export async function withCard(store, piId, retrieve, fn) {
  const key = `gift/${piId}`, by = crypto.randomUUID(), start = Date.now();
  let book;
  for (;;) {
    book = await changeBlob(store, key, (x) => (x && x.until > Date.now() && x.by !== by ? x : { used: {}, pending: null, ...x, until: Date.now() + HOLD_MS, by }));
    if (book.by === by) break;
    if (Date.now() - start > WAIT_MS) throw new CardBusy();
    await new Promise((r) => setTimeout(r, 150 + Math.random() * 200));
  }
  const write = () => changeBlob(store, key, (x) => { if (x.by !== by) throw new CardBusy(); return { ...x, used: book.used, pending: book.pending }; });
  try {
    const pi = await retrieve();
    // A try that stopped halfway: Stripe says whether it went through.
    if (book.pending) {
      if (pi.metadata.gift_last_req === book.pending.id) book.used[book.pending.id] = book.pending.cents;
      // Too soon to say it never will: Stripe may still be working on it.
      else if (Date.now() - book.pending.at < SURE_MS) throw new CardBusy();
      book.pending = null;
      await write();
    }
    return await fn(pi, {
      used: (id) => book.used[id],
      /** Takes the amount off with `take`, written down before and after. */
      async spend(id, cents, take) {
        book.pending = { id, cents, at: Date.now() };
        await write();
        let r;
        try { r = await take(); } catch (e) {
          // A plain no from Stripe means nothing was taken. No answer means nobody knows yet.
          if (e?.statusCode >= 400 && e.statusCode < 500) { book.pending = null; await write(); }
          throw e;
        }
        book.used[id] = cents; book.pending = null;
        await write();
        return r;
      },
    });
  } finally {
    await changeBlob(store, key, (x) => (x.by === by ? { ...x, until: 0 } : x)).catch(() => {});
  }
}
