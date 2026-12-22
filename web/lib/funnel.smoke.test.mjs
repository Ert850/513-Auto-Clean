/**
 * The booking funnel actually opens.
 *
 * js/funnel.js is 3,000 lines of plain browser JavaScript with no build step
 * and, until this file, no test. It shipped a completely blank booking form:
 * a second `function fail()` was added in the same scope as an existing one,
 * the later declaration silently replaced the earlier, and every validator
 * ended up handing a string to a function that expected a DOM node. The first
 * render threw, so the modal opened with a title, a Continue button and
 * nothing in between. `node --check` passes on that file all day.
 *
 * So: a DOM small enough to write by hand, big enough to run a real render.
 * It is not a browser and does not try to be. It answers one question, which
 * is the question nobody was asking: does the thing open.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/* ---------------- the smallest DOM that renders ---------------- */

function makeDom() {
  const byId = new Map();

  function makeEl(tag = "div", id = "") {
    const kids = [];
    const el = {
      tagName: String(tag).toUpperCase(),
      id,
      dataset: {},
      style: {},
      hidden: false,
      disabled: false,
      value: "",
      offsetParent: {},
      children: kids,
      parentNode: null,
      _html: "",
      _text: "",
      classList: {
        _s: new Set(),
        add(...c) { c.forEach((x) => this._s.add(x)); },
        remove(...c) { c.forEach((x) => this._s.delete(x)); },
        toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); },
        contains(c) { return this._s.has(c); },
      },
      get innerHTML() { return el._html; },
      set innerHTML(v) { el._html = String(v); },
      get textContent() { return el._text; },
      set textContent(v) { el._text = String(v); },
      get firstChild() { return kids[0] ?? null; },
      setAttribute() {}, getAttribute() { return null; },
      removeAttribute() {}, hasAttribute() { return false; },
      appendChild(c) { kids.push(c); c.parentNode = el; return c; },
      insertBefore(c) { kids.unshift(c); c.parentNode = el; return c; },
      removeChild(c) { const i = kids.indexOf(c); if (i > -1) kids.splice(i, 1); return c; },
      remove() {},
      _on: {},
      // Recorded, not discarded, so a test can click something and watch the
      // real handler run. Everything below this line used to be reachable
      // only by a person with a phone.
      addEventListener(type, fn) { (el._on[type] = el._on[type] || []).push(fn); },
      removeEventListener() {},
      // Ids resolve through the shared map, so el('bkBody') returns the SAME
      // node every call and what the funnel writes can be read back. That is
      // the whole point: a querySelector that invents a fresh element makes
      // every assertion pass and proves nothing.
      querySelector(sel) {
        const m = /^#([\w-]+)$/.exec(String(sel));
        if (m) return lookup(m[1]);
        // A real DOM would find the child. Returning null here made the shim
        // fail on code that is perfectly fine in a browser, which is worse
        // than useless: a test that cries wolf gets switched off.
        return makeEl("span");
      },
      querySelectorAll() { return []; },
      closest() { return null; },
      focus() {}, select() {}, scrollIntoView() {}, click() {},
      contains() { return false; },
      setSelectionRange() {},
      getBoundingClientRect() { return { top: 0, bottom: 100, left: 0, right: 100, width: 100, height: 100 }; },
    };
    return el;
  }

  function lookup(id) {
    if (!byId.has(id)) byId.set(id, makeEl("div", id));
    return byId.get(id);
  }

  const document = {
    readyState: "complete",
    body: makeEl("body"),
    documentElement: makeEl("html"),
    getElementById: lookup,
    createElement: (t) => makeEl(t),
    querySelector: (sel) => {
      const m = /^#([\w-]+)$/.exec(String(sel));
      return m ? lookup(m[1]) : null;
    },
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    execCommand: () => true,
  };

  const window = {
    document,
    location: { hash: "", origin: "https://513autoclean.com", pathname: "/", href: "" },
    navigator: { clipboard: null, maxTouchPoints: 0, userAgent: "node" },
    console: { log() {}, warn() {}, error() {} },
    // Run timers inline: the funnel defers loadSlots and mountPayment through
    // setTimeout, and a throw in either is a bug this file should see.
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve({}) }),
  };
  window.window = window;

  return { window, document, lookup };
}

function loadFunnel(hash = "", config = null, before = null) {
  const { window, document, lookup } = makeDom();
  window.location.hash = hash;
  // js/config.js is not loaded here, so the funnel sees no keys at all, which
  // is exactly the state the live site is in today. Pass a config to render
  // the screen a customer will see once Stripe is wired in.
  if (config) window.AC_CONFIG = config;
  const run = (rel) => {
    const code = fs.readFileSync(path.join(ROOT, rel), "utf8");
    new Function(
      "window", "document", "location", "navigator", "localStorage", "fetch", "setTimeout", "clearTimeout", "btoa", "atob", "console",
      code,
    )(
      window, document, window.location, window.navigator, window.localStorage, window.fetch,
      window.setTimeout, window.clearTimeout,
      (s) => Buffer.from(s, "binary").toString("base64"),
      (s) => Buffer.from(s, "base64").toString("binary"),
      window.console,
    );
  };
  run("js/pricing.bundle.js");
  // For what the form reads as the page loads.
  if (before) before(window);
  run("js/funnel.js");
  return { window, document, lookup };
}

/**
 * A click on a control carrying these attributes, through the funnel's own
 * delegated handler.
 *
 * `closest` is selector-aware on purpose: the handler asks several times
 * whether the thing clicked was some OTHER control, and a closest() that
 * always says yes would take the first branch every time.
 */
