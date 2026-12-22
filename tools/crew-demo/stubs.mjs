// Stand-ins for @netlify/blobs and stripe while the demo runs (server.mjs).
const blobs = (globalThis.__demoBlobs ||= new Map());
let tick = 0;
export const connectLambda = () => {};
export function getStore({ name }) {
  const k = (x) => `${name}|${x}`;
  const read = (x) => (blobs.has(k(x)) ? JSON.parse(blobs.get(k(x)).v) : null);
  return {
    get: async (x) => read(x),
    getWithMetadata: async (x) => (blobs.has(k(x)) ? { data: read(x), etag: blobs.get(k(x)).etag, metadata: {} } : null),
    setJSON: async (x, v, o = {}) => {
      const have = blobs.get(k(x));
      if ((o.onlyIfNew && have) || (o.onlyIfMatch && have?.etag !== o.onlyIfMatch)) return { modified: false };
      blobs.set(k(x), { v: JSON.stringify(v), etag: `e${++tick}` });
      return { modified: true };
    },
    set: async (x, v) => { blobs.set(k(x), { v: JSON.stringify(v), etag: `e${++tick}` }); },
    delete: async (x) => { blobs.delete(k(x)); },
    list: async ({ prefix = "" } = {}) => ({ blobs: [...blobs.keys()].filter((x) => x.startsWith(k(prefix))).map((x) => ({ key: x.slice(name.length + 1) })) }),
  };
}
const sessions = {};
export default class Stripe {
  checkout = { sessions: {
    create: async (o) => { const id = `cs_test_${Object.keys(sessions).length + 1}`; sessions[id] = { id, url: `https://checkout.stripe.com/c/pay/${id}`, metadata: o.metadata, amount_total: o.line_items.reduce((n, l) => n + l.price_data.unit_amount, 0), payment_status: "unpaid", status: "open", made: Date.now() }; return sessions[id]; },
    // The pretend customer pays 8 seconds after the code goes up.
    expire: async (id) => { sessions[id].status = "expired"; return sessions[id]; },
    retrieve: async (id) => { const s = sessions[id]; if (s.status !== "open") return s; if (Date.now() - s.made > 8000) { s.payment_status = "paid"; s.status = "complete"; } return s; },
  } };
  paymentIntents = { search: async () => ({ data: [] }), retrieve: async () => null, update: async () => null };
}
