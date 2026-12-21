import { describe, expect, it, vi } from "vitest";

vi.mock("@netlify/blobs", () => {
  const mem = new Map<string, string>();
  return {
    getStore: () => ({
      get: async (k: string, o?: { type?: string }) => (mem.has(k) ? (o?.type === "json" ? JSON.parse(mem.get(k)!) : mem.get(k)) : null),
      set: async (k: string, v: string) => { mem.set(k, v); },
      setJSON: async (k: string, v: unknown) => { mem.set(k, JSON.stringify(v)); },
      delete: async (k: string) => { mem.delete(k); },
      list: async ({ prefix }: { prefix: string }) => ({ blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }),
    }),
  };
});

// @ts-expect-error plain JS module
const F = await import("../../netlify/functions/_followup.mjs");
const env = { FOLLOWUP_SECRET: "s", MAIL_POSTAL_ADDRESS: "PO Box 1, Cincinnati, OH 45201", RESEND_API_KEY: "k" };
const site = "https://513autoclean.com";

describe("the unfinished-booking email to the customer (owner, December 21)", () => {
  it("is off until the secret, the postal address and Resend are all set", async () => {
    expect(F.followupConfigured({})).toBe(false);
    expect(await F.queueFollowup({ name: "Sarah K", email: "s@x.com" }, { site, env: {} })).toBe("off");
  });
  it("only keeps a link back to this site", () => {
    expect(F.safeResume("https://513autoclean.com/?q=abc", site)).toBe("https://513autoclean.com/?q=abc");
    expect(F.safeResume("https://evil.example/?q=abc", site)).toBe("");
  });
  it("reads as Elijah, says unsubscribe and the address, and has no em-dashes", () => {
    const m = F.followupEmail({ name: "Sarah", picked: "Full Interior", resume: "", site, key: "a".repeat(40) }, env);
    expect(m.text).toContain("It's Elijah, the owner of 513 Auto Clean");
    expect(m.text).toContain("a Full Interior");
    expect(m.text).toContain(env.MAIL_POSTAL_ADDRESS);
    expect(m.html).toContain("/api/email-optout?k=");
    expect(m.text + m.html + m.subject).not.toContain("\u2014");
  });
  it("waits 5 minutes, sends once, and never after an opt-out or a booking", async () => {
    const send = vi.fn(async (_to: string, _m: { subject: string }) => true);
    const t0 = 1_800_000_000_000;
    expect(await F.queueFollowup({ name: "Sarah K", email: "s@x.com" }, { site, env, nowMs: t0 })).toBe("queued");
    expect((await F.sendDue({ env, nowMs: t0 + 60_000, send })).sent).toBe(0);
    expect((await F.sendDue({ env, nowMs: t0 + F.FOLLOWUP_DELAY_MS, send })).sent).toBe(1);
    expect(send.mock.calls[0]![1].subject).toBe("Sarah, still want your car detailed?");
    expect(await F.queueFollowup({ name: "Sarah", email: "S@x.com " }, { site, env, nowMs: t0 + 600_000 })).toBe("recently_sent");

    await F.queueFollowup({ name: "Bo", email: "bo@x.com" }, { site, env, nowMs: t0 });
    await F.cancelFollowup("bo@x.com", env);
    expect((await F.sendDue({ env, nowMs: t0 + 3_600_000, send })).sent).toBe(0);

    const key = F.emailKey("cy@x.com", env.FOLLOWUP_SECRET);
    expect(await F.optOut(key)).toBe(true);
    expect(await F.queueFollowup({ name: "Cy", email: "cy@x.com" }, { site, env, nowMs: t0 })).toBe("opted_out");
  });
});