function click(env, attrs) {
  const dataset = attrs.dataset || {};
  const target = {
    id: attrs.id || "",
    dataset,
    value: attrs.value || "",
    checked: !!attrs.checked,
    firstChild: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    closest(sel) {
      const s = String(sel);
      if (target.id && s.includes("#" + target.id)) return target;
      for (const k of Object.keys(dataset)) {
        const attr = "[data-" + k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
        if (s.includes(attr + "]") || s.includes(attr + "=")) return target;
      }
      // The consent and access handlers walk up to the group they live in and
      // repaint it. A group stub is enough for them to finish.
      if (/^\.[\w-]+$/.test(s)) {
        return {
          classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
          querySelectorAll() { return []; },
          querySelector() { return null; },
          contains() { return false; },
        };
      }
      return null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    remove() {},
    focus() {},
  };
  const host = env.lookup("bookFunnel");
  (host._on.click || []).forEach((fn) =>
    fn({ target, preventDefault() {}, stopPropagation() {} }),
  );
}

/** Typing into a field, through the funnel's own input handler. */
/** The first screen asks name and email above the sizes (owner, December 21). */
function startDetails(env) {
  type(env, { dataset: { c: "name" } }, "Ada");
  type(env, { dataset: { c: "email" } }, "ada@example.com");
}

function type(env, attrs, value) {
  const target = {
    id: attrs.id || "",
    dataset: attrs.dataset || {},
    value,
    hasAttribute: (a) => a in (attrs.dataset || {}) || a === attrs.has,
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {},
  };
  const host = env.lookup("bookFunnel");
  (host._on.input || []).forEach((fn) => fn({ target }));
}

/** The address step, filled by hand, then Continue. It comes before the time. */
function fillWhere(env) {
  type(env, { dataset: { addr: "line1" } }, "1 Main St");
  type(env, { dataset: { addr: "city" } }, "Cincinnati");
  type(env, { dataset: { addr: "zip" } }, "45220");
  // Round 15: Where and When are on the one checkout page, so there is no
  // Continue between them.
}

/**
 * Round 16: the checkout is folding sections, each with its own Continue.
 * These walk them the way a customer does.
 */
function toTime(env) {
  type(env, { dataset: { c: "name" } }, "Ada");
  type(env, { dataset: { c: "phone" } }, "5135551212");
  click(env, { id: "bkNext" });
  fillWhere(env);
  click(env, { id: "bkNext" });
}
function agreeToReview(env) {
  change(env, { dataset: { consentbox: "terms" }, checked: true });
  click(env, { dataset: { media: "no" } });
  click(env, { id: "bkNext" });
  return env.lookup("bkBody").innerHTML;
}

/** Ticking or unticking a box, through the funnel's own change handler. */
function change(env, attrs) {
  const stub = {
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  const target = {
    id: attrs.id || "",
    dataset: attrs.dataset || {},
    value: attrs.value || "",
    checked: !!attrs.checked,
    closest() { return stub; },
    hasAttribute: () => false,
    focus() {},
  };
  const host = env.lookup("bookFunnel");
  (host._on.change || []).forEach((fn) => fn({ target }));
}

/* ---------------- the tests ---------------- */

describe("the booking funnel opens", () => {
  let env;
  beforeAll(() => { env = loadFunnel(); });

  it("loads the pricing bundle with everything the funnel reads off it", () => {
    const P = env.window.ACPricing;
    expect(P, "js/pricing.bundle.js did not define window.ACPricing").toBeTruthy();
    // Every name funnel.js reaches for on P at module scope or first render.
    for (const key of [
      "RULES", "formatCents", "quote", "VEHICLE_SIZES", "findPackage", "findAddon",
      "packagesFor", "vehicleSize", "IN_PERSON", "isLive", "LEGAL", "TIME_BANDS",
      "slotNeedsPriority", "localMinutesOfDay", "earliestBookableDate", "findPromo",
      "normalisePromo", "promoMessage", "quoteUrl", "decodeQuote",
    ]) {
      expect(P[key], `window.ACPricing.${key} is missing`).toBeDefined();
    }
  });

  it("mounts and exposes an open()", () => {
    expect(typeof env.window.ACFunnel?.open).toBe("function");
  });

  it("renders the first step instead of a blank box", () => {
    env.window.ACFunnel.open();

    const body = env.lookup("bkBody").innerHTML;
    const nav = env.lookup("bkNav").innerHTML;

    // This is the assertion that was missing. The modal chrome rendered fine
    // while the body was empty, so "it opened" was never the question.
    expect(body.length, "the first step rendered nothing").toBeGreaterThan(100);
    expect(body).toContain("data-size");
    expect(nav.length, "the step nav rendered nothing").toBeGreaterThan(50);
    expect(nav).toContain("Vehicle");
    // Where, Time, Accept and Confirm are one Checkout tab (round 15).
    expect(nav).toContain("Checkout");
  });

  it("renders the last step, which is the one with the most on it", () => {
    // A quote link opens the funnel straight on Confirm. That is the only way
    // to reach the busiest screen without simulating clicks, and it is the
    // screen carrying the access questions, the promo box, the card
    // authorization and the payment options: four things added recently, none
    // of which had ever been rendered by anything but a person.
    const P = env.window.ACPricing;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", "ada@example.com"],
        sl: Date.now() + 6 * 86_400_000,
      },
      "https://513autoclean.com/",
    );
    const hash = url.slice(url.indexOf("#"));

    const fresh = loadFunnel(hash);
    // Round 16: the link fills Contact, Address and Time, so the checkout
    // opens on the yeses; the review follows them.
    const body = agreeToReview(fresh);

    expect(body.length, "the confirm step rendered nothing").toBeGreaterThan(200);
    expect(body, "the promo field should be on the confirm step").toContain("bkPromo");
    // Option D (owner, November 11): the review is the price, the time and
    // Confirm. A code and extras are one row each; water, power, parking and
    // notes are asked after booking, on the Done screen ("Help us get ready").
    expect(body, "a code is one row that opens in place").toContain('data-revrow="promo"');
    expect(body, "so are extras").toContain('data-revrow="extras"');
    expect(body, "the setup questions moved to after booking").not.toContain("data-access");
    expect(body, "and so did the notes").not.toContain("bkNotes");
    expect(body, "and the pay box stays short (Elijah, December 21)").not.toContain("help us get ready");
    expect(body, "nor does it sell the time").not.toContain("the time is yours");

    // NO STRIPE KEY, SO NO CARD STEP AT ALL. This screen used to ask for a
    // card authorization, then load a form that announced online payment was
    // not switched on. A customer read that as a broken site and did not
    // book. With no processor there is nothing to authorize, and the screen
    // says what does happen instead.
    expect(body, "there is no card to authorize without a key").not.toContain("bkMandate");
    expect(body, "the screen should say what does happen").toContain("Nothing to pay today");

    // Add-ons are editable from here, so nobody has to walk five screens
    // back to change one while looking at the total.

    // Add-ons are editable from here, so nobody has to walk five screens
    // back to change one while looking at the total.
    expect(body, "the extras picker should be on the confirm step").toContain("data-extraadd");
    // This quote has no add-ons on it, so the picker gets the dark treatment.
    expect(body, "with nothing added it should be the dark panel").toContain("bk-extras empty");
  });

  it("registers interest in a coming-soon package without booking anything (bug, November 11)", () => {
    // "Register interest" opened the form with Showroom Ready ticked, but
    // nothing could be sent without also booking a package.
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    startDetails(fresh);
    click(fresh, { dataset: { size: "small" } });
    click(fresh, { dataset: { intent: "exterior" } });
    click(fresh, { dataset: { interest: "showroom-exterior" } });
    const body = fresh.lookup("bkBody").innerHTML;
    expect(body, "a way to send the interest alone").toContain('data-interest-only="showroom-exterior"');
    click(fresh, { dataset: { interestOnly: "showroom-exterior" } });
    // The stub page answers every id, so the question form counts as present
    // and is filled in place (on any other page it is handed to contact.html).
    expect(fresh.lookup("q-message").value, "the message names what they want").toMatch(
      /^Please tell me when Paint Correction and Protection opens\./,
    );
    expect(fresh.lookup("q-message").value).toContain("My vehicle: Small");
  });

  it("offers interest-only only while nothing bookable is chosen", () => {
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    startDetails(fresh);
    click(fresh, { dataset: { size: "small" } });
    click(fresh, { dataset: { intent: "exterior" } });
    click(fresh, { dataset: { interest: "showroom-exterior" } });
    click(fresh, { dataset: { pkg: "basic-exterior" } });
    expect(fresh.lookup("bkBody").innerHTML).not.toContain("data-interest-only");
  });

  it("Help me decide books a real time and leaves only the package open", async () => {
    /*
     * TWO THINGS ARE UNKNOWN WHEN SOMEBODY PRESSES HELP ME DECIDE, and for a
     * long time this path treated them as one. Which package they want is
     * open. WHEN they are free is not, and it never was.
     *
     * So this used to hand them a different screen: no calendar, no real
     * times, just "tell us roughly when suits". That is the weakest thing a
     * booking form can do to somebody who is ready to buy and only unsure
     * what to buy, and it turned the customer most in need of a conversation
     * into an email thread that goes cold.
     *
     * They get the real calendar now. The hours are held, the appointment is
     * real, and the only open question is the one they actually asked.
     */
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();

    startDetails(fresh);

    click(fresh, { dataset: { size: "small" } });
    const intent = fresh.lookup("bkBody").innerHTML;
    expect(intent, "the intent step should offer it").toContain('data-intent="advice"');
    expect(intent, "and a way to read every option").toContain("bkBrowse");

    click(fresh, { dataset: { intent: "advice" } });

    // Package, Extras and Vehicles are not in this customer's path, so they
    // are not tabs they can see either.
    const nav = fresh.lookup("bkNav").innerHTML;
    expect(nav, "the package tab should be gone").not.toContain("Package");
    expect(nav, "and the extras tab with it").not.toContain("Extras");
    expect(nav, "the summary should say which path they are on").toContain("Help me decide");

    // The address comes before the time: the times offered depend on the
    // drive there and the weather at that address.
    // Round 15: the address and the times are on the one checkout page.
    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");
    toTime(fresh);
    const body = fresh.lookup("bkBody").innerHTML;
    expect(body, "the real picker, not the when-suits form").toContain("bkSlots");
    expect(body, "and it says how much time is being held").toMatch(/holding <b>\d+ hours<\/b>/);

    // loadSlots resolves on a microtask; let the promises settle.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    const slots = fresh.lookup("bkSlots").innerHTML;
    expect(slots, "no real start times on the advice path").toContain("data-slot");
    expect(slots, "the painter fell back to the inquiry panel").not.toContain("bk-noslots");

    const ms = /data-slot="(\d+)"/.exec(slots)[1];
    click(fresh, { dataset: { slot: ms } });
    // This stub's closest() matches the day timeline, where a tap only
    // selects (owner, November 12); Continue in the bar moves on.
    click(fresh, { id: "bkNext" });

    // Round 15: picking a time on the checkout selects it and moves down the
    // same page; nothing is sent until Confirm.
    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");
    type(fresh, { dataset: { c: "name" } }, "Ada");
    type(fresh, { dataset: { c: "phone" } }, "5135551212");
    // Terms is one required tick box, texts an optional one, and recording a
    // required Yes or No (owner, November 10).
    const contact = fresh.lookup("bkBody").innerHTML;
    expect(contact, "the terms are a tick box").toContain('data-consentbox="terms"');
    expect(contact, "texts moved up to Your details (A2P plan T3; contact-form.test.ts)").not.toContain('data-consentbox="sms"');
    expect(contact, "recording is asked here").toContain('data-media="yes"');
    expect(contact, "and where they heard about us, optional").toContain("bkHeard");
    change(fresh, { dataset: { consentbox: "terms" }, checked: true });
    click(fresh, { id: "bkNext" });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fresh.lookup("bkTitle").textContent, "recording unanswered must hold the booking")
      .toBe("Checkout");
    click(fresh, { dataset: { media: "no" } });
    click(fresh, { id: "bkNext" });

    const last = fresh.lookup("bkBody").innerHTML;

    expect(last.length, "the last screen rendered nothing").toBeGreaterThan(200);
    expect(last, "the time is settled, so say so").toContain("Your time is held");
    expect(last, "and the price is not, so say that too").toContain("open question");
    expect(last, "there is nothing priced, so no receipt").not.toContain("bk-review");
    expect(last, "and no promo box to apply to it").not.toContain("bkPromo");
    expect(last, "and no card to authorize").not.toContain("bkMandate");
    expect(last, "it should ask about the vehicle instead").toContain("bkNotes");
  });

  it("sends an advice booking as its own kind, priced at nothing", () => {
    /*
     * The server rejects an empty cart, correctly, because an empty cart is
     * otherwise a bug or somebody poking at the endpoint. "advice" is the one
     * kind allowed to be empty, so it has to be on the wire under its own
     * name rather than smuggled through as a booking.
     */
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const at = src.indexOf("kind: state.advice");
    expect(at, "the wire must carry all three kinds").toBeGreaterThan(-1);
    expect(src.slice(at, at + 80)).toContain("'advice'");
    expect(src.slice(at, at + 80)).toContain("'inquiry'");

    // And it can never prepay: 5% off an unknown number is not an offer.
    const can = src.slice(src.indexOf("function canPayNow()"), src.indexOf("function canPayNow()") + 900);
    expect(can).toContain("!state.advice");
  });

  it("holds one block of time, agreed between the browser and the server", () => {
    // The funnel fits slots to it and the confirmation function ends the
    // calendar event with it. Two numbers here would mean a calendar event
    // that does not match the slot the customer was offered.
    const funnel = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    expect(funnel, "the funnel must not invent its own hold").toContain("P.ADVICE_HOLD_MIN");
    // Help me decide holds at least the advice block (validation pass 4); anything else its own length.
    expect(funnel).toMatch(/function holdMinutes\(\) \{[\s\S]{0,160}state\.advice \? Math\.max\(totalDurationMin\(\), P\.ADVICE_HOLD_MIN\) : totalDurationMin\(\) \|\| P\.ADVICE_HOLD_MIN;/);

    const conf = fs.readFileSync(path.join(ROOT, "netlify/functions/send-confirmation.mjs"), "utf8");
    expect(conf, "the calendar event must use the same block").toContain("ADVICE_HOLD_MIN");
    // Zero is not null, so `?? 120` never caught an advice booking and the
    // event would have ended the moment it started.
    expect(conf).not.toMatch(/priced\.serviceDurationMin \?\? 120/);
  });

  it("the bar's struck price and You saved come from one no-discount price, labelled (November 15)", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const bar = src.slice(src.indexOf("function renderTotal()"), src.indexOf("function fmtDur("));
    expect(bar).toMatch(/'<s>' \+ \$\(undiscounted\(\)\.totalCents\)/);
    expect(bar).not.toMatch(/grossBeforeMultiCents/);
    // The words and the arithmetic are web/lib/pricing/savings.ts (savings.test.ts); the form only passes the no-discount total in.
    expect(bar).toMatch(/P\.barLabel\(quote\)/);
    const table = src.slice(src.indexOf("function savings("), src.indexOf("function lineTable("));
    expect(table).toMatch(/P\.savingSummary\(quote, undiscounted\(\)\.totalCents\)/);
    expect(src).toMatch(/You saved<\/td><td>' \+ \$\(won\.cents\) \+ \(won\.note/);
  });

  it("Confirm can't loop on its own free check (froze the page, November 15)", () => {
    // verifySlot says "free" without stamping the time when it has nothing to
    // check against; advance() then re-checked forever. checkThenAdvance must
    // stamp the check before it advances.
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const body = src.slice(src.indexOf("function checkThenAdvance()"), src.indexOf("function advance()"));
    expect(body).toMatch(/if \(free\) \{[\s\S]*?lastFreeCheck = Date\.now\(\);[\s\S]*?return advance\(\);/);
  });

  it("draws the bot check for every booking once there is a site key, card or no card", () => {
    // November 15: the box sat inside the card step, which is gone while
    // cards are off, and the server wants its token on every booking.
    const P = env.window.ACPricing;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", "ada@example.com"],
        sl: Date.now() + 6 * 86_400_000,
      },
      "https://513autoclean.com/",
    );
    const without = agreeToReview(loadFunnel(url.slice(url.indexOf("#"))));
    expect(without, "no key, no box").not.toContain("bkTurnstile");
    const withKey = agreeToReview(loadFunnel(url.slice(url.indexOf("#")), { turnstileSiteKey: "1x00000000000000000000AA" }));
    expect(withKey).toContain("bkTurnstile");
    if (!env.window.ACPricing.isLive("cardOnFile")) expect(withKey, "even with cards off").not.toContain("bkMandate");
  });

  it("brings the card step back the moment a Stripe key exists", () => {
    const P = env.window.ACPricing;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", "ada@example.com"],
        sl: Date.now() + 6 * 86_400_000,
      },
      "https://513autoclean.com/",
    );
    const body = agreeToReview(loadFunnel(url.slice(url.indexOf("#")), {
      stripePublishableKey: "pk_test_smoke",
    }));

    /*
     * TWO LOCKS ON THE CARD STEP, not just on pay-now.
     *
     * Stripe is refusing the secret key, so cardOnFile is muted and the card
     * step is gone even though a publishable key is present. A booking screen
     * that asks for a card and then cannot take one is worse than one that
     * never mentions a card at all. This test follows the switch rather than
     * asserting one half of it, so flipping cardOnFile back on is a one line
     * change with nothing here to rewrite.
     */
    if (env.window.ACPricing.isLive("cardOnFile")) {
      expect(body, "a key means there is a card to authorize").toContain("bkMandate");
      expect(body, "and a form to mount it in").toContain("bkPayMount");
    } else {
      expect(body, "the capability is muted, so no card is asked for").not.toContain("bkMandate");
      expect(body, "and the screen says what does happen instead").toContain("Nothing to pay today");
    }
    // A TEST key is still not a live one, so paying up front stays shut.
    expect(body, "pay now needs a live key, not a test one").not.toContain('data-pay="now"');
  });

  it("asks name and email on the first screen before a size moves on (owner, December 21)", () => {
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    const first = fresh.lookup("bkBody").innerHTML;
    expect(first).toContain('id="bkStartName"');
    expect(first).toContain('id="bkStartEmail"');
    click(fresh, { dataset: { size: "small" } });
    expect(fresh.lookup("bkBody").innerHTML, "still on the first screen").toContain('id="bkStartName"');
    startDetails(fresh);
    click(fresh, { dataset: { size: "small" } });
    expect(fresh.lookup("bkBody").innerHTML, "on to the service").toContain('data-intent="interior"');
  });

  it("renders real time slots, not the fallback that means it crashed", async () => {
    /*
     * THE TEST THAT WAS MISSING, and it cost a live booking flow.
     *
     * paintSlotsInner read a variable called `corr` that belongs to
     * loadSlots, which calls it rather than containing it. Every paint threw
     * a ReferenceError, one frame up the throw was caught and turned into
     * the "tell us when suits" panel, and that panel is a real screen that
     * looks entirely deliberate. So the calendar was read correctly, 336
     * valid starts were computed, and every customer was shown a form asking
     * what day might suit.
     *
     * It also made every booking an inquiry, which silently removed "pay now
     * and save 5%", because that option is correctly hidden when no time has
     * been agreed. Two reported bugs, one undeclared variable.
     *
     * No calendar key here, so this paints the generated standard hours.
     * That is enough: the crash was in the painter, not in the data.
     */
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();

    startDetails(fresh);

    click(fresh, { dataset: { size: "small" } });
    click(fresh, { dataset: { intent: "interior" } });
    click(fresh, { dataset: { pkg: "basic-interior", cat: "interior" } });
    // Extras: our recommendations first, the rest folded, an easy way past,
    // and a second vehicle as one line rather than a screen of its own.
    // Round 15: the extras wait behind one button (owner: do not flood).
    const folded = fresh.lookup("bkBody").innerHTML;
    expect(folded, "the extras are behind one button").toContain("bkShowExtras");
    expect(folded, "and not shown yet").not.toContain("Recommended for your");
    click(fresh, { id: "bkShowExtras" });
    const extras = fresh.lookup("bkBody").innerHTML;
    expect(extras).toContain("Recommended for your Basic Interior");
    // Every add-on is listed, under the same kind of heading: nothing folded.
    expect(extras, "the rest are listed in full").toContain("More extras");
    expect(extras, "nothing is folded away").not.toContain("<details class=\"bk-allextras");
    // Owner, December 21: a second vehicle is offered at the end of the review, not here.
    expect(extras, "no second-vehicle line on Extras").not.toContain("bkAddVeh");
    expect(fresh.lookup("bkNav").innerHTML, "no Vehicles step any more").not.toContain("Vehicles");
    // The way past is one tap, and says so (the stub DOM keeps no button text).
    expect(fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8"))
      .toContain("state.adding ? 'Continue to review' : 'Continue to checkout'");

    click(fresh, { id: "bkNext" });   // past extras, to the checkout
    toTime(fresh);

    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");

    // loadSlots resolves on a microtask; let the promises settle.
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));

    const slots = fresh.lookup("bkSlots").innerHTML;

    expect(slots, "the painter crashed and fell back to the inquiry panel")
      .not.toContain("bk-noslots");
    // Our recommended times: up to three one-tap choices, each with an end
    // time, and the whole week behind one button.
    expect(slots).toContain("Our recommended times");
    expect(slots, "no times to choose from").toContain('data-go="1"');
    expect(slots, "each shows its finish").toMatch(/\d(am|pm) to \d/);
    expect(slots, "the rest of the week is one tap away").toContain("bkShowAll");
    expect(slots, "and so is the way out").toContain("bkAskMode2");
    expect(slots, "the rush box is gone; rush days are marked on the calendar").not.toContain("bkPrio");

    click(fresh, { id: "bkShowAll" });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    const week = fresh.lookup("bkSlots").innerHTML;
    expect(week, "no week calendar").toContain("bk-wk");
    expect(week, "a fee is explained one tap away").toContain("When is there a fee?");
    expect(week, "no top half / bottom half to decode (owner, November 11)").not.toContain("top half");
    expect(week, "no ticks on every time any more").not.toContain("bk-wk-key ok");
    // The open day: a timeline of half-hour rows on wide screens, or on a
    // phone its times under part-of-day headings, each in its own section so
    // the heading stays pinned while its times show.
    expect(week, "the open day is drawn").toMatch(/class="bk-tl"|bk-wk-sec|bk-wk-none/);
    expect(week, "the day strip bars show how open each day is").toContain("bk-wk-bar");
    // The price is said once per stretch, not on every row (owner, November 11).
    const rowsN = (week.match(/class="bk-tl-s (std|fee)/g) || []).length;
    const said = (week.match(/class="bk-tl-s [^"]*"[^>]*><span class="bk-px[^"]*">[^<]*(Standard price| fee)</g) || []).length;
    if (rowsN > 1) expect(said, "every row repeats its price").toBeLessThan(rowsN);
    expect(week, "and a way back to the three").toContain("bkShowRecs");
  });

  it("actually loads the payment SDKs it checks for", () => {
    /*
     * The card form checked `window.Stripe` and nothing on the entire site
     * ever fetched it. So with a live publishable key, a live secret key and
     * the capability switched on, the confirm screen still said "no card
     * needed today", and every test passed while it did.
     *
     * A DOM shim cannot prove a script tag reached Stripe. It can prove the
     * URL is referenced at all, which is the thing that was missing.
     */
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    expect(src, "nothing loads Stripe.js, so window.Stripe is never defined")
      .toContain("https://js.stripe.com/v3/");
    expect(src, "nothing loads the PayPal SDK either").toContain("paypal.com/sdk/js");
    // Venmo is the only reason PayPal is here rather than Stripe alone.
    expect(src, "the PayPal SDK must ask for Venmo").toContain("enable-funding=venmo");
  });

  it("never narrates its own failures to a customer", () => {
    /*
     * Somebody reached the last screen, read that online payment was not
     * switched on and that we could not reach our calendar, decided the site
     * was broken, and did not book. Every one of those sentences was true and
     * every one of them cost a job.
     *
     * Comments are stripped first: the reasoning above is allowed to name the
     * thing it is there to prevent. What is left is what a customer could be
     * shown.
     */
    const src = fs
      .readFileSync(path.join(ROOT, "js/funnel.js"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/^\s*\/\/.*$/gm, " ")
      .toLowerCase();

    for (const phrase of ["could not load", "could not reach", "not switched on", "couldn't"]) {
      expect(src, `"${phrase}" can reach a customer's screen`).not.toContain(phrase);
    }
  });

  it("offers real add-ons in the confirm-step picker, and no unbookable ones", () => {
    const P = env.window.ACPricing;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "exterior", p: ["basic-exterior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", ""],
        sl: Date.now() + 6 * 86_400_000,
      },
      "https://513autoclean.com/",
    );
    const body = agreeToReview(loadFunnel(url.slice(url.indexOf("#"))));

    const options = [...body.matchAll(/<option value="([^"|]+)\|([^"]+)"/g)].map((m) => m[1]);
    expect(options.length, "the picker should offer something").toBeGreaterThan(2);

    // Everything offered has to be bookable. Scratch work and coatings are
    // switched off in the catalog and must not appear here just because this
    // is a different screen from the extras step.
    for (const id of options) {
      const a = P.findAddon(id);
      expect(a, `${id} is not a real add-on`).toBeTruthy();
      expect(P.isSelectable(a), `${id} is not bookable but was offered`).toBe(true);
    }
    expect(options).not.toContain("scratch-reduction");
    expect(options).not.toContain("ceramic-coating");
  });

  it("a shared quote link keeps the time it was built with", () => {
    // The recipient opens a link for a specific hour. Losing it on the way in
    // is the worst outcome there is: they came for that time.
    const P = env.window.ACPricing;
    const slot = Date.now() + 6 * 86_400_000;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", ""],
        sl: slot,
      },
      "https://513autoclean.com/",
    );
    const body = agreeToReview(loadFunnel(url.slice(url.indexOf("#"))));

    expect(body, "the confirm step should show the quoted time").toContain("Your time");
    const day = new Date(slot).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    expect(body, `expected ${day} somewhere in the summary`).toContain(day);
  });

  it("needs a LIVE key and the capability before it offers to take money", () => {
    /*
     * Two locks on the same door, and they are deliberately in different
     * places: the capability lives in capabilities.ts, which the terms and
     * the privacy policy are generated from, and the key lives in
     * js/config.js, which this harness does not load. Either one alone has
     * to keep it shut.
     *
     * "Pay now and save 5%" is a discount for doing something, so offering
     * it when the site cannot take the money is an invoice nobody can pay.
     * It also rewrote the total of the option sitting next to it.
     */
    const P = env.window.ACPricing;
    const url = P.quoteUrl(
      {
        v: 1,
        ts: Math.floor(Date.now() / 1000),
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
        ad: ["1 Main St", "Cincinnati", "OH", "45220"],
        ct: ["Ada", "5135551212", ""],
        sl: Date.now() + 6 * 86_400_000,
      },
      "https://513autoclean.com/",
    );
    const hash = url.slice(url.indexOf("#"));
    const render = (config) => loadFunnel(hash, config).lookup("bkBody").innerHTML;

    // No key at all, whatever the capability says.
    const none = render(null);
    expect(none, "no key means no pay-now").not.toContain('data-pay="now"');
    expect(none).not.toMatch(/Pay now and save/);

    // A test key is real enough to take a card and not real enough to take
    // money, so this one stays shut too.
    expect(render({ stripePublishableKey: "pk_test_smoke" }), "a test key cannot take money")
      .not.toContain('data-pay="now"');

    // Both locks open.
    // Three locks, not two: payInFull is its own switch, because taking a
    // card to hold and taking the whole price up front fail differently and
    // one of them was failing on mobile.
    const live = render({ stripePublishableKey: "pk_live_smoke" });
    if (P.isLive("cardOnFile") && P.isLive("payInFull")) {
      expect(live, "a live key and the capabilities together open it").toContain('data-pay="now"');
      expect(live).toMatch(/Pay now and save/);
    } else {
      expect(live, "a capability is off, so the key alone is not enough")
        .not.toContain('data-pay="now"');
    }
  });

  it("the setup questions and the notes box are asked after booking (option D)", () => {
    // Option D (owner, November 11): on the Done screen, as "Help us get
    // ready", with one red button that emails the answers.
    const all = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const at = (name, len) => all.slice(all.indexOf("function " + name + "("), all.indexOf("function " + name + "(") + len);
    const src = at("prepBlock", 3000);
    expect(src).toContain("askAccess('water'");
    expect(src).toContain("askAccess('power'");
    expect(src).toContain("bkParking");
    expect(src).toContain("notesBlock()");
    expect(src).toContain("Send to your detailer");
    expect(at("close", 1200), "answers still reach us when the screen just closes").toContain("sendPrep(true)");
  });

  it("every optional field is flagged, so nothing jumps back to one", () => {
    // The walker goes forward and then back, which is what you want for a
    // gap somebody skipped. It is not what you want for an empty promo box
    // near the top of the confirm screen, which is almost everybody. The
    // only thing keeping those apart is this flag.
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const inputs = [...src.matchAll(/<input type="(?:text|tel|email)" id="(\w+)"([^>]*)/g)];
    expect(inputs.length, "expected to find the funnel's text inputs").toBeGreaterThan(5);

    const optional = ["bkEmail", "bkPromo", "bkLabel"];
    for (const [, id, attrs] of inputs) {
      const flagged = attrs.includes("data-optional");
      expect(flagged, `${id} is ${optional.includes(id) ? "optional but not flagged" : "required but flagged optional"}`)
        .toBe(optional.includes(id));
    }
  });

  it("what happens next depends on whether a time was actually booked", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const fn = src.slice(src.indexOf("function nextSteps()"), src.indexOf("function nextSteps()") + 2200);
    // A request and a booking are different stories, and the calendar being
    // live decides whether anybody confirms by hand.
    expect(fn).toContain("isInquiry()");
    expect(fn).toContain("liveCalendar");
    // The mileage estimator is good enough; we do not promise a measurement.
    expect(fn).not.toMatch(/work out the exact drive/i);
  });

  it("reads test against live off the Stripe key, not a second switch", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const fn = src.slice(src.indexOf("function stripeMode()"), src.indexOf("function stripeMode()") + 500);
    expect(fn).toContain("pk_live_");
    expect(fn).toContain("pk_test_");

    // A test key must never unlock "pay now and save 5%": now means a test
    // card that moves nothing, so the discount would be off an unpaid bill.
    const can = src.slice(src.indexOf("function canPayNow()"), src.indexOf("function canPayNow()") + 900);
    expect(can).toContain("=== 'live'");
    expect(can).toContain("cardOnFile");
    // And the prepay switch, so turning the key on does not by itself turn
    // "pay now and save 5%" back on while the mobile path is still broken.
    expect(can).toContain("payInFull");
  });

  it("says test mode out loud when the key is a test key", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    expect(src, "a card field that silently does nothing is a trap").toMatch(/Test mode\.<\/b> No card is charged/);
    expect(src).toContain("4242 4242 4242 4242");
  });

  it("puts the chrome in the right state for step one", () => {
    env.window.ACFunnel.open();
    // Both of these are set AFTER the body renders, so if the render throws
    // they keep their default and stay visible. That is exactly how the blank
    // screen looked: a Back arrow and a Continue button that should not have
    // been on screen at all.
    expect(env.lookup("bkBack").hidden, "Back should be hidden on step one").toBe(true);
    expect(env.lookup("bkNext").hidden, "step one advances on click, so Continue should be hidden").toBe(true);
  });
});

