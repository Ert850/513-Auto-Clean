/**
 * Test help: the real @netlify/blobs client against the package's own local
 * server, with each function called the way Netlify calls it.
 *
 * WHY: the unfinished-booking email's first test replaced the package with a
 * Map, so 970 tests passed while every real call failed (review, December
 * 21). Netlify gives a function that exports `handler` nothing until it calls
 * connectLambda(event), and then no address for strong reads. A function with
 * only a default export gets the whole context. callFunction() keeps to that,
 * so a function in the wrong format fails here as it would there.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";

const SITE = "test-site";
const TOKEN = "test-token";
const ENV = "NETLIFY_BLOBS_CONTEXT";

const realFetch = globalThis.fetch;
let writes: Promise<unknown> = Promise.resolve();
/**
 * To the local server. Its conditional writes check, then write, so two at
 * once can both pass; Netlify's are atomic (its Blobs docs), so writes go one
 * at a time here.
 */
export function blobFetch(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  if (init?.method?.toUpperCase() !== "PUT") return realFetch(url, init);
  const r = writes.then(() => realFetch(url, init));
  writes = r.catch(() => {});
  return r;
}

export async function startBlobs() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "blobs-"));
  const server = new BlobsServer({ directory, token: TOKEN });
  const { port } = await server.start();
  const url = `http://localhost:${port}`;
  const full = Buffer.from(JSON.stringify({ edgeURL: url, uncachedEdgeURL: url, siteID: SITE, token: TOKEN, deployID: "test-deploy" })).toString("base64");
  const lambda = Buffer.from(JSON.stringify({ url, token: TOKEN })).toString("base64");

  return {
    url,
    /** What a function that exports `handler` is given. */
    lambdaEvent: (host = "513autoclean.com") => ({
      blobs: lambda, headers: { host, "x-nf-site-id": SITE, "x-nf-deploy-id": "test-deploy", "x-nf-client-connection-ip": "203.0.113.1" },
    }),
    async callFunction(name: string, o: { method?: string; host?: string; path?: string; body?: unknown; ip?: string; deploy?: string; headers?: Record<string, string>; waitUntil?: (p: Promise<unknown>) => void } = {}) {
      const mod = await import(`../../netlify/functions/${name}.mjs`);
      const method = o.method ?? "POST";
      const host = o.host ?? "513autoclean.com";
      const at = new URL(o.path ?? `/api/${name}`, `https://${host}`);
      const body = o.body === undefined ? "" : JSON.stringify(o.body);
      const deploy = o.deploy ?? (host === "513autoclean.com" ? "production" : "deploy-preview");
      delete process.env[ENV];
      if (mod.handler) {
        const r = await mod.handler({
          httpMethod: method, body, blobs: lambda, queryStringParameters: Object.fromEntries(at.searchParams),
          headers: { host, "x-nf-site-id": SITE, "x-nf-deploy-id": "test-deploy", "x-nf-client-connection-ip": o.ip ?? "203.0.113.1" },
        });
        return { status: r.statusCode as number, body: r.body as string, headers: new Headers(r.headers) };
      }
      process.env[ENV] = full;
      const r: Response = await mod.default(
        new Request(at, { method, headers: { host, ...o.headers }, ...(method === "GET" ? {} : { body }) }),
        { ip: o.ip ?? "203.0.113.1", deploy: { context: deploy, id: "test-deploy", published: deploy === "production" }, ...(o.waitUntil ? { waitUntil: o.waitUntil } : {}) },
      );
      return { status: r.status, body: await r.text(), headers: r.headers };
    },
    async stop() {
      delete process.env[ENV];
      await server.stop();
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
}
