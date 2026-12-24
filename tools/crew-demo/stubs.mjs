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
export { default } from "./stripe.mjs";