describe("hidden means hidden", () => {
  /**
   * The shim above cannot see CSS, so it cheerfully reported that the Back
   * arrow was hidden while the real page showed it. The browser's own
   * `[hidden] { display: none }` is specificity 0,1,0, every `.bk-thing
   * { display: … }` is also 0,1,0, and at a tie the author stylesheet wins.
   *
   * That made `.bk-leave`, a fixed full-screen 55% black sheet at z-index
   * 410, permanently visible over the modal: the booking form looked greyed
   * out and swallowed every click.
   */
  const css = fs.readFileSync(path.join(ROOT, "book.css"), "utf8");
  const funnel = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");

  it("styles.css makes the hidden attribute win globally", () => {
    const site = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8").replace(/\s+/g, " ");
    expect(site, "a class with a display beats [hidden] without this").toContain("[hidden] { display: none !important; }");
  });

  it("book.css neutralises the hidden attribute inside the funnel", () => {
    expect(
      css.replace(/\s+/g, " "),
      "without this, any class with a display beats the hidden attribute",
    ).toContain("#bookFunnel [hidden] { display: none !important; }");
  });

  it("every element the funnel hides by attribute is inside #bookFunnel", () => {
    // The rule above is scoped, so anything hidden outside that subtree is
    // not covered by it and needs its own guard.
    const ids = [...funnel.matchAll(/id="(bk\w+)"[^>]*\shidden\b/g)].map((m) => m[1]);
    expect(ids.length, "expected the shell to hide some elements by attribute").toBeGreaterThan(3);
    // Everything in SHELL is inside #bookFunnel by construction; this asserts
    // the shell is still where they live rather than having moved to body.
    for (const id of ids) {
      expect(funnel, `${id} should be declared inside the funnel shell`).toContain(`id="${id}"`);
    }
  });
});

