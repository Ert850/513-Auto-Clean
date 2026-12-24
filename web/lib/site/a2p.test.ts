/**
 * The texting approval (A2P) changes, November 12, 2026 (docs/OVERNIGHT-A2P-PLAN.md).
 *
 * T1  one phone number: BUSINESS_PHONE in Netlify, else config/business.json
 * T2  the Contact form's "Request a quote" mode, switchable back with one word
 * T3  the booking form's texts box, in the same words as the Contact form's
 * T4  7 days a week, and no hours
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// @ts-expect-error: plain ESM build script, no types
import { root } from "../../scripts/chrome.mjs";
// @ts-expect-error: plain ESM build script, no types
import { stampPhone, phoneHashSalt } from "../../scripts/phone-stamp.mjs";
// @ts-expect-error: plain ESM build script, no types
import { contactCard, contactHead, loadContactForm } from "../../scripts/contact-form.mjs";
import { REPO_PHONE, businessPhone, parsePhone, phoneTrace, swapPhone } from "./business.js";

const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const NEW = "5555550100";

describe("T1: the phone number", () => {
  it("reads 10 US digits in any format, and says why a bad one is bad", () => {
    for (const s of ["(555) 555-0100", "555-555-0100", "555.555.0100", "5555550100", "+15555550100", "+1-555-555-0100", "1 555 555 0100"]) {
      expect(parsePhone(s), s).toEqual({ phone: { digits: NEW, display: "(555) 555-0100", e164: "+15555550100" } });
    }
    expect(parsePhone("555-0100")).toEqual({ error: expect.stringMatching(/not 10 US digits/) });
    expect(parsePhone("call 5555550100")).toEqual({ error: expect.stringMatching(/characters/) });
    expect(parsePhone("(055) 555-0100")).toEqual({ error: expect.stringMatching(/area code/) });
    expect(() => businessPhone("12345")).toThrow(/BUSINESS_PHONE: the phone number "12345" is not 10 US digits/);
  });

  it("unset or blank means today's number", () => {
    expect(businessPhone(undefined)).toEqual(REPO_PHONE);
    expect(businessPhone("  ")).toEqual(REPO_PHONE);
    expect(REPO_PHONE.display).toBe("(513) 279-2915");
  });

  it("swaps every format the site writes, in the same format", () => {
    const to = businessPhone(NEW);
    const pairs: [string, string][] = [
      ["(513) 279-2915", "(555) 555-0100"],
      ["(513)&nbsp;279-2915", "(555)&nbsp;555-0100"],
      ["513-279-2915", "555-555-0100"],
      ["513.279.2915", "555.555.0100"],
      ["5132792915", "5555550100"],
      ['href="tel:+15132792915"', 'href="tel:+15555550100"'],
      ["+1-513-279-2915", "+1-555-555-0100"],
    ];
    for (const [from, want] of pairs) {
      expect(swapPhone(from, REPO_PHONE, to)).toBe(want);
      expect(phoneTrace(from, REPO_PHONE), from).not.toBeNull();
      expect(phoneTrace(want, REPO_PHONE), want).toBeNull();
    }
    // Digits that only contain the number are left alone.
    expect(swapPhone("75132792915", REPO_PHONE, to)).toBe("75132792915");
  });

  function sampleDist() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "a2p-dist-"));
    for (const f of ["index.html", "contact.html", "terms.html", "privacy.html", "lp-golf.html", "js/funnel.js", "script.js", "js/pricing.bundle.js"]) {
      fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      fs.copyFileSync(path.join(root, f), path.join(dir, f));
    }
    return dir;
  }

  it("with BUSINESS_PHONE set, leaves no trace of today's number in the published files", () => {
    const dir = sampleDist();
    const { changed } = stampPhone(dir, NEW);
    expect(changed.length).toBe(8);
    for (const f of changed) {
      const text = fs.readFileSync(path.join(dir, f), "utf8");
      expect(phoneTrace(text, REPO_PHONE), f).toBeNull();
      expect(text, f).toContain("555");
    }
    expect(phoneHashSalt(NEW), "the ?v= hashes change with the number").not.toBe("");
  });

  it("unset, changes nothing at all", () => {
    const dir = sampleDist();
    const before = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    expect(stampPhone(dir, undefined).changed).toEqual([]);
    expect(stampPhone(dir, "").changed).toEqual([]);
    expect(fs.readFileSync(path.join(dir, "index.html"), "utf8")).toBe(before);
    expect(phoneHashSalt(undefined)).toBe("");
  });

  it("covers every file the build writes into dist/, including _redirects and llms.txt, because it runs after them", () => {
    const dir = sampleDist();
    fs.writeFileSync(path.join(dir, "llms.txt"), `- Phone: ${REPO_PHONE.display}\n`);
    fs.writeFileSync(path.join(dir, "_redirects"), `/call tel:${REPO_PHONE.e164} 302\n`);
    const { changed } = stampPhone(dir, NEW);
    expect(changed).toEqual(expect.arrayContaining(["llms.txt", "_redirects"]));
    const build = read("web/scripts/build-dist.mjs");
    const at = (s: string) => build.indexOf(s);
    for (const writer of ["applyCleanUrls(dist)", 'path.join(dist, "llms.txt")']) expect(at(writer), writer).toBeLessThan(at("stampPhone(dist)"));
  });

  it("a bad value stops the build with the reason", () => {
    expect(() => stampPhone(sampleDist(), "513-279-291")).toThrow(/BUSINESS_PHONE.*not 10 US digits/);
  });

  it("the booking emails use the same number, not a typed one", () => {
    const src = read("netlify/functions/send-confirmation.mjs");
    expect(phoneTrace(src, REPO_PHONE)).toBeNull();
    expect(src).toContain("return businessPhone();");
    // A bad BUSINESS_PHONE in the Functions scope falls back instead of stopping the function loading.
    expect(src).toContain('return businessPhone("");');
  });
});

describe("T2: the Contact form", () => {
  const cfg = loadContactForm();

  it("the home page carries the Contact section only when onHomePage is on (off since November 27)", () => {
    const home = read("index.html");
    const inner = /<!-- CONTACT:SECTION:START -->\n([\s\S]*?)<!-- CONTACT:SECTION:END -->/.exec(home);
    expect(inner, "the markers stay, so one word brings the section back").not.toBeNull();
    if (cfg.onHomePage) {
      expect(inner![1]).toContain('<section class="inquiry" id="inquiry">');
    } else {
      expect(inner![1]).toBe("");
      expect(home).not.toContain('id="inquiryForm"');
    }
  });
  const as = (mode: string) => ({ ...cfg, mode });

  it("question mode is the form exactly as it was on November 12, plus the standard boxes and the November 26 fine print", () => {
    expect(contactHead(as("question"))).toBe(read("web/lib/site/fixtures/contact-question-head.html"));
    // The boxes and their compact spacing are on every mode since November 26 (Emmett); the rest is byte for byte.
    const card = contactCard(as("question"));
    const ticks = /\n          <div class="inq-ticks">[\s\S]*?\n          <\/div>\n/.exec(card);
    expect(ticks, "the boxes, after the last field and before the button").not.toBeNull();
    expect(card.indexOf(ticks![0])).toBeLessThan(card.indexOf('<div class="form-foot">'));
    // The line that a person answers is new on December 22 (Elijah).
    const human = `\n            <p class="fineprint inq-human">${cfg.modes.question.humanLine}</p>`;
    expect(card).toContain(human);
    expect(card.replace(ticks![0], "").replace(human, "").replace("js-w3form inq-compact", "js-w3form")).toBe(read("web/lib/site/fixtures/contact-question-card.html"));
  });

  it("the two boxes and the terms line are on every mode, unticked and optional (Emmett, November 26)", () => {
    for (const mode of ["question", "quote"]) {
      const card = contactCard(as(mode));
      const boxes = card.match(/<input type="checkbox" name="(?:SMS consent|Marketing)"[^>]*>/g) ?? [];
      expect(boxes.length, mode).toBe(2);
      for (const b of boxes) expect(b, mode).toMatch(/data-yesno/);
      for (const b of boxes) expect(b, mode).not.toMatch(/checked|required/);
      expect(card, mode).toContain(cfg.consent.termsLine);
      expect(card, mode).toContain('class="js-w3form inq-compact"');
    }
  });

  it("a missing box wording fails the build", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "a2p-cf-")), "c.json");
    fs.writeFileSync(tmp, JSON.stringify({ ...cfg, consent: { ...cfg.consent, smsBox: "" } }));
    expect(() => loadContactForm(tmp)).toThrow(/consent\.smsBox is missing/);
  });

  it("contact.html carries the mode the config names", () => {
    const html = read("contact.html");
    expect(html).toContain(`<!-- CONTACT:HEAD:START -->\n${contactHead(cfg)}<!-- CONTACT:HEAD:END -->`);
    expect(html).toContain(`<!-- CONTACT:CARD:START -->\n${contactCard(cfg)}<!-- CONTACT:CARD:END -->`);
  });

  it("quote mode: the fields in the mockup's order, both boxes optional and unticked, service and marketing apart", () => {
    const card = contactCard(as("quote"));
    const order = ["q-name", "q-phone", "q-email", "q-vehicle", "q-zip", "preferred_contact", "q-message", "q-condition", "SMS consent", "Marketing"];
    const at = order.map((k) => card.indexOf(k));
    expect(at.every((i) => i > 0), "every field is there").toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // One yes for texts about the job, a separate one for offers (toll-free verification asks for both apart, December 21).
    expect(cfg.consent.smsBox).not.toMatch(/marketing|offer|discount|rebook/i);
    expect(cfg.consent.marketingBox).toMatch(/text or email me 513 Auto Clean offers and rebooking reminders/);
    for (const words of [cfg.consent.smsBox, cfg.consent.marketingBox]) {
      expect(card).toContain(words);
      for (const must of ["513 Auto Clean", "automated", "requency varies.", "&amp; data rates may apply.", "STOP", "HELP", "Not a condition of purchase."]) expect(words).toContain(must);
      // The number that texts may not be the number on the site, so the boxes name none.
      expect(words).not.toMatch(/\{phone\}|\d{3}-\d{4}/);
    }
    expect(card).toContain(
      'By continuing you agree to our <a href="terms.html">Terms &amp; Conditions</a> and <a href="privacy.html">Privacy Policy</a>.',
    );
    for (const box of card.match(/<input type="checkbox" name="(?:SMS consent|Marketing)"[^>]*>/g) ?? []) {
      expect(box).not.toMatch(/checked|required/);
      expect(box, "sent as yes or no by script.js").toContain("data-yesno");
    }
    expect(card).toContain('value="QUOTE REQUEST from 513autoclean.com"');
    expect(card).toMatch(/<button type="submit"[^>]*>\s*Request Quote/);
    expect(card).toContain("No spam, ever. We use your info to send your quote the way you pick, and send anything else, like texts or offers, only if you tick those boxes.");
    expect(contactHead(as("quote"))).toContain("<h1>Request a quote</h1>");
  });

  it("script.js sends each box as yes or no, so the email says which", () => {
    const src = read("script.js");
    expect(src).toContain("fd.set(b.name, b.checked ? 'yes' : 'no')");
  });

  it("a mode the file does not know fails the build", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "a2p-cf-")), "c.json");
    fs.writeFileSync(tmp, JSON.stringify({ ...cfg, mode: "quotes" }));
    expect(() => loadContactForm(tmp)).toThrow(/must be "question" or "quote"/);
  });
});

describe("T3: the booking form's texts box", () => {
  const src = read("js/funnel.js");

  it("asks how to reach them, in the approved words, which the Contact form's box starts with", () => {
    const m = /var REACH_WORDS = '([^']*)';/.exec(src);
    expect(m, "REACH_WORDS in funnel.js").not.toBeNull();
    const reach = JSON.parse(read("config/contact-form.json")).reach;
    expect(m![1]).toBe(reach.textWords);
    expect(loadContactForm().consent.smsBox).toBe(`${reach.textWords} Not a condition of purchase.`);
    for (const words of [reach.question, `<b>${reach.textLead}</b> `, reach.otherChoice, reach.note]) expect(src).toContain(words);
  });

  it("requires an answer, never a yes: two choices, neither picked for them", () => {
    const choice = src.slice(src.indexOf("function reachChoice()"), src.indexOf("var MARKETING_CONSENT"));
    expect(choice).toContain("opt('yes', 'bkReachText'");
    expect(choice).toContain("opt('no', 'bkReachOther'");
    expect(choice).toContain("state.consent.sms === (val === 'yes')");
    expect(src).toContain("if (!OFFER && state.consent.sms === null) out.push(needs(");
  });

  it("the marketing box says exactly what the Contact form's says, in Your details with the terms line", () => {
    const m = /var MARKETING_CONSENT = '([^']*)';/.exec(src);
    expect(m, "MARKETING_CONSENT in funnel.js").not.toBeNull();
    expect(m![1]).toBe(loadContactForm().consent.marketingBox);
    const details = src.slice(src.indexOf("function rDetails()"), src.indexOf("function rAgree()"));
    const mk = details.indexOf("consentBox('marketing', 'bkMarketing', MARKETING_CONSENT, '')");
    expect(mk).toBeGreaterThan(-1);
    expect(details.indexOf("By continuing you agree to our ")).toBeGreaterThan(mk);
  });

  it("asks beside the terms, which every way into the checkout passes, and only once", () => {
    const agree = src.slice(src.indexOf("function rAgree()"), src.indexOf("function lDetails()"));
    expect(agree).toContain("(OFFER ? '' : reachChoice())");
    const details = src.slice(src.indexOf("function rDetails()"), src.indexOf("function rAgree()"));
    expect(details).not.toContain("reachChoice()) +");
  });

  it("the booking email says SMS consent: yes or no", () => {
    expect(src).toContain("'\\n  SMS consent: ' + (state.consent.sms ? 'yes' : 'no')");
  });
});

describe("T4: 7 days a week, and no hours", () => {
  // Elijah, December 22: the site says the days and never the hours. With no
  // hours to state, the hidden business data leaves them out too.
  it("no page states opening hours, in words or in the data", () => {
    for (const f of ["index.html", "contact.html", "services.html", "about.html", "faq.html", "service-area.html", "lp-golf.html", "lp-prestige.html"]) {
      const html = read(f);
      expect(html, f).toContain("7 days a week");
      expect(html, f).not.toMatch(/(AM|PM) to (midnight|\d)|openingHours|"opens"/);
    }
  });
});

describe("T7: the booking page at /book", () => {
  it("is a 200 rewrite to booking.html, kept out of search and the sitemap; /book.html is left alone", () => {
    const toml = read("netlify.toml");
    expect(toml).toMatch(/from = "\/book"\n\s*to = "\/booking\.html"\n\s*status = 200/);
    expect(toml).toMatch(/from = "\/book\.html"\n\s*to = "\/#book"\n\s*status = 301/);
    expect(read("booking.html")).toContain('<meta name="robots" content="noindex" />');
    expect(read("sitemap.xml")).not.toContain("booking");
  });

  it("is registered like every page", () => {
    for (const f of ["web/scripts/chrome.mjs", "web/scripts/build-dist.mjs", "web/scripts/stamp-assets.mjs"]) {
      expect(read(f), f).toContain('"booking.html"');
    }
  });

  it("shows the booking form's own first step, never a copy of its markup", () => {
    const html = read("booking.html");
    expect(html).toContain("data-bk-sizestep");
    expect(html, "no size cards typed into the page").not.toContain("data-size=");
    expect(read("js/funnel.js")).toMatch(/c\.innerHTML = [^;]*rSize\(\)\);/);
  });

  it("carries the Cincinnati pill in its top bar only (owner's pick, November 13)", () => {
    expect(read("booking.html")).toContain('class="loc-pill tb-loc"');
    expect(read("index.html")).not.toContain("tb-loc");
  });
});