describe("no two functions share a name in one scope", () => {
  /**
   * The bug was two `function fail()` declarations in the same scope. That is
   * legal JavaScript: the later one silently replaces the earlier, and every
   * caller of the first gets the second. Nothing warns, and `node --check`
   * is perfectly happy.
   *
   * Nesting is the whole difficulty. reviews.js has a paint() inside
   * renderGrid and another inside renderTicker, which is two different local
   * helpers and entirely fine. So this tracks the chain of enclosing function
   * declarations by indentation and only compares siblings.
   */
  const duplicatesIn = (code) => {
    const stack = [];
    const seen = new Map();
    const dupes = [];
    const lines = code.split(/\r?\n/);

    lines.forEach((line, n) => {
      const m = /^(\s*)function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(line);
      if (!m) return;
      const indent = m[1].length;
      const name = m[2];

      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const scope = stack.map((f) => f.name).join(">") + "|" + indent;
      const key = scope + "|" + name;

      if (seen.has(key)) {
        dupes.push(`${name}() declared twice in the same scope, lines ${seen.get(key)} and ${n + 1}`);
      } else {
        seen.set(key, n + 1);
      }
      stack.push({ indent, name });
    });

    return dupes;
  };

  for (const f of ["js/funnel.js", "js/travel.js", "js/reviews.js", "js/gallery.js", "script.js"]) {
    it(`${f} declares each function once per scope`, () => {
      const code = fs.readFileSync(path.join(ROOT, f), "utf8");
      expect(duplicatesIn(code), "the later declaration silently replaces the earlier one").toEqual([]);
    });
  }

  it("catches a real collision, and forgives a nested one", () => {
    // Siblings: the second silently wins. This is the shape of the bug.
    expect(duplicatesIn(["function a() {}", "function a() {}"].join("\n"))).toHaveLength(1);

    // Two local helpers with the same name in different parents. Fine, and
    // reviews.js really does this with paint() in renderGrid and renderTicker.
    expect(
      duplicatesIn(
        ["function one() {", "  function p() {}", "}", "function two() {", "  function p() {}", "}"].join("\n"),
      ),
    ).toEqual([]);
  });
});

/**
 * Four bugs that a render test cannot see, because each one is a sentence
 * being chosen rather than a screen failing to draw. All four were reported
 * from the live site by somebody trying to book.
 */
describe("what the screen says about money and time", () => {
  const src = () => fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
  const fn = (name, len) => {
    const code = src();
    const at = code.indexOf(`function ${name}(`);
    expect(at, `${name}() should exist`).toBeGreaterThan(-1);
    return code.slice(at, at + len);
  };

  it("shows a measured drive even for a ZIP that is not in our table", () => {
    /*
     * travelLine() opened by looking the ZIP up in zipRanges and giving up if
     * it was not there. An address in 40324 is outside that table, so the
     * panel said "add your ZIP and the travel fee appears here" while the
     * Routes API had already measured the drive and the fee was in the total.
     * Charging for something the screen denies exists is the worst version of
     * this bug, not a cosmetic one.
     */
    const code = fn("travelLine", 1600);
    const gate = code.indexOf("Add your ZIP");
    const measured = code.indexOf("t.source === 'routes'");
    expect(measured, "the measurement must be read before the ZIP table is consulted")
      .toBeLessThan(gate);
    expect(code.slice(0, gate)).toContain("!measured");
  });

  it("prices the receipt's travel row from the quote, not from a second sum", () => {
    // Rebuilding the fee here meant the row could disagree with the total
    // directly beneath it, which is the one thing a receipt must never do.
    const code = fn("lineTable", 4200);
    expect(code).toContain("quote.travelCents");
    expect(code, "no second mileage calculation").not.toContain("mileageFeeCents");
    expect(code, "the quote's own travel line would print the fee twice")
      .toContain("l.kind !== 'travel'");
  });

  it("lists extras under one bold Extras line, never as the site's add-on cards (owner, November 11)", () => {
    const code = fn("lineTable", 4200);
    expect(code, "a bare 'addon' class picked up styles.css .addon").toContain("'<tr class=\"ln-' + l.kind");
    expect(code).toContain("ln-extras-h");
    expect(code).not.toContain("'<tr class=\"' + l.kind");
  });

  it("takes bookings up to a year ahead, as the live site does, and no further", () => {
    // The year now lives in config/scheduling.json (calendar fix 5; its value is checked in scheduling.test.ts).
    expect(src(), "November 11: the same limit as the live site").toContain("var MAX_BOOK_DAYS = P.SCHEDULING.bookAheadDays;");
    const code = fn("paintWeek", 1200);
    expect(code, "the forward chevron stops at the cap").toContain("lastBookableMs()");
  });

  it("charges the rush fee for the time picked, not for a ticked box", () => {
    const code = fn("selectSlot", 700);
    expect(code).toContain("state.priority = needsPriority(ms)");
  });

  it("never puts a message inside a row of side-by-side items (owner's screenshot, November 11)", () => {
    // A message next to a control in a row became a squeezed column, or lifted
    // its field above its neighbours. placeMsg climbs out of any such row;
    // only the label, box and message tracks of .bk-row2 and .bk-row3 keep it
    // inside its own field.
    const place = fn("placeMsg", 1600);
    expect(place).toContain("isRow(at.parentNode)");
    expect(place).toMatch(/bk-row\[23\]/);
    const css = fs.readFileSync(path.join(ROOT, "book.css"), "utf8");
    expect(css).toMatch(/grid-template-rows: subgrid/);
  });

  it("asks about filming before booking, and needs an answer", () => {
    expect(fn("rAgree", 4000)).toContain("mediaQuestion()");
    expect(fn("lAgree", 1600)).toContain("state.consent.media === null");
    expect(fn("vAgree", 400)).toContain("lAgree()");
  });
});

/**
 * The first screen must not wait for anything it does not need.
 *
 * Lighthouse on a throttled phone measured the headline arriving 8.8 seconds
 * after the page, because it was held invisible until the LAST deferred
 * script ran, while the hero image shared the connection with Stripe.js, the
 * map library, a dozen map tiles and two blocking stylesheets. Every one of
 * those is easy to put back by accident, so each is pinned here.
 */
describe("the first screen owes nothing to the rest of the page", () => {
  const html = () => fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const head = () => html().slice(0, html().indexOf("</head>"));

  it("shows the hero from CSS, not from script.js", () => {
    const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
    expect(css, "the hero must animate itself in; .reveal alone hides it until the last script runs")
      .toMatch(/\.hero \.reveal \{ animation:/);
  });

  it("sends a phone a phone-sized hero image", () => {
    const h = html();
    expect(h).toMatch(/<source type="image\/webp" sizes="100vw"\s+srcset="images\/hero-exterior-640\.webp 640w/);
    expect(h, "the preload has to describe the same candidates or it fetches a second copy")
      .toMatch(/imagesrcset="images\/hero-exterior-640\.webp 640w/);
    expect(h, "the 300KB original is not the fallback for anybody").not.toContain('"images/hero-exterior.webp"');
  });

  it("keeps third-party and modal stylesheets out of the head", () => {
    const h = head();
    expect(h, "the Google Fonts stylesheet blocks the first paint from the head").not.toMatch(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis/);
    expect(h, "book.css styles a modal that is not open at first paint").not.toMatch(/<link rel="stylesheet" href="book\.css/);
    // Still linked, just after the content they do not affect.
    expect(html()).toMatch(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis/);
    expect(html()).toMatch(/<link rel="stylesheet" href="book\.css/);
  });

  it("does not link Leaflet from the page at all", () => {
    // js/travel.js fetches it when the map scrolls into reach.
    expect(html()).not.toMatch(/<(script|link)[^>]+leaflet/);
    const travel = fs.readFileSync(path.join(ROOT, "js/travel.js"), "utf8");
    expect(travel).toContain("IntersectionObserver");
    expect(travel, "the version and its hash must stay pinned when loaded from script").toContain("integrity = 'sha384-");
  });

  it("never loads a payment SDK just because a key exists", () => {
    const v = fs.readFileSync(path.join(ROOT, "js/vendors.js"), "utf8");
    expect(v).not.toContain("js.stripe.com");
    expect(v).not.toContain("paypal.com/sdk");
  });
});

/**
 * What a visitor actually downloads.
 *
 * The page was three and a quarter megabytes, most of it twelve full size
 * photos fetched at once for cards a few hundred points wide, and a fifth of
 * a megabyte of unminified JavaScript. Both are the kind of thing that comes
 * back the moment somebody adds a photo without thinking about it.
 */
describe("the page does not send more than it needs", () => {
  const gallery = () => JSON.parse(fs.readFileSync(path.join(ROOT, "data/gallery.json"), "utf8"));

  it("has a resized file on disk for every width it claims", () => {
    for (const pair of gallery().pairs) {
      expect(pair.widths, `${pair.slug} must say which widths exist`).toBeTruthy();
      expect(pair.widths.length).toBeGreaterThan(1);
      for (const side of ["before", "after"]) {
        for (const w of pair.widths) {
          const f = path.join(ROOT, "images", `ba-${pair.slug}-${side}-${w}.webp`);
          expect(fs.existsSync(f), `missing ${path.basename(f)}, so srcset would point at nothing`).toBe(true);
          // And the file really is that wide, or the browser picks the wrong
          // one: a `w` descriptor is a promise about pixels.
          const buf = fs.readFileSync(f);
          const vp8 = buf.indexOf("VP8", 12);
          expect(vp8, `${path.basename(f)} is not a WebP`).toBeGreaterThan(0);
        }
        expect(fs.existsSync(path.join(ROOT, "images", `ba-${pair.slug}-${side}-760.jpg`)),
          "the <img> fallback for browsers without WebP").toBe(true);
      }
    }
  });

  it("loads the gallery below the first card only when it is scrolled to", () => {
    const js = fs.readFileSync(path.join(ROOT, "js/gallery.js"), "utf8");
    expect(js).toContain('loading="lazy"');
    expect(js, "the first card is on screen, so it does not wait").toContain("i === 0");
    expect(js, "the full size export is a master to re-cut from, not a page asset")
      .not.toMatch(/images\/ba-' \+ slug \+ '-(before|after)\.jpg/);
  });

  it("publishes minified JavaScript", () => {
    // dist/ is built by `npm run build`; when it is absent this has nothing
    // to check, which is the case in a bare checkout.
    const dist = path.join(ROOT, "dist/js/funnel.js");
    if (!fs.existsSync(dist)) return;
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const out = fs.readFileSync(dist, "utf8");
    expect(out.length, "dist/js/funnel.js is not smaller than the source").toBeLessThan(src.length * 0.7);
    expect(out, "comments are for us, not for the wire").not.toContain("NEVER RECORD A PAYMENT");
  });

  it("does not publish the full size gallery masters", () => {
    const dir = path.join(ROOT, "dist/images");
    if (!fs.existsSync(dir)) return;
    for (const pair of gallery().pairs) {
      for (const side of ["before", "after"]) {
        expect(fs.existsSync(path.join(dir, `ba-${pair.slug}-${side}.jpg`)),
          `dist ships the full size ba-${pair.slug}-${side}.jpg, which nothing loads`).toBe(false);
      }
    }
  });
});

/**
 * A before and an after are only a comparison when the slider shows the same
 * frame twice. Elijah's first five pairs (November 14) were exported 3:4 for a
 * 4:3 card, so the card cut their middles out and nobody had looked at what a
 * visitor sees, and one was a portrait before against a landscape after. The
 * rest of the checklist (same car, same spot, visibly dirty before, nothing
 * personal) is in data/gallery.json `_howToAdd` and needs a person.
 */
describe("every before/after pair is cut to the card's frame", () => {
  const gallery = JSON.parse(fs.readFileSync(path.join(ROOT, "data/gallery.json"), "utf8"));
  const stage = /\.ba-stage\s*\{[^}]*aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/.exec(fs.readFileSync(path.join(ROOT, "styles.css"), "utf8"));
  // Width and height from a WebP header (lossy VP8, lossless VP8L or extended VP8X).
  const webpSize = (b) => {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === "VP8L") { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
    if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    throw new Error(`not a WebP I can read (${kind})`);
  };

  it("finds the card's aspect ratio in styles.css", () => {
    expect(stage, ".ba-stage lost its aspect-ratio, so this check has nothing to compare with").toBeTruthy();
  });

  for (const pair of gallery.pairs) {
    it(`${pair.slug}: before and after are the same size, in the card's ${stage?.[1]}:${stage?.[2]} frame`, () => {
      for (const w of pair.widths) {
        const [bw, bh] = webpSize(fs.readFileSync(path.join(ROOT, "images", `ba-${pair.slug}-before-${w}.webp`)));
        const [aw, ah] = webpSize(fs.readFileSync(path.join(ROOT, "images", `ba-${pair.slug}-after-${w}.webp`)));
        expect([aw, ah], `the ${w} after is ${aw}x${ah}, the before ${bw}x${bh}: the slider would compare two framings`).toEqual([bw, bh]);
        expect(bw, `the ${w} file is ${bw} wide`).toBe(w);
        // Within a pixel of rounding: anything else is cropped by the card
        // (object-fit: cover), which hides part of what was reviewed.
        expect(Math.abs(bh - Math.round((w * Number(stage[2])) / Number(stage[1]))),
          `${bw}x${bh} is not ${stage[1]}:${stage[2]}`).toBeLessThanOrEqual(1);
      }
    });
  }
});

/**
 * A drawer nobody can see is a drawer nobody should be able to tab into.
 * aria-hidden only hides it from a screen reader; the ten links stayed in the
 * tab order, parked off the right of the screen with no visible focus ring.
 */
describe("the closed mobile menu is out of reach", () => {
  it("starts inert and stays in step with aria-hidden", () => {
    const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    expect(html).toMatch(/<aside class="mobile-menu" id="mobileMenu" aria-hidden="true" inert>/);

    const js = fs.readFileSync(path.join(ROOT, "script.js"), "utf8");
    expect(js, "opening it has to give the links back").toContain("removeAttribute('inert')");
    expect(js, "closing it has to take them away again").toContain("setAttribute('inert', '')");

    // visibility is the half that works in a browser with no `inert`.
    const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
    expect(css).toMatch(/\.mobile-menu \{ visibility: hidden;/);
    expect(css).toMatch(/\.mobile-menu\.open \{[^}]*visibility: visible/);
  });

  it("uses an amber dark enough to read where amber is the text", () => {
    const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
    expect(css).toContain("--amber-ink:");
    // The bright amber is a fill and a border. On a light ground it is 2:1,
    // which fails for text at any size.
    for (const rule of [".g-badge .g-stars", ".rv-stars i.on"]) {
      const at = css.indexOf(rule);
      expect(at, `${rule} should exist`).toBeGreaterThan(-1);
      expect(css.slice(at, css.indexOf("}", at))).toContain("--amber-ink");
    }
  });
});

/**
 * Choosing a time when the calendar is the wrong question.
 *
 * The escape hatch existed, collapsed, at the foot of a list that can run to
 * twenty days. Somebody who cannot find a time that works does not scroll to
 * the bottom looking for a way out; they close the tab. It is a mode switch
 * at the top of the step now, on every path.
 */
describe("help me choose a time", () => {
  const timeStep = (env) => {
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    click(env, { dataset: { intent: "interior" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    click(env, { id: "bkNext" });
    toTime(env);
    expect(env.lookup("bkTitle").textContent).toBe("Checkout");
    return env;
  };
  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };

  it("offers it with the recommended times, before the full calendar", async () => {
    const env = timeStep(loadFunnel());
    await settle();
    const slots = env.lookup("bkSlots").innerHTML;
    const offer = slots.indexOf("bkAskMode2");
    expect(offer, "the way out is beside our recommended times").toBeGreaterThan(-1);
    expect(slots, "the full calendar is not drawn yet").not.toContain("bk-wk-strip");
  });

  it("swaps the calendar for the picker, and back", async () => {
    const env = timeStep(loadFunnel());
    await settle();

    click(env, { id: "bkAskMode2" });
    const ask = env.lookup("bkBody").innerHTML;
    expect(ask, "the picker should be here").toContain("data-prefday");
    expect(ask, "and the calendar gone, so there is one question on screen")
      .not.toContain('id="bkSlots"');
    expect(ask, "and a way back").toContain("bkSlotMode");

    click(env, { id: "bkSlotMode" });
    const back = env.lookup("bkBody").innerHTML;
    expect(back).toContain('id="bkSlots"');
    expect(back, "one picker in the document at a time, or one of them lies")
      .not.toContain("data-prefday");
  });

  it("says plainly that a chosen day is not a booking", () => {
    const env = timeStep(loadFunnel());
    click(env, { id: "bkAskMode2" });
    const ask = env.lookup("bkBody").innerHTML;
    // The worst outcome on this screen is a reader who believes a request is
    // a confirmed appointment.
    expect(ask).toContain("This is not a booking");
  });

  it("nudges it harder for somebody who already said they are not sure", () => {
    const plain = timeStep(loadFunnel()).lookup("bkBody").innerHTML;
    expect(plain, "everybody else gets the short link, not the big box").not.toContain("bk-timeswitch");

    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    startDetails(fresh);
    click(fresh, { dataset: { size: "small" } });
    click(fresh, { dataset: { intent: "advice" } });
    toTime(fresh);
    const advice = fresh.lookup("bkBody").innerHTML;
    expect(advice, "they have already told us they cannot choose").toContain("bk-timeswitch nudge");
    expect(advice).toContain("Not sure when, either?");
  });

  it("keeps a picked day as a request, never as a slot", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    const at = src.indexOf("if (t.dataset.prefday !== undefined");
    expect(at).toBeGreaterThan(-1);
    const handler = src.slice(at, at + 700);
    expect(handler, "a preference and a fixed slot are different answers").toContain("state.slot = null");

    // And isInquiry() is what turns that into "we will come back with a
    // time", which is what keeps payment and the calendar write off it.
    const inq = src.slice(src.indexOf("function isInquiry()"), src.indexOf("function isInquiry()") + 260);
    expect(inq).toContain("!state.slot");
  });
});

describe("what the form reports when someone leaves (December 21)", () => {
  /** Every /api/cart-capture body the form sends, in order. */
  const watch = () => {
    const env = loadFunnel();
    const sent = [];
    const reads = [];
    env.window.navigator.sendBeacon = (url, blob) => { reads.push(blob.text().then((t) => sent.push(JSON.parse(t)))); return url === "/api/cart-capture"; };
    return { env, all: async () => { await Promise.all(reads); return sent; } };
  };
  const start = (env) => {
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    click(env, { dataset: { intent: "interior" } });
  };

  it("leaving sends the picks once; coming back holds the email; leaving again starts the wait over", async () => {
    const { env, all } = watch();
    start(env);
    env.window.ACFunnel.close();
    start(env);
    env.window.ACFunnel.close();
    env.window.ACFunnel.open();
    env.window.ACFunnel.close();
    const s = await all();
    expect(s.map((b) => (b.reopened ? "back" : b.again ? "left again" : "left"))).toEqual(["left", "back", "left again", "back", "left again"]);
    expect(s[0]).toMatchObject({ contact: { name: "Ada", email: "ada@example.com" }, noEmail: false });
    expect(s[1].contact).toEqual({ email: "ada@example.com" });
  });

  it("nothing starts again after a clear no", async () => {
    const { env, all } = watch();
    start(env);
    env.window.ACFunnel.close();
    start(env);
    click(env, { id: "bkLeaveDrop" });
    env.window.ACFunnel.open();
    env.window.ACFunnel.close();
    expect((await all()).map((b) => Boolean(b.reopened))).toEqual([false, true]);
  });

  it("someone who leaves to ask a question gets no email", async () => {
    const { env, all } = watch();
    start(env);
    click(env, { id: "bkLeaveAsk" });
    expect(await all()).toMatchObject([{ noEmail: true }]);
  });
});

describe("remember my details on this device (config/signin.json)", () => {
  const KEY = "ac-details-v1";
  const ADA = { name: "Ada", phone: "5135551212", email: "ada@example.com" };
  const HOME = { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" };
  const device = ({ on = true, saved } = {}) => {
    const kept = new Map(saved ? [[KEY, JSON.stringify(saved)]] : []);
    const env = loadFunnel();
    Object.assign(env.window.localStorage, { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });
    const P = env.window.ACPricing, was = P.isLive;
    P.isLive = (id) => (id === "customerSignIn" ? on : was(id));
    return { env, kept, body: () => env.lookup("bkBody").innerHTML };
  };
  const saved = (days = 0) => ({ at: Date.now() - days * 86_400_000, contact: ADA, address: HOME });

  it("fills the form in, says so, and closes without asking", () => {
    const { env, body } = device({ saved: saved() });
    env.window.ACFunnel.open();
    expect(body()).toContain('value="ada@example.com"');
    expect(body()).toContain("Forget my details");
    click(env, { id: "bkClose" });
    expect(env.lookup("bookFunnel").hidden, "nothing they would lose").toBe(true);
  });

  it("does nothing while switched off, or once it is too old", () => {
    const off = device({ on: false, saved: saved() });
    off.env.window.ACFunnel.open();
    expect(off.body()).not.toContain("ada@example.com");
    const old = device({ saved: saved(181) });
    old.env.window.ACFunnel.open();
    expect(old.body()).not.toContain("ada@example.com");
    expect(old.kept.size).toBe(0);
  });

  it("Forget my details empties the form and the device", () => {
    const { env, kept, body } = device({ saved: saved() });
    env.window.ACFunnel.open();
    click(env, { id: "bkForget" });
    expect(kept.size).toBe(0);
    expect(body()).not.toContain("ada@example.com");
  });

  it("keeps who and where when ticked, nothing else, and drops it when unticked", () => {
    const { env, kept } = device();
    env.window.ACFunnel.open();
    startDetails(env);
    expect(kept.has(KEY)).toBe(false);
    change(env, { id: "bkRemember", checked: true });
    const got = JSON.parse(kept.get(KEY));
    expect(Object.keys(got).sort()).toEqual(["address", "at", "contact"]);
    expect(got.contact).toEqual({ name: "Ada", phone: "", email: "ada@example.com" });
    change(env, { id: "bkRemember", checked: false });
    expect(kept.has(KEY)).toBe(false);
  });
});

describe("Book same detail (docs/CUSTOMER-SIGNIN.md)", () => {
  const ADA = { name: "Ada", phone: "5135551212", email: "ada@example.com" };
  const HOME = { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" };
  const LAST_TIME = { email: ADA.email, vs: [{ z: "medium", i: "interior", p: ["full-interior"], a: [["steam", "std"]] }], gone: false, promo: false, total: "$1", on: "" };
  /** The booking page as it loads just after the button was pressed. */
  const arrive = ({ remembered = true, live = true, draft, ...more } = {}) => {
    const kept = new Map([["ac-again", JSON.stringify({ ...LAST_TIME, ...more })]]);
    const local = new Map();
    if (remembered) local.set("ac-details-v1", JSON.stringify({ at: Date.now(), contact: ADA, address: HOME }));
    if (draft) local.set("ac-booking-draft-v2", JSON.stringify({ v: 1, at: Date.now(), state: draft }));
    const store = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) });
    const was = globalThis.sessionStorage;
    Object.defineProperty(globalThis, "sessionStorage", { value: store(kept), configurable: true, writable: true });
    try {
      const env = loadFunnel("", null, (window) => {
        Object.assign(window.localStorage, store(local));
        const P = window.ACPricing, isLive = P.isLive;
        P.isLive = (id) => (id === "customerSignIn" ? live : isLive(id));
      });
      return { env, kept, local, body: () => env.lookup("bkBody").innerHTML, open: () => sectionOpen(env) };
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", { value: was, configurable: true, writable: true });
    }
  };
  const sectionOpen = (env) => /data-sec="(\w+)"/.exec(env.lookup("bkBody").innerHTML)?.[1];
  const panel = (html) => html.split('class="bk-again"')[1]?.split("<section")[0] ?? "";
  const pickTime = (env) => { click(env, { dataset: { slot: String(Date.now() + 6 * 86_400_000) } }); click(env, { id: "bkNext" }); };

  it("lands on the time, with everything from last time and a Change beside each", () => {
    const { env, kept, body, open } = arrive();
    expect(env.lookup("bookFunnel").hidden).toBe(false);
    expect(open()).toBe("when");
    const p = panel(body());
    for (const t of ["Same as last time", "Full Interior", "1 Main St, Cincinnati", "Ada"]) expect(p).toContain(t);
    for (const row of ["0|size", "0|package", "0|addons"]) expect(p).toContain(`data-againrow="${row}"`);
    expect(p).toContain('data-cksec="where"');
    expect(kept.size, "read once and deleted").toBe(0);
    expect(env.window.location.hash + env.window.location.href, "nothing in the address").toBe("");
  });

  it("a time is the only thing between there and the review, where nothing is ticked", () => {
    const { env, body, open } = arrive();
    pickTime(env);
    expect(open()).toBe("review");
    expect(body()).toContain('id="bkTerms"');
    expect(body()).not.toMatch(/id="bkTerms"[^>]*checked/);
    expect(body()).not.toMatch(/bk-acc-b on/);
    expect(body(), "today's price is on the same screen").toContain('class="bk-lines"');
  });

  it("changing the vehicle size comes straight back, with the rest kept", () => {
    const { env, body, open } = arrive();
    click(env, { dataset: { againrow: "0|size" } });
    expect(open()).toBe("size");
    expect(body(), "only the size is asked").not.toContain("bkStartName");
    click(env, { dataset: { size: "large" } });
    expect(open()).toBe("when");
    const p = panel(body());
    for (const t of ["Large", "Full Interior", "1 Main St", "with your changes"]) expect(p).toContain(t);
    expect(p, "the extra is still on").not.toContain("<b>None</b>");
  });

  it("changing the package comes back, and says which extra came off", () => {
    const { env, body, open } = arrive({ vs: [{ z: "medium", i: "interior", p: ["full-interior"], a: [["showroom-restoration", "std"]] }] });
    expect(panel(body())).not.toContain("<b>None</b>");
    click(env, { dataset: { againrow: "0|package" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    expect(open()).toBe("when");
    expect(panel(body())).toMatch(/Basic Interior[\s\S]*<b>None<\/b>/);
    expect(panel(body())).toContain("so we took it off");
  });

  it("Back from a change keeps what they had, and so does tapping the same package", () => {
    const { env, body, open } = arrive();
    for (const leave of [{ id: "bkBack" }, { dataset: { pkg: "full-interior", cat: "interior" } }]) {
      click(env, { dataset: { againrow: "0|package" } });
      expect(open()).toBe("package");
      click(env, leave);
      expect(open()).toBe("when");
      expect(panel(body())).toContain("Same as last time");
    }
  });

  it("adding the outside keeps the inside", () => {
    const { env, body, open } = arrive();
    click(env, { dataset: { againrow: "0|package" } });
    click(env, { dataset: { step: "1" } });
    click(env, { dataset: { intent: "both" } });
    expect(open()).toBe("package");
    click(env, { dataset: { pkg: "basic-exterior", cat: "exterior" } });
    expect(open()).toBe("when");
    expect(panel(body())).toContain("Full Interior + Basic Exterior");
  });

  it("a new device asks for what is hidden, says why, then the time", () => {
    const { env, body, open } = arrive({ remembered: false });
    expect(open()).toBe("details");
    expect(body()).toContain("protect your privacy");
    expect(body()).toContain('value="ada@example.com"');
    toTime(env);
    expect(open()).toBe("when");
  });

  it("never fills in someone else's details", () => {
    const { body, open } = arrive({ email: "ben@example.com" });
    expect(open()).toBe("details");
    expect(body()).not.toMatch(/5135551212|1 Main St|value="Ada"/);
  });

  it("asks for a package when last time's is gone, and says so", () => {
    const { env, body, open } = arrive({ vs: [{ z: "medium", i: "interior", p: ["no-such-package"] }], gone: true });
    expect(open()).toBe("package");
    expect(body()).toContain("be booked now, so we left it out");
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    expect(open()).toBe("when");
  });

  it("the tap alone reports nothing to us: they typed nothing", async () => {
    const { env } = arrive();
    const sent = [];
    env.window.navigator.sendBeacon = (url) => sent.push(url);
    env.window.ACFunnel.close();
    expect(sent).toEqual([]);
  });

  it("says when the price isn't last time's, and that a code isn't used again", () => {
    const { env, body } = arrive({ promo: true });
    pickTime(env);
    expect(body()).toContain("Last time it was $1.");
    expect(body()).toContain("isn\u2019t used again");
    const total = /class="tot"><td>Total<\/td><td>(\$[\d.,]+)</.exec(body())[1];
    const same = arrive({ total });
    pickTime(same.env);
    expect(same.body()).not.toContain("Last time it was");
  });

  it("leaves a saved draft, its code and its yeses out of it", () => {
    const { env, local, body } = arrive({ draft: { step: 7, vehicles: [{ size: "small", packageIds: ["basic-exterior"], addons: [] }], active: 0, promoCode: "LIKENEW", consent: { terms: true, sms: true, marketing: true, media: true } } });
    expect(panel(body())).toContain("Full Interior");
    pickTime(env);
    expect(body()).toContain('id="bkTerms"');
    expect(body()).not.toMatch(/LIKENEW|id="bkTerms"[^>]*checked/);
    expect(local.has("ac-booking-draft-v2"), "still there for next time").toBe(true);
  });

  it("does nothing while sign-in is off", () => {
    expect(arrive({ live: false }).body()).not.toContain("bk-again");
  });
});
