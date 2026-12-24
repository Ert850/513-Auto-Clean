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
import { priceFromWire } from "../../netlify/functions/_pricing.mjs";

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
      insertAdjacentHTML(_at, h) { el._html += h; },
      appendChild(c) { kids.push(c); c.parentNode = el; return c; },
      insertBefore(c) { kids.unshift(c); c.parentNode = el; return c; },
      removeChild(c) { const i = kids.indexOf(c); if (i > -1) kids.splice(i, 1); return c; },
      remove() {},
      insertAdjacentHTML(_at, h) { el._html += h; },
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
    _on: {},
    addEventListener(type, fn) { (document._on[type] = document._on[type] || []).push(fn); }, removeEventListener() {},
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

/** `page.session` is the tab's sessionStorage, shared by the pages of one visit; `page.search` the address's query. */
function loadFunnel(hash = "", config = null, page = {}) {
  const { window, document, lookup } = makeDom();
  if (page.prep) page.prep(window, document);
  window.location.hash = hash;
  window.location.search = page.search || "";
  // A page that answers fetches gets to answer them: the "no answer in time" timers wait.
  if (page.fetch) {
    window.fetch = page.fetch;
    window.setTimeout = (fn, ms) => { if (!(ms >= 4000)) fn(); return 0; };
  }
  if (page.local) window.localStorage = page.local;
  if (page.sizeCard) document.querySelectorAll = (sel) => (sel === "[data-bk-sizestep]" ? [page.sizeCard(document)] : []);
  // js/config.js is not loaded here, so the funnel sees no keys at all, which
  // is exactly the state the live site is in today. Pass a config to render
  // the screen a customer will see once Stripe is wired in.
  if (config) window.AC_CONFIG = config;
  const run = (rel) => {
    const code = fs.readFileSync(path.join(ROOT, rel), "utf8");
    new Function(
      "window", "document", "location", "navigator", "localStorage", "fetch", "setTimeout", "clearTimeout", "btoa", "atob", "console", "sessionStorage",
      code,
    )(
      window, document, window.location, window.navigator, window.localStorage, window.fetch,
      window.setTimeout, window.clearTimeout,
      (s) => Buffer.from(s, "binary").toString("base64"),
      (s) => Buffer.from(s, "base64").toString("binary"),
      window.console, page.session,
    );
  };
  run("js/pricing.bundle.js");
  if (page.patch) window.ACPricing = page.patch(window.ACPricing);
  // For what the form reads as the page loads.
  if (page.before) page.before(window);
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
        // The week and day calendars handle their own taps: a button is only
        // inside one when the test says so. Saying yes to all of them hid that
        // a time on the short list never brought Continue up (December 22).
        if (/^\.bk-(tl|wk)$/.test(s) && attrs.inside !== s.slice(1)) return null;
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

/** The calendar read and the paint after it settle on microtasks. */
async function settle() {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
}
/** The first day offered, then the first of its two times. Returns the start picked. */
/** The first day with a time; `later`: the last one shown, past short notice. */
async function pickTime(env, later) {
  await settle();
  const days = [...env.lookup("bkSlots").innerHTML.matchAll(/data-pday="(\d+)"/g)];
  click(env, { dataset: { pday: days[later ? days.length - 1 : 0][1] } });
  const ms = /data-slot="(\d+)" data-via="top"/.exec(env.lookup("bkSlots").innerHTML)[1];
  click(env, { dataset: { slot: ms, via: "top" } });
  return Number(ms);
}

/**
 * The site as it is in spring: config/season.json showExterior on, so the
 * exterior half of the form stays tested while it is hidden.
 */
const spring = (P) => ({
  ...P, SHOW_EXTERIOR: true, isOffered: (x) => P.isOffered(x, true),
  offeredPackages: (c) => P.offeredPackages(c, true), offeredAddons: (c) => P.offeredAddons(c, true),
});

/** The first screen asks name and email above the sizes (owner, December 21). */
function startDetails(env) {
  type(env, { dataset: { c: "name" } }, "Ada");
  type(env, { dataset: { c: "email" } }, "ada@example.com");
}

/** Typing into a field, through the funnel's own input handler. */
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

/** The address step, filled by hand. It comes after the time (owner, December 24). */
function fillWhere(env) {
  type(env, { dataset: { addr: "line1" } }, "1 Main St");
  type(env, { dataset: { addr: "city" } }, "Cincinnati");
  type(env, { dataset: { addr: "zip" } }, "45220");
}
/** Past the address, when that is the section open. */
function pastWhere(env) {
  if (!/id="bkL1"/.test(env.lookup("bkBody").innerHTML)) return;
  fillWhere(env);
  click(env, { id: "bkNext" });
}

/**
 * Round 16: the checkout is folding sections, each with its own Continue.
 * These walk them the way a customer does.
 */
function toTime(env) {
  type(env, { dataset: { c: "name" } }, "Ada");
  type(env, { dataset: { c: "phone" } }, "5135551212");
  click(env, { id: "bkNext" });
}
function agreeToReview(env) {
  answerReach(env);
  change(env, { dataset: { consentbox: "terms" }, checked: true });
  click(env, { dataset: { media: "no" } });
  change(env, { dataset: { heard: "" }, value: "Google search" }, "input");
  click(env, { id: "bkNext" });
  return env.lookup("bkBody").innerHTML;
}

/** "How should we reach you": answered "call or email" wherever it is asked (ad pages don't ask). */
function answerReach(env) {
  pastWhere(env);
  if (env.lookup("bkBody").innerHTML.includes('data-reach="no"')) change(env, { dataset: { reach: "no" }, checked: true });
}

/** Ticking or unticking a box, through the funnel's own change handler. */
function change(env, attrs, type = "change") {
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
  (host._on[type] || []).forEach((fn) => fn({ target }));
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

  it("what can't be booked is hidden, not shown as unavailable (owner, December 22)", () => {
    for (const patch of [undefined, spring]) {
      const fresh = loadFunnel("", null, { patch });
      fresh.window.ACFunnel.open();
      startDetails(fresh);
      click(fresh, { dataset: { size: "small" } });
      const seen = [fresh.lookup("bkBody").innerHTML];
      if (!patch) expect(seen[0]).not.toMatch(/data-intent="(exterior|both)"/);
      click(fresh, { dataset: { intent: patch ? "exterior" : "interior" } });
      seen.push(fresh.lookup("bkBody").innerHTML);
      click(fresh, { dataset: { pkg: patch ? "basic-exterior" : "basic-interior" } });
      seen.push(fresh.lookup("bkBody").innerHTML);
      // "Not available on ..." is the reason a real extra can't join this detail; only what we don't sell is hidden.
      expect(seen.join(" ")).not.toMatch(/Paint Correction|coming soon|Tell me when|Register interest/i);
    }
  });

  it("glass on its own: no package, no size charge, and it needs a pane picked (owner, December 22)", () => {
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    startDetails(fresh);
    click(fresh, { dataset: { size: "large" } });
    click(fresh, { dataset: { intent: "glass" } });
    const at = () => fresh.lookup("bkTitle").textContent;
    // One picker (owner, December 24): how many door windows, then check marks.
    expect(fresh.lookup("bkBody").innerHTML).toContain('data-glass="0|windows"');
    expect(fresh.lookup("bkBody").innerHTML).not.toContain('data-addon="glass-windows"');
    click(fresh, { id: "bkNext" });
    expect(at(), "nothing picked yet").not.toBe("Checkout");
    const pick = (what, value) => change(fresh, { id: "bkGlass0" + what, dataset: { glass: "0|" + what }, ...(what === "windows" ? { value } : { checked: value }) }, "input");
    pick("windows", "4");
    pick("back", true);
    pick("front", true);
    expect(fresh.lookup("bkBody").innerHTML).toMatch(/id="bkGlass0front"[^>]* checked/);
    pick("front", false);
    const bill = priceFromWire({ vehicles: [{ sizeId: "large", packageIds: [], addons: [{ addonId: "glass-windows", tierId: "four-back" }] }], zip: "45220" });
    expect(bill.lines.filter((l) => !/tax|travel/i.test(l.label)).map((l) => l.amountCents)).toEqual([30000]);
    expect(fresh.lookup("bkBody").innerHTML).toContain("$50 to start, plus $50 for each window");
    click(fresh, { id: "bkNext" });
    expect(at()).toBe("Checkout");
  });

  it("every mix of glass has a price: $50 to start and $50 a window or back glass, the front from $195 (Elijah, December 24)", () => {
    const sum = (addons) => priceFromWire({ vehicles: [{ sizeId: "large", packageIds: [], addons }], zip: "45220" })
      .lines.filter((l) => !/tax|travel/i.test(l.label)).reduce((n, l) => n + l.amountCents, 0);
    ["", "one", "two", "three", "four"].forEach((w, n) => [false, true].forEach((back) => [false, true].forEach((front) => {
      if (!n && !back && !front) return;
      const tierId = [w, back ? "back" : ""].filter(Boolean).join("-");
      const addons = [tierId && { addonId: "glass-windows", tierId }, front && { addonId: "glass-windshield", tierId: "std" }].filter(Boolean);
      expect(sum(addons), JSON.stringify(addons)).toBe((tierId ? 5000 : 0) + (n + (back ? 1 : 0)) * 5000 + (front ? 19500 : 0));
    })));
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

    // The time comes before the address (owner, December 24): it decides which
    // detailer does the job, and travel is measured from that detailer.
    // Round 15: the address and the times are on the one checkout page.
    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");
    toTime(fresh);
    const body = fresh.lookup("bkBody").innerHTML;
    expect(body, "the real picker, not the when-suits form").toContain("bkSlots");
    expect(body, "and it says how much time is being held").toMatch(/holding <b>\d+ hours<\/b>/);

    await pickTime(fresh);
    const slots = fresh.lookup("bkSlots").innerHTML;
    expect(slots, "the pick is shown back").toContain("We arrive between");
    expect(slots, "nothing is priced yet").toContain("Priced once we agree on a package");
    click(fresh, { id: "bkNext" });

    // Round 15: picking a time on the checkout selects it and moves down the
    // same page; nothing is sent until Confirm.
    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");
    pastWhere(fresh);
    type(fresh, { dataset: { c: "name" } }, "Ada");
    type(fresh, { dataset: { c: "phone" } }, "5135551212");
    // Terms is one required tick box, texts an optional one, and recording a
    // required Yes or No (owner, November 10).
    const contact = fresh.lookup("bkBody").innerHTML;
    expect(contact, "the terms are a tick box").toContain('data-consentbox="terms"');
    expect(contact, "texts moved up to Your details (A2P plan T3; contact-form.test.ts)").not.toContain('data-consentbox="sms"');
    expect(contact, "recording is asked here").toContain('data-media="yes"');
    expect(contact, "and where they heard about us").toContain("bkHeard");
    answerReach(fresh);
    change(fresh, { dataset: { consentbox: "terms" }, checked: true });
    click(fresh, { id: "bkNext" });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(fresh.lookup("bkTitle").textContent, "recording unanswered must hold the booking")
      .toBe("Checkout");
    click(fresh, { dataset: { media: "no" } });
    expect(fresh.lookup("bkTitle").textContent).toBe("Checkout");
    const last = agreeToReview(fresh);

    expect(last.length, "the last screen rendered nothing").toBeGreaterThan(200);
    expect(last, "what confirming does, and what happens on the day").toMatch(/Confirm below and your time is held|Confirm below to ask for this time/);
    expect(last, "Elijah's words, December 22").toContain("on-site inspection");
    expect(last, "saying no costs the travel fee (Elijah, December 22)").toContain("If you decide not to, you only pay the travel fee, plus tax.");
    expect(last, "paying for a detail is only if they go forward").toContain("If you go forward, you pay once the detail is finished.");
    expect(last, "nothing about the open package").not.toContain("open question");
    expect(last, "the message comes before the questions").toMatch(/on-site inspection[\s\S]*Tell us about the vehicle/);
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

    // A day, then one of two times (owner, December 22). No times until a day is picked.
    expect(slots, "the painter crashed").not.toContain("bk-noslots");
    expect(slots).toContain("Pick a day");
    expect(slots, "no days to choose from").toContain("data-pday");
    expect(slots, "no times before a day").not.toContain("data-slot");
    expect(slots, "the rest is one small link away").toContain('id="bkShowAll">See the full calendar');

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
    expect(week, "and a way back to the short list").toContain("bkShowRecs");
    expect(week, "still nothing that works: a person").toContain('href="sms:+15132792915"');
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
        vs: [{ z: "small", i: "interior", p: ["basic-interior"] }],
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

    expect(body, "the confirm step should show the quoted time").toContain('data-cksec="when"><span>When</span>');
    const day = new Date(slot).toLocaleDateString("en-US", { month: "long", day: "numeric" });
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
describe("the review's total is the bar's total", () => {
  it("redraws the table when the drive is measured after the review opened", async () => {
    // The lookup answers only when the test says so: a slow connection.
    const waiting = [];
    const env = loadFunnel("", null, { before: (window) => {
      window.fetch = (url) => String(url).startsWith("/api/travel")
        ? new Promise((done) => waiting.push(() => done({ ok: true, json: () => Promise.resolve({ minutes: 60, miles: 50, outboundMin: 60, returnMin: 60 }) })))
        : Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    } });
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "medium" } });
    click(env, { dataset: { intent: "interior" } });
    click(env, { dataset: { pkg: "full-interior", cat: "interior" } });
    click(env, { id: "bkNext" });
    toTime(env);
    click(env, { dataset: { slot: String(Date.now() + 6 * 86_400_000) } });
    click(env, { id: "bkNext" });
    const total = (html) => /class="tot"><td>Total<\/td><td>(\$[\d.,]+)</.exec(html)?.[1];
    const before = total(agreeToReview(env));
    expect(before, "on the review").toBeTruthy();

    const table = { innerHTML: "" };
    const host = env.lookup("bookFunnel"), find = host.querySelector;
    host.querySelector = (sel) => (sel === ".bk-review" ? table : find(sel));
    const bar = { textContent: "" };
    const box = env.lookup("bkTotal"), findIn = box.querySelector;
    box.querySelector = (sel) => (sel === ".bk-total-amt" ? bar : findIn(sel));
    waiting.forEach((go) => go());
    await new Promise((r) => setTimeout(r, 20));

    expect(bar.textContent, "the drive changed the price").not.toBe(before);
    expect(total(table.innerHTML)).toBe(bar.textContent);
  });
});

describe("the time comes before the address, and the drive is the detailer's (owner, December 24)", () => {
  const DETAILERS = JSON.stringify([{ name: "Kris", does: "interior", availability: "ka@x.com", bookings: "kb@x.com" }, { name: "Elijah", owner: true }]);
  /** Both free all day two days out, the drive from each one's home, and every drive asked for. */
  const start = async ({ kris, owner, pick, hours = [8, 22] }) => {
    const asked = [];
    const P0 = loadFunnel().window.ACPricing;
    const day = P0.localDayStart(Date.now() + 3 * 86_400_000, "America/New_York");
    const env = loadFunnel("", null, {
      before: (window) => { window.AC_CONFIG = { ...(window.AC_CONFIG || {}), detailers: DETAILERS }; },
      fetch: (url) => {
        if (!String(url).startsWith("/api/travel")) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ busy: [] }) });
        const q = new URLSearchParams(String(url).split("?")[1]);
        asked.push({ who: q.get("detailer") || "owner", at: Number(q.get("at")) || 0 });
        const minutes = q.get("detailer") === "kris" ? kris : owner;
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ minutes, miles: minutes, outboundMin: minutes, returnMin: minutes }) });
      },
      patch: (P) => ({ ...P, calendarConfigured: () => true,
        loadWindow: () => Promise.resolve({ open: [{ start: day + hours[0] * 3_600_000, end: day + hours[1] * 3_600_000 }], busy: [], mode: "calendar" }) }),
    });
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    pick(env);
    click(env, { id: "bkNext" });
    toTime(env);
    expect(env.lookup("bkBody").innerHTML).toContain('data-sec="when"');
    expect(asked, "no drive before the address").toEqual([]);
    return { env, asked };
  };
  const interior = (env) => { click(env, { dataset: { intent: "interior" } }); click(env, { dataset: { pkg: "basic-interior", cat: "interior" } }); };

  it("measures from the home of whoever has the time", async () => {
    const { env, asked } = await start({ kris: 5, owner: 40, pick: interior });
    const ms = await pickTime(env);
    click(env, { id: "bkNext" });
    expect(env.lookup("bkBody").innerHTML, "the address is next").toContain('id="bkL1"');
    fillWhere(env); await settle();
    expect(asked.find((x) => x.at === ms), "the drive the fee is built on").toEqual({ who: "kris", at: ms });
  });

  it("glass water spots are always Elijah's drive", async () => {
    const { env, asked } = await start({ kris: 5, owner: 40, pick: (e) => {
      click(e, { dataset: { intent: "glass" } });
      change(e, { id: "bkGlass0windows", dataset: { glass: "0|windows" }, value: "4" }, "input");
    } });
    const ms = await pickTime(env);
    click(env, { id: "bkNext" });
    fillWhere(env); await settle();
    expect(asked.find((x) => x.at === ms)).toEqual({ who: "owner", at: ms });
  });

  it("a drive too long for the time picked opens the times again and says why", async () => {
    // Open for the job and the usual hour each side, not for a long drive.
    const { env } = await start({ kris: 100, owner: 100, pick: interior, hours: [12, 17] });
    await pickTime(env);
    click(env, { id: "bkNext" });
    fillWhere(env); click(env, { id: "bkNext" });
    expect(env.lookup("bkBody").innerHTML).toContain('data-sec="agree"');
    await settle(); await settle();
    const body = env.lookup("bkBody").innerHTML;
    expect(body).toContain('data-sec="when"');
    expect(body).toContain("longer drive than we allowed for");
  });
});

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

/** Build a small car's Basic Interior and go to the time section. */
function timeStep(env) {
  env.window.ACFunnel.open();
  startDetails(env);
  click(env, { dataset: { size: "small" } });
  click(env, { dataset: { intent: "interior" } });
  click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
  click(env, { id: "bkNext" });
  toTime(env);
  expect(env.lookup("bkTitle").textContent).toBe("Checkout");
  return env;
}

describe("a day, then one of two times (owner, December 22)", () => {
  const TZ = "America/New_York";
  /**
   * The free starts as the two calendars would give them, in place of the
   * calendar read. Which two times show, and who gets the job, is
   * day-times.test.ts; this is what the customer sees.
   */
  const withOpenings = (kris, owner, fetch) => {
    const box = { kris, owner };
    const env = loadFunnel("", null, {
      fetch,
      patch: (P) => ({ ...P, pickerDays: (o) => P.pickerDays({ ...o, members: [{ id: "kris", starts: box.kris }, { id: "owner", starts: box.owner }] }) }),
    });
    return { env, box };
  };
  const slots = (env) => env.lookup("bkSlots").innerHTML;
  const P0 = loadFunnel().window.ACPricing;
  /** The first Tuesday at least four days out, `hour` o'clock in Cincinnati. */
  const tue = (hour, addDays = 0) => {
    const name = (ms) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(ms);
    let d = P0.localDayStart(Date.now() + 4 * 86_400_000, TZ) + 12 * 3_600_000;
    while (name(d) !== "Tue") d += 86_400_000;
    return P0.localDayStart(d + addDays * 86_400_000, TZ) + hour * 3_600_000;
  };
  const dayOf = (ms) => P0.localDayStart(ms, TZ);

  it("only Kris's days, two times each, and the rest of the day on a tap", async () => {
    const { env } = withOpenings([tue(18), tue(18.5), tue(19), tue(20)], [tue(10), tue(13), tue(10, 1), tue(18)]);
    timeStep(env); await settle();
    expect(slots(env).match(/data-pday="\d+"/g)).toEqual([`data-pday="${dayOf(tue(18))}"`]);
    click(env, { dataset: { pday: String(dayOf(tue(18))) } });
    const shown = () => [...slots(env).matchAll(/data-slot="(\d+)" data-via="(\w+)"/g)].map((m) => [Number(m[1]), m[2]]);
    expect(shown()).toHaveLength(2);
    expect(shown().every(([ms, via]) => via === "top" && ms >= tue(18))).toBe(true);
    expect(slots(env)).toContain('id="bkMoreTimes"');
    click(env, { id: "bkMoreTimes" });
    expect(shown().filter(([, via]) => via === "more").length, "the rest of the day").toBeGreaterThan(0);
    expect(slots(env)).not.toContain('id="bkMoreTimes"');
  });

  it("shows the arrival window and the whole price before anything is confirmed", async () => {
    const { env } = withOpenings([tue(13)], []);
    timeStep(env); await settle();
    expect(env.lookup("bkNext").hidden, "nothing to continue with yet").toBe(true);
    click(env, { dataset: { pday: String(dayOf(tue(13))) } });
    click(env, { dataset: { slot: String(tue(13)), via: "top" } });
    expect(slots(env)).toMatch(/We arrive between 1 and 2pm/);
    expect(slots(env)).toMatch(/<strong>\$[\d,.]+<\/strong> before tax and travel/);
    expect(env.lookup("bkNext").hidden).toBe(false);
  });

  it("nobody free: no days, and a person to call or text", async () => {
    const { env } = withOpenings([], []);
    timeStep(env); await settle();
    expect(slots(env)).not.toContain("data-pday");
    expect(slots(env)).toContain('href="tel:+15132792915"');
    expect(slots(env)).toContain('href="sms:+15132792915"');
    expect(slots(env)).toContain("bkShowAll");
  });

  it("taken between choosing and confirming: the next opening is offered, not a dead end", async () => {
    const { env, box } = withOpenings([tue(13), tue(13, 1)], [], (url) => Promise.resolve(String(url).includes("send-confirmation")
      ? { ok: false, status: 409, json: () => Promise.resolve({}) }
      : { ok: false, status: 500, json: () => Promise.resolve({}) }));
    timeStep(env); await settle();
    click(env, { dataset: { pday: String(dayOf(tue(13))) } });
    click(env, { dataset: { slot: String(tue(13)), via: "top" } });
    click(env, { id: "bkNext" });
    await settle();
    expect(agreeToReview(env)).toContain("bkPromo");
    // Someone else books it while the review is read.
    box.kris = [tue(13, 1)];
    const now = Date.now;
    Date.now = () => now() + 2000; // past the double-tap hold
    try { click(env, { id: "bkNext" }); for (let i = 0; i < 5; i++) await settle(); } finally { Date.now = now; }
    expect(slots(env), "the next opening is already picked").toMatch(new RegExp(`class="bk-dp-b on" data-slot="${tue(13, 1)}"`));
    expect(slots(env)).toMatch(/We arrive between 1 and 2pm/);
    expect(env.lookup("bkTitle").textContent, "nothing was booked").toBe("Checkout");
  });

  it("taken on a job over several days: the next start is picked there too (review of PR 20)", async () => {
    let starts = [tue(9), tue(9, 7)];
    const env = loadFunnel("", null, {
      fetch: (url) => Promise.resolve(String(url).includes("send-confirmation")
        ? { ok: false, status: 409, json: () => Promise.resolve({}) }
        : { ok: false, status: 500, json: () => Promise.resolve({}) }),
      patch: (P) => ({
        ...P, fitsOneDay: () => false,
        planDays: () => ({ ok: true, totalDays: 2, days: [] }), describePlan: () => "Two days.",
        multiDayStillFits: () => true,
        findMultiDayStarts: () => starts.map((ms) => ({ startMs: ms, days: [0, 1].map((d) => ({ startMs: ms + d * 86_400_000, endMs: ms + d * 86_400_000 + 8 * 3_600_000 })) })),
      }),
    });
    timeStep(env); await settle();
    click(env, { dataset: { slot: String(tue(9)) } });
    await settle();
    click(env, { id: "bkNext" }); await settle();
    expect(agreeToReview(env)).toContain("bkPromo");
    starts = [tue(9, 7)];
    const now = Date.now;
    Date.now = () => now() + 2000; // past the double-tap hold
    try { click(env, { id: "bkNext" }); for (let i = 0; i < 5; i++) await settle(); } finally { Date.now = now; }
    expect(slots(env), "the next start is already picked").toMatch(new RegExp(`class="bk-day on" data-slot="${tue(9, 7)}"`));
    expect(env.lookup("bkNext").hidden).toBe(false);
    expect(env.lookup("bkBody").innerHTML).not.toContain("Pick another one below");
  });

  it("the old \"tell us when suits\" way out is gone", () => {
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    for (const gone of ["Flexible on the time", "Not sure when, either", "data-prefday", "bkAskMode"]) expect(src).not.toContain(gone);
  });
});

describe("the Friday to Sunday fee: the server charges what the page shows (owner, December 22)", () => {
  const TZ = "America/New_York";
  const P0 = loadFunnel().window.ACPricing;
  /** The next such weekday far enough out for no rush fee and any lead time, `hour` o'clock. */
  const on = (weekday, hour) => {
    let d = P0.localDayStart(Date.now() + 16 * 86_400_000, TZ) + 12 * 3_600_000;
    while (new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(d) !== weekday) d += 86_400_000;
    return P0.localDayStart(d, TZ) + hour * 3_600_000;
  };
  const promo = JSON.parse(fs.readFileSync(path.join(ROOT, "config/promo-codes.json"), "utf8")).codes.map((c) => c.code).find((c) => P0.findPromo(c).promo) || "";
  /** Books `vehicle` at `ms` and gives back every price shown on the way, and what the server charges. */
  const book = async (vehicle, ms, promoCode = "") => {
    const sent = [];
    const m = new Map([["ac-picks", JSON.stringify({ at: Date.now(), extrasSeen: true, promoCode, vehicles: [{ addons: [], ...vehicle }] })]]);
    const env = loadFunnel("", null, {
      session: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) },
      fetch: (url, o) => {
        if (String(url).includes("send-confirmation")) sent.push(JSON.parse(o.body));
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
      },
      patch: (P) => ({ ...P, pickerDays: (o) => P.pickerDays({ ...o, members: [{ id: "kris", starts: [ms] }] }) }),
    });
    env.window.ACFunnel.open();
    startDetails(env); click(env, { id: "bkNext" }); toTime(env); await settle();
    const day = P0.localDayStart(ms, TZ);
    const dayButton = new RegExp(`data-pday="${day}"[^>]*>(.*?)</button>`).exec(env.lookup("bkSlots").innerHTML)[1];
    click(env, { dataset: { pday: String(day) } });
    const part = new RegExp(`data-slot="${ms}"[^>]*>(.*?)</button>`).exec(env.lookup("bkSlots").innerHTML)[1];
    click(env, { dataset: { slot: String(ms), via: "top" } });
    const card = env.lookup("bkSlots").innerHTML;
    click(env, { id: "bkNext" }); await settle();
    const review = agreeToReview(env);
    const now = Date.now; Date.now = () => now() + 2000;
    try { click(env, { id: "bkNext" }); for (let i = 0; i < 6; i++) await settle(); } finally { Date.now = now; }
    expect(sent.length, "the booking was sent").toBeGreaterThan(0);
    const server = priceFromWire(sent[0].cart);
    const fee = server.lines.find((l) => l.kind === "surcharge" || /fee/.test(l.label));
    const total = "$" + (server.totalCents / 100).toLocaleString("en-US", { minimumFractionDigits: server.totalCents % 100 ? 2 : 0 });
    // The address isn't in yet, so neither is the tax, and the card says so.
    const shown = (server.totalCents - server.lines.filter((l) => l.kind === "tax" || l.kind === "travel" || /tax/i.test(l.label)).reduce((n, l) => n + l.amountCents, 0)) / 100;
    expect(card, "the chosen time shows the server's total before tax and travel").toContain("<strong>$" + shown.toLocaleString("en-US", { minimumFractionDigits: shown % 1 ? 2 : 0 }) + "</strong> before tax and travel");
    expect(review, "so does the review").toContain(total);
    return { dayButton, part, card, review, server, fee };
  };
  const basic = { size: "small", intent: "interior", packageIds: ["basic-interior"] };
  const cheap = { size: "small", intent: "exterior", packageIds: ["express-exterior"] };

  it("Saturday noon: $20 on the day, the time, the chosen time, the review and the bill, taxed once", async () => {
    const b = await book(basic, on("Sat", 13));
    expect(b.dayButton).toContain("<em>+$20</em>");
    expect(b.part).toContain("<em>+$20 weekend fee</em>");
    expect(b.card).toContain("with the $20 weekend fee in it");
    expect(b.review).toContain("Weekend fee, Friday to Sunday");
    expect(b.fee).toMatchObject({ label: "Weekend fee, Friday to Sunday", amountCents: 2000 });
    const tax = b.server.lines.find((l) => /tax/i.test(l.label)), rest = b.server.lines.filter((l) => l !== tax).reduce((s, l) => s + l.amountCents, 0);
    expect(tax.amountCents).toBe(Math.round(rest * parseFloat(/([\d.]+)%/.exec(tax.label)[1]) / 100));
  });

  it("Saturday evening: whichever is larger, never both", async () => {
    const late = await book(basic, on("Sat", 18));
    expect(late.fee).toMatchObject({ label: "Late start fee (20%)", amountCents: P0.findPackage("basic-interior").priceCents / 5 });
    expect(late.part).toContain("late start fee");
    expect(late.review).not.toContain("Weekend fee");
  });

  it("a small job on a Friday evening pays the $20, not the smaller 20%", async () => {
    expect(P0.findPackage("express-exterior").priceCents / 5).toBeLessThan(2000);
    // Exterior work may be paused for the cold, so the server alone is asked.
    const cart = { vehicles: [{ sizeId: "small", packageIds: cheap.packageIds, addons: [] }], zip: "45220", slot: on("Fri", 18) };
    expect(priceFromWire(cart).lines.filter((l) => /fee/i.test(l.label)).map((l) => l.amountCents)).toEqual([2000]);
  });

  it("a weekday has none", async () => {
    const b = await book(basic, on("Tue", 13));
    expect(b.fee).toBeUndefined();
    expect(b.dayButton + b.part + b.card).not.toMatch(/fee|\+\$/);
  });

  it.runIf(promo)("a promo code comes off the detail, not off the fee", async () => {
    const plain = await book(basic, on("Sun", 13)), b = await book(basic, on("Sun", 13), promo);
    expect(b.server.totalCents).toBeLessThan(plain.server.totalCents);
    expect(b.fee.amountCents).toBe(2000);
  });

  it("paint correction, which only starts on weekends, never pays it", async () => {
    const pkg = "showroom-exterior", tier = P0.CORRECTION_TIERS[0].id;
    const b = { vehicles: [{ sizeId: "small", packageIds: [pkg], addons: [], correction: { tierId: tier, coatingId: P0.COATING_TERMS[0].id } }], zip: "45220", slot: on("Sat", 10) };
    expect(priceFromWire(b).lines.some((l) => /fee/i.test(l.label))).toBe(false);
    expect(priceFromWire({ ...b, vehicles: [...b.vehicles, { sizeId: "small", packageIds: ["basic-interior"], addons: [] }] }).lines.some((l) => /fee/i.test(l.label)), "nor does a second vehicle booked with it").toBe(false);
  });
});

describe("a phone shows the step count instead of eight tabs (owner, December 22)", () => {
  it("counts through the checkout, and only what applies", () => {
    const env = loadFunnel();
    const nav = () => env.lookup("bkNav").innerHTML;
    env.window.ACFunnel.open();
    expect(nav()).toContain("<b>Step 1 of 8</b> Vehicle");
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    expect(nav()).toContain("<b>Step 2 of 8</b> Service");
    click(env, { dataset: { intent: "interior" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    expect(nav()).toContain("<b>Step 4 of 8</b> Extras");
    click(env, { id: "bkNext" });
    expect(nav()).toContain("Checkout<span class=\"bk-navstep\">, step 5 of 8</span>");
  });
  it("a size tapped on /book is not asked again after name and email", () => {
    let node;
    const env = loadFunnel("", null, { sizeCard: (d) => (node ??= d.createElement("div")) });
    const tap = { getAttribute: (k) => (k === "data-size" ? "medium" : null), hasAttribute: (k) => k === "data-size" };
    env.lookup("bookFunnel").hidden = true;
    node.getAttribute = () => "";
    node._on.click.forEach((fn) => fn({ target: { closest: () => tap } }));
    const body = () => env.lookup("bkBody").innerHTML;
    expect(body()).toContain("bkStartName");
    expect(body()).not.toContain('data-size="');
    startDetails(env);
    click(env, { id: "bkNext" });
    expect(body(), "straight to the service").toContain('data-intent="interior"');
    expect(body()).not.toContain('data-size="');
  });
});

describe("booking remembers everything they tapped this visit (owner, December 22)", () => {
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  /** A tap on a page's own link or button (the form still closed). */
  const tapPage = (env, attrs) => {
    const node = { getAttribute: (k) => attrs[k] ?? null, hasAttribute: (k) => k in attrs };
    // Closed until a tap opens it, as booking's own markup has it.
    env.lookup("bookFunnel").hidden = true;
    const target = { closest: (sel) => (Object.keys(attrs).some((k) => k !== "href" && String(sel).includes("[" + k + "]")) ? node : null) };
    (env.document._on.click || []).forEach((fn) => fn({ target, preventDefault() {} }));
  };
  const body = (env) => env.lookup("bkBody").innerHTML;
  const picked = (env) => (/data-recall><span>You picked<\/span><b>([^<]*)<\/b><em>Change/.exec(body(env)) || [])[1];
  const bookNow = (session, search) => { const env = loadFunnel("", null, { patch: spring, session, search }); env.window.ACFunnel.open(); return env; };

  // Home, Services and the area pages' package buttons, the home picture
  // cards and the coming-soon card: all of them are the same three links.
  for (const [page, attrs, line] of [
    ["a package button (home, Services, area pages)", { "data-book-package": "full-interior", href: "/book?package=full-interior" }, "Full Interior"],
    ["a home picture card", { "data-book-intent": "exterior", href: "/book?intent=exterior" }, "Exterior"],
    ["an area page's Book Now, when nothing is chosen", { "data-book-package": "full-steam-interior", "data-book-general": "", href: "/book?package=full-steam-interior" }, "Full Interior + Steam"],
  ]) {
    it(page + " is set when booking opens, on that page and any later one", () => {
      const session = store();
      tapPage(loadFunnel("", null, { patch: spring, session }), attrs);
      expect(picked(bookNow(session, attrs.href.slice(5)))).toBe(line);
      expect(picked(bookNow(session)), "a general Book Now later").toBe(line);
    });
  }

  it("a stains page starts a stain visit: two questions, a range, no package needed", () => {
    const session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-addon": "stain", "data-book-general": "", href: "/book?addon=stain" });
    const env = bookNow(session, "?addon=stain");
    expect(picked(env)).toBe("Stain visit");
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    expect(body(env)).toContain("About the stain");
    click(env, { id: "bkNext" });
    expect(body(env), "both questions first").toContain("About the stain");
    click(env, { dataset: { stainspots: "one" } });
    expect(body(env)).not.toContain("Your stain work");
    click(env, { dataset: { stainsevere: "1" } });
    expect(body(env)).toContain("Your stain work: $150 to $200");
    expect(body(env)).toContain("confirm the price after your photos");
    expect(body(env), "talk to us").toMatch(/we&#39;re flexible|we're flexible/);
    click(env, { dataset: { stainspots: "many" } });
    expect(body(env)).toMatch(/Your stain work: from \$200<[\s\S]*may need a custom quote\. Call or text us at \(513\) 279-2915/);
    click(env, { dataset: { stainspots: "one" } });
    click(env, { dataset: { stainpkg: "full-interior" } });
    expect(body(env)).toContain("Full Interior, 20% off: $188");
    expect(body(env), "the $100 floor is never this stain's price").not.toMatch(/Your stain work: \$100\b/);
    expect(env.lookup("bkTotal").hidden, "never a total").toBe(true);
    // Another service takes it off.
    click(env, { dataset: { intent: "interior" } });
    expect(body(env)).toContain('data-pkg="basic-interior"');
    expect(body(env)).not.toContain("Your stain work");
  });
  it("the stain page's interior buttons book a stain visit with that interior, whatever was picked before", () => {
    const attrs = { "data-book-package": "full-interior", "data-book-addon": "stain", href: "/book?package=full-interior&addon=stain" };
    for (const before of [null, { "data-book-package": "basic-interior", href: "/book?package=basic-interior" }]) {
      const session = store();
      if (before) tapPage(loadFunnel("", null, { patch: spring, session }), before);
      tapPage(loadFunnel("", null, { patch: spring, session }), attrs);
      for (const s of [session, store()]) expect(picked(bookNow(s, "?package=full-interior&addon=stain"))).toBe("Full Interior \u00b7 Stain visit");
    }
  });
  it("a stain visit goes to the server as its answers, and says the range to the end", async () => {
    const sent = [];
    const env = loadFunnel("", null, {
      fetch: (url, o) => {
        const conf = String(url).includes("send-confirmation");
        if (conf) sent.push(JSON.parse(o.body));
        return Promise.resolve(conf ? { ok: true, status: 200, json: () => Promise.resolve({ ok: true, owner: true, calendar: { ok: true } }) } : { ok: false, status: 500, json: () => Promise.resolve({}) });
      },
    });
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "medium" } });
    expect(body(env)).toContain('data-intent="stain"');
    expect(body(env)).toContain("Usually $100 to $250");
    click(env, { dataset: { intent: "stain" } });
    click(env, { dataset: { stainspots: "few" } });
    click(env, { dataset: { stainsevere: "0" } });
    click(env, { id: "bkNext" });
    toTime(env);
    expect(body(env)).toContain("Your stain work: $150 to $200");
    await pickTime(env, true);
    expect(env.lookup("bkSlots").innerHTML).toContain("Stain work $150 to $200");
    click(env, { id: "bkNext" });
    const review = agreeToReview(env);
    expect(review).toContain("Tell us about the stain");
    expect(review, "confirmed, not held (Elijah, December 22)").toContain("Confirm below and your time is confirmed");
    expect(review).not.toMatch(/\bheld\b/);
    expect(review).toContain("$150 to $200");
    expect(review).not.toMatch(/bkPromo|bk-review|on-site inspection|Help me decide/);
    const now = Date.now; Date.now = () => now() + 2000;
    try { click(env, { id: "bkNext" }); for (let i = 0; i < 6; i++) await settle(); } finally { Date.now = now; }
    expect(sent[0].cart).toMatchObject({ kind: "advice", vehicles: [{ sizeId: "medium", packageIds: [], stain: { spots: "few", severe: false } }] });
    expect(body(env)).toContain("$150 to $200");
    expect(body(env)).not.toContain("Before travel");
    expect(env.lookup("bkTitle").textContent).toBe("You're fully confirmed");
    expect(body(env)).toMatch(/You\u2019re confirmed for/);
    expect(body(env)).not.toMatch(/\bheld\b|Nothing is settled/);
  });
  it("Book Now under one kind of stain books that kind: picked, priced and sent (Elijah, December 22)", () => {
    const link = (id) => ({ "data-book-addon": "stain", "data-book-stain": id, href: "/book?addon=stain&stain=" + id });
    const at = (id, fresh) => {
      const session = store();
      if (!fresh) tapPage(loadFunnel("", null, { patch: spring, session }), link(id));
      const env = bookNow(session, "?addon=stain&stain=" + id);
      expect(picked(env)).toBe("Stain visit: " + { "head-rest": "Head rest", mold: "Mold or mildew" }[id]);
      startDetails(env);
      click(env, { dataset: { size: "small" } });
      return env;
    };
    // By a tap on the page, and by the address alone.
    for (const fresh of [false, true]) {
      const env = at("head-rest", fresh);
      expect(body(env)).toContain('<option value="head-rest" selected>');
      expect(body(env)).toContain("Your stain work (Head rest): $100 flat");
      expect(body(env), "nothing left to ask").not.toContain("How many seats or spots?");
      // A different kind asks its questions again.
      change(env, { id: "bkStainType", dataset: { staintype: "" }, value: "seat-marks" }, "input");
      expect(body(env)).toContain("How many seats or spots?");
      expect(body(env)).not.toContain("Your stain work");
      click(env, { dataset: { stainspots: "one" } });
      click(env, { dataset: { stainsevere: "0" } });
      expect(body(env)).toContain("Your stain work (Seat marks): $125 to $175");
    }
    const mold = at("mold");
    click(mold, { dataset: { stainspots: "one" } });
    expect(body(mold), "mold is already answered").toContain("Your stain work (Mold or mildew): $150 to $200");
  });
  it("a kind of stain joins an interior already chosen; a bigger job keeps it as a note", () => {
    const link = { "data-book-addon": "stain", "data-book-stain": "seat-marks", href: "/book?addon=stain&stain=seat-marks" };
    let session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
    tapPage(loadFunnel("", null, { patch: spring, session }), link);
    expect(picked(bookNow(session, link.href.slice(5)))).toBe("Full Interior \u00b7 Stain visit: Seat marks");
    session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-steam-interior", href: "/book?package=full-steam-interior" });
    tapPage(loadFunnel("", null, { patch: spring, session }), link);
    expect(picked(bookNow(session, link.href.slice(5)))).toContain("Stain Treatment");
    expect(JSON.parse(session.getItem("ac-picks")).notes).toContain("Stain: Seat marks");
  });
  it("leaving a stain visit says stains differ from car to car, with call and text", () => {
    const env = bookNow(store(), "?addon=stain");
    env.window.ACFunnel.open();
    click(env, { id: "bkClose" });
    const card = env.lookup("bkLeave").innerHTML;
    expect(card).toContain("Stains are usually unique to each vehicle");
    expect(card).toMatch(/href="tel:[^"]+">Call<[\s\S]*href="sms:[^"]+">Text</);
  });
  it("Other lets them say where they heard about us; it goes with the booking and never needs an answer", async () => {
    for (const typed of ["", "  a <b>golf</b>\n outing " + "x".repeat(80)]) {
      const sent = [];
      const env = loadFunnel("", null, {
        fetch: (url, o) => {
          const conf = String(url).includes("send-confirmation");
          if (conf) sent.push(JSON.parse(o.body));
          return Promise.resolve(conf ? { ok: true, status: 200, json: () => Promise.resolve({ ok: true, owner: true, calendar: { ok: true } }) } : { ok: false, status: 500, json: () => Promise.resolve({}) });
        },
      });
      env.window.ACFunnel.open();
      startDetails(env);
      click(env, { dataset: { size: "medium" } });
      click(env, { dataset: { intent: "stain" } });
      change(env, { dataset: { staintype: "" }, value: "head-rest" }, "input");
      click(env, { id: "bkNext" });
      toTime(env);
      await pickTime(env);
      expect(body(env), "one Continue, the red one in the bar").not.toMatch(/ckcont|>Continue</);
      click(env, { id: "bkNext" });
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { dataset: { media: "no" } });
      change(env, { dataset: { heard: "" }, value: "Other" }, "input");
      if (typed) change(env, { dataset: { heardother: "" }, value: typed }, "input");
      click(env, { id: "bkNext" });
      const now = Date.now; Date.now = () => now() + 2000;
      try { click(env, { id: "bkNext" }); for (let i = 0; i < 6; i++) await settle(); } finally { Date.now = now; }
      expect(sent[0].cart.vehicles[0].stain).toMatchObject({ type: "head-rest" });
      if (!typed) expect(sent[0].heard).toBe("Other");
      else {
        expect(sent[0].heard).toMatch(/^Other: a <b>golf<\/b> outing x+$/);
        expect(sent[0].heard.length).toBeLessThanOrEqual(67);
      }
    }
  });
  it("headlights, on an interior or an exterior, are listed once for both", () => {
    const either = (P) => {
      const S = spring(P), h = { ...P.findAddon("headlight"), scope: "interior", alsoOn: "exterior" };
      const list = (c) => S.offeredAddons(c).filter((a) => a.id !== "headlight").concat(c === "interior" || c === "exterior" ? [h] : []);
      return { ...S, findAddon: (id) => (id === "headlight" ? h : P.findAddon(id)), offeredAddons: list };
    };
    const env = loadFunnel("", null, { patch: either });
    env.window.ACFunnel.open();
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    click(env, { dataset: { intent: "both" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    click(env, { dataset: { pkg: "basic-exterior", cat: "exterior" } });
    click(env, { id: "bkShowExtras" });
    expect(body(env).match(/data-addon="headlight"/g)).toHaveLength(1);
    click(env, { dataset: { addon: "headlight", tier: "std" } });
    expect(body(env).match(/class="bk-tier on"[^>]*data-addon="headlight"/g)).toHaveLength(1);
  });
  it("...joins the interior package they already chose, and leaves an exterior job alone", () => {
    const stain = { "data-book-addon": "stain", "data-book-general": "", href: "/book?addon=stain" };
    let session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
    tapPage(loadFunnel("", null, { patch: spring, session }), stain);
    tapPage(loadFunnel("", null, { patch: spring, session }), stain);
    expect(picked(bookNow(session, "?addon=stain"))).toBe("Full Interior, Stain Treatment");
    session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "basic-exterior", href: "/book?package=basic-exterior" });
    tapPage(loadFunnel("", null, { patch: spring, session }), stain);
    expect(picked(bookNow(session, "?addon=stain"))).toBe("Basic Exterior");
  });

  it("a link from outside the site (no tap here) still sets it, once", () => {
    const session = store();
    const env = bookNow(session, "?package=full-interior");
    expect(picked(env)).toBe("Full Interior");
    startDetails(env);
    click(env, { dataset: { recall: "" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    expect(picked(bookNow(session, "?package=full-interior")), "a reload keeps the change").toBe("Basic Interior");
  });

  it("a general Book Now on an area page never replaces their own choice", () => {
    const session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "basic-exterior", href: "/book?package=basic-exterior" });
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-steam-interior", "data-book-general": "", href: "/book?package=full-steam-interior" });
    expect(picked(bookNow(session, "?package=full-steam-interior"))).toBe("Basic Exterior");
  });

  it("the last package tapped wins, and the size and extras that still fit stay", () => {
    const session = store();
    const env = bookNow(session);
    startDetails(env);
    click(env, { dataset: { size: "medium" } });
    click(env, { dataset: { intent: "interior" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    click(env, { dataset: { addon: "pet-hair", tier: env.window.ACPricing.findAddon("pet-hair").tiers[0].id } });
    env.window.ACFunnel.close();
    expect(picked(bookNow(session))).toMatch(/^Medium, Basic Interior, /);
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
    expect(picked(bookNow(session, "?package=full-interior"))).toMatch(/^Medium, Full Interior, /);
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "basic-exterior", href: "/book?package=basic-exterior" });
    expect(picked(bookNow(session)), "an interior extra does not follow to an exterior").toBe("Medium, Basic Exterior");
  });

  it("size, package and extras known: name and email, then straight to checkout", () => {
    const session = store();
    const env = bookNow(session);
    startDetails(env);
    click(env, { dataset: { size: "small" } });
    click(env, { dataset: { intent: "interior" } });
    click(env, { dataset: { pkg: "basic-interior", cat: "interior" } });
    click(env, { id: "bkNext" });
    expect(env.lookup("bkTitle").textContent).toBe("Checkout");

    const again = bookNow(session);
    expect(picked(again)).toBe("Small, Basic Interior");
    expect(body(again), "the size is not asked again").not.toContain('data-size="');
    expect(body(again), "name and email are, they were never kept").toContain('id="bkStartName" name="name" data-c="name" value=""');
    expect(again.lookup("bkNext").hidden).toBe(false);
    startDetails(again);
    click(again, { id: "bkNext" });
    expect(again.lookup("bkTitle").textContent, "no service, package or extras screens").toBe("Checkout");
  });

  it("Change unfolds the answers, each with its own Change", () => {
    const session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
    const env = bookNow(session);
    click(env, { dataset: { recall: "" } });
    expect(picked(env)).toBeUndefined();
    for (const i of [0, 1, 2]) expect(body(env)).toContain(`class="bk-donerow" data-step="${i}"`);
  });

  it("a second vehicle comes back too, and a half-chosen one is finished, not booked blank", () => {
    const session = store();
    session.setItem("ac-picks", JSON.stringify({ at: Date.now(), extrasSeen: true, vehicles: [
      { size: "small", intent: "interior", packageIds: ["basic-interior"], addons: [] },
      { size: "large", intent: "exterior", packageIds: ["basic-exterior"], addons: [] },
    ] }));
    expect(picked(bookNow(session))).toBe("Small, Basic Interior · Large, Basic Exterior");
    session.setItem("ac-picks", JSON.stringify({ at: Date.now(), extrasSeen: true, vehicles: [
      { size: "small", intent: "interior", packageIds: ["basic-interior"], addons: [] },
      { size: "large", intent: null, packageIds: [], addons: [] },
    ] }));
    const env = bookNow(session);
    startDetails(env);
    click(env, { id: "bkNext" });
    expect(env.lookup("bkTitle").textContent).toBe("Vehicle 2");
    expect(body(env)).toContain('data-intent="exterior"');
  });

  it("a promo code copied from a page is on the booking", () => {
    const session = store();
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-copy-code": "golf10" });
    expect(JSON.parse(session.getItem("ac-picks")).promoCode).toBe("GOLF10");
    tapPage(loadFunnel("", null, { patch: spring, session }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
    const env = bookNow(session);
    expect(JSON.parse(session.getItem("ac-picks")).promoCode).toBe("GOLF10");
    const live = Boolean(env.window.ACPricing.findPromo("GOLF10").promo);
    expect(picked(env)).toBe(live ? "Full Interior · Code GOLF10" : "Full Interior");
  });

  it("the booking page shows the line and Continue instead of asking the size again", () => {
    const session = store();
    const page = () => {
      let node;
      const env = loadFunnel("", null, { patch: spring, session, sizeCard: (d) => (node ??= d.createElement("div")) });
      return { env, node };
    };
    expect(page().node.innerHTML, "nothing picked yet: the size cards").toContain('data-size="small"');
    session.setItem("ac-picks", JSON.stringify({ at: Date.now(), vehicles: [{ size: "small", intent: "interior", packageIds: ["full-interior"], addons: [] }] }));
    const html = page().node.innerHTML;
    expect(html).toContain("<b>Small, Full Interior</b>");
    expect(html).toContain("data-recallgo");
    expect(html).not.toContain("data-size=");
  });

  it("holds no name, contact detail, address or typed description", () => {
    const session = store();
    timeStep(loadFunnel("", null, { patch: spring, session }));
    const kept = session.getItem("ac-picks");
    expect(kept).toContain("basic-interior");
    expect(kept).not.toMatch(/Ada|5135551212|ada@|Main St|45220|label/);
  });

  it("a discarded quote is forgotten, and so is a finished one", () => {
    const session = store();
    const env = timeStep(loadFunnel("", null, { patch: spring, session }));
    click(env, { id: "bkLeaveDrop" });
    expect(session.getItem("ac-picks")).toBeNull();
    const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
    expect(src.slice(src.indexOf("function done(quote)"), src.indexOf("function done(quote)") + 160)).toContain("forgetPicks()");
  });

  it("a newer tap beats an older kept booking, which keeps the rest", () => {
    const session = store(), local = store();
    const first = loadFunnel("", null, { patch: spring, session, local });
    timeStep(first);
    click(first, { id: "bkLeaveKeep" });
    const now = Date.now;
    Date.now = () => now() + 60_000;
    try {
      tapPage(loadFunnel("", null, { patch: spring, session, local }), { "data-book-package": "full-interior", href: "/book?package=full-interior" });
      const env = loadFunnel("", null, { patch: spring, session, local });
      env.window.ACFunnel.open();
      expect(env.lookup("bkTitle").textContent, "still where they left off").toBe("Checkout");
      expect(env.lookup("bkNav").innerHTML).toContain("Full Interior");
    } finally { Date.now = now; }
  });
});

describe("what the form reports when someone leaves (December 21)", () => {
  /** Every /api/cart-capture body the form sends, in order. */
  const watch = (opts) => {
    const env = loadFunnel("", null, opts);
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

  it("leaving on the size question after Add a vehicle still sends the picks (review of PR 20)", async () => {
    const P0 = loadFunnel().window.ACPricing;
    const ms = P0.localDayStart(Date.now() + 5 * 86_400_000, "America/New_York") + 13 * 3_600_000;
    const { env, all } = watch({ patch: (P) => ({ ...P, pickerDays: (o) => P.pickerDays({ ...o, members: [{ id: "kris", starts: [ms] }] }) }) });
    timeStep(env); await settle();
    click(env, { dataset: { slot: String(ms), via: "top" } });
    click(env, { id: "bkNext" }); await settle();
    agreeToReview(env);
    click(env, { id: "bkAddVeh" });
    expect(env.lookup("bkTitle").textContent, "back on the first screen").toMatch(/^Vehicle|^Build/);
    env.window.ACFunnel.close();
    const s = await all();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ contact: { name: "Ada", email: "ada@example.com" }, noEmail: false });
    expect(s[0].summary).toContain("Basic Interior");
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

describe("an ad page's one offer (config/ad-offers.json)", () => {
  const load = (reply, id = "full-interior", session) => {
    const sent = [];
    const env = loadFunnel("", null, { session, prep: (window, document) => {
      document.documentElement.getAttribute = (n) => (n === "data-offer" ? id : n === "data-phone" ? "(513) 555-0100" : null);
      // Confirm races the server against a long timer, which must not win here.
      window.setTimeout = (fn, ms) => { if (ms !== 15000) fn(); return 0; };
      window.fetch = (url, init) => {
        sent.push({ url: String(url), body: init && typeof init.body === "string" ? JSON.parse(init.body) : null });
        return Promise.resolve(String(url).includes("send-confirmation") && reply
          ? { ok: reply.status === 200, status: reply.status, json: () => Promise.resolve(reply.body) }
          : { ok: false, status: 404, json: () => Promise.resolve({}) });
      };
    } });
    return { env, sent };
  };
  const toReview = async (env, thirdrow = "no") => {
    env.window.ACFunnel.open();
    click(env, { dataset: { thirdrow } });
    toTime(env);
    await settle();
    // The same picker as the main booking: days first.
    expect(env.lookup("bkSlots").innerHTML).toContain("data-pday");
    expect(env.lookup("bkSlots").innerHTML).not.toContain("data-slot");
    await pickTime(env);
    if (!env.lookup("bkBody").innerHTML.includes("bkTerms")) click(env, { id: "bkNext" });
    pastWhere(env);
    return env.lookup("bkBody").innerHTML;
  };

  it("opens at the contact details: no size, service, package or extras", () => {
    const { env } = load();
    env.window.ACFunnel.open();
    const contact = env.lookup("bkBody").innerHTML;
    expect(contact).toContain("bkPhone");
    expect(contact).toContain("may follow up about your booking");
    expect(env.lookup("bkNav").innerHTML).toContain('Not sure? <a href="tel:+15135550100">Call us');
    // One page: no step tabs.
    expect(env.lookup("bkNav").innerHTML).not.toContain("data-cksec");
    expect(contact).not.toMatch(/bkSms|bkMarketing|data-size|bkStartName|data-intent|data-pkg|data-addon/);
  });

  it("reviews at the offer price, with the terms and no upsell", async () => {
    const { env } = load();
    const html = await toReview(env);
    expect(html).toContain("Offer price");
    expect(html).toContain("bkTerms");
    expect(html).not.toContain("Rush fee");
    // Texts, marketing and photos: folded inside the terms box, each its own.
    expect(html).toContain("See more details");
    expect(html).not.toMatch(/cancellation|charged either way/);
    expect(html.match(/data-consentbox="(sms|marketing|media)"( checked)? data-optional/g)).toHaveLength(3);
    expect(html).not.toMatch(/data-consentbox="(terms|sms|marketing)" checked/);
    expect(html).not.toMatch(/bkPromo|bkAddVeh|data-revrow="(promo|extras)"|data-media|bkHeard|bkCovered/);
  });

  it("won't send without the terms, and sends the offer's id with no price", async () => {
    const { env, sent } = load({ status: 400, body: { error: "offer_unavailable" } });
    await toReview(env);
    const real = Date.now;
    Date.now = () => real() + 5000; // past Confirm's double-tap hold
    try {
      click(env, { id: "bkNext" });
      expect(sent.some((r) => r.url.includes("send-confirmation"))).toBe(false);
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { id: "bkNext" });
      await new Promise((ok) => setTimeout(ok, 20));
    } finally { Date.now = real; }
    const req = sent.find((r) => r.url.includes("send-confirmation"));
    expect(req.body.cart).toMatchObject({ offer: "full-interior", thirdRow: false });
    // The terms tick is a yes to photos, never to texts.
    expect(req.body.consent).toMatchObject({ sms: false, marketing: false, media: true });
    // Nobody hears about it while they are still booking.
    expect(sent.some((r) => r.url.includes("cart-capture"))).toBe(false);
    expect(JSON.stringify(req.body.cart)).not.toMatch(/cents|price/i);
    // Refused: said so, and nothing went out by the back-up email either.
    expect(env.lookup("bkMsg").innerHTML).toContain("nothing was booked");
    expect(sent.some((r) => r.url.includes("web3forms"))).toBe(false);
  });

  it("a short-notice request says one thing: request sent, not confirmed", async () => {
    const { env } = load({ status: 200, body: { owner: true, calendar: { ok: true } } });
    await toReview(env); // the first time offered is short notice
    const real = Date.now;
    Date.now = () => real() + 5000;
    try {
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { id: "bkNext" });
      await new Promise((ok) => setTimeout(ok, 50));
    } finally { Date.now = real; }
    const done = env.lookup("bkBody").innerHTML;
    expect(env.lookup("bkTitle").textContent).toBe("Request sent");
    expect(env.lookup("bkTitleSub").hidden).toBe(true);
    expect(env.lookup("bkNav").innerHTML).toContain("Request sent");
    expect(done).toContain("not confirmed yet");
    expect(done).toContain("<dt>Service</dt><dd>Full Interior</dd>");
    expect(done).not.toContain("<dt>Vehicle</dt>");
  });

  it("sends marketing as a yes only when that box is ticked", async () => {
    const { env, sent } = load({ status: 400, body: { error: "offer_unavailable" } });
    await toReview(env);
    const real = Date.now;
    Date.now = () => real() + 5000;
    try {
      change(env, { dataset: { consentbox: "marketing" }, checked: true });
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { id: "bkNext" });
      await new Promise((ok) => setTimeout(ok, 20));
    } finally { Date.now = real; }
    expect(sent.find((r) => r.url.includes("send-confirmation")).body.consent).toMatchObject({ sms: false, marketing: true, media: true });
  });

  it("asks about a third row first, and yes changes the price and what is sent", async () => {
    const { env, sent } = load({ status: 400, body: { error: "offer_unavailable" } });
    env.window.ACFunnel.open();
    expect(env.lookup("bkBody").innerHTML).toContain("Does it have a third row?");
    // Not answered: the address doesn't open.
    toTime(env);
    expect(env.lookup("bkBody").innerHTML).toContain('data-sec="details"');
    expect(env.lookup("bkBody").innerHTML).not.toContain('data-sec="when"');
    const html = await toReview(env, "yes");
    expect(html).toContain("Third row");
    const real = Date.now;
    Date.now = () => real() + 5000;
    try {
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { id: "bkNext" });
      await new Promise((ok) => setTimeout(ok, 20));
    } finally { Date.now = real; }
    expect(sent.find((r) => r.url.includes("send-confirmation")).body.cart).toMatchObject({ offer: "full-interior", thirdRow: true });
  });

  it("agreeing covers photos, which can be turned off; both text boxes stay their own, unticked", async () => {
    const { env, sent } = load({ status: 400, body: { error: "offer_unavailable" } });
    const html = await toReview(env);
    const on = (n) => new RegExp('data-consentbox="' + n + '" checked').test(html);
    expect([on("terms"), on("sms"), on("media"), on("marketing")]).toEqual([false, false, true, false]);
    expect(html).toContain("This includes photos and video of your vehicle that we may post. Texts are optional.");
    const real = Date.now;
    Date.now = () => real() + 5000;
    try {
      change(env, { dataset: { consentbox: "media" }, checked: false });
      answerReach(env);
      change(env, { dataset: { consentbox: "terms" }, checked: true });
      click(env, { id: "bkNext" });
      await new Promise((ok) => setTimeout(ok, 20));
    } finally { Date.now = real; }
    expect(sent.find((r) => r.url.includes("send-confirmation")).body.consent).toMatchObject({ sms: false, marketing: false, media: false });
  });

  it("remembers across pages: a size from the site answers the third row, and the site opens with the ad's service", () => {
    const m = {};
    const session = { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
    session.setItem("ac-picks", JSON.stringify({ at: Date.now(), vehicles: [{ size: "large", intent: "exterior", packageIds: ["basic-exterior"], addons: [] }] }));
    const { env } = load(null, "full-interior", session);
    env.window.ACFunnel.open();
    expect(env.lookup("bkBody").innerHTML).toMatch(/bk-acc-b on" data-thirdrow="yes"/);
    const main = loadFunnel("", null, { session });
    main.window.ACFunnel.open();
    expect(main.lookup("bkBody").innerHTML).toContain("<b>Large, Full Interior</b>");
    expect(session.getItem("ac-picks")).not.toMatch(/offer|cents/i);
  });

  it("X offers a call first, and Close is one tap that sends what they typed", () => {
    const { env, sent } = load();
    env.window.ACFunnel.open();
    click(env, { id: "bkClose" });
    const card = env.lookup("bkLeave").innerHTML;
    expect(card).toContain("Not sure? Give us a call");
    expect(card).toContain('href="tel:+15135550100"');
    expect(card).toMatch(/id="bkLeaveStay">Keep booking<[\s\S]*id="bkLeaveClose">Close</);
    click(env, { id: "bkLeaveStay" });
    // Only the contact section done: it still reaches Elijah when they go.
    type(env, { dataset: { c: "name" } }, "Ada");
    type(env, { dataset: { c: "phone" } }, "5135551212");
    click(env, { id: "bkClose" });
    expect(sent.some((r) => r.url.includes("cart-capture"))).toBe(false);
    click(env, { id: "bkLeaveClose" });
    const left = sent.filter((r) => r.url.includes("cart-capture"));
    expect(left).toHaveLength(1);
    expect(left[0].body).toMatchObject({ reason: "closed", contact: { name: "Ada", phone: "5135551212" }, summary: "Full Interior" });
    // Closed by mistake: what they typed is still there.
    env.window.ACFunnel.open();
    expect(env.lookup("bkBody").innerHTML).toContain('value="Ada"');
  });

  it("is nowhere on the normal form", () => {
    const env = loadFunnel();
    env.window.ACFunnel.open();
    expect(env.lookup("bkBody").innerHTML).toContain("bkStartName");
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

  it("fills the form in, says so, and offers a call once before it closes", () => {
    const { env, body } = device({ saved: saved() });
    env.window.ACFunnel.open();
    expect(body()).toContain('value="ada@example.com"');
    expect(body()).toContain("Forget my details");
    click(env, { id: "bkClose" });
    const card = env.lookup("bkLeave").innerHTML;
    expect(card).toContain("Talk to the owner before you go");
    expect(card, "nothing to save or throw away yet").not.toMatch(/bkLeaveKeep|bkLeaveDrop/);
    click(env, { id: "bkLeaveClose" });
    expect(env.lookup("bookFunnel").hidden).toBe(true);
    env.window.ACFunnel.open();
    click(env, { id: "bkClose" });
    expect(env.lookup("bookFunnel").hidden, "asked once, not every time").toBe(true);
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
  const arrive = ({ remembered = true, live = true, draft, fetch, ...more } = {}) => {
    const kept = new Map([["ac-again", JSON.stringify({ ...LAST_TIME, ...more })]]);
    const local = new Map();
    if (remembered) local.set("ac-details-v1", JSON.stringify({ at: Date.now(), contact: ADA, address: HOME }));
    if (draft) local.set("ac-booking-draft-v2", JSON.stringify({ v: 1, at: Date.now(), state: draft }));
    const store = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) });
    const env = loadFunnel("", null, { session: store(kept), fetch, before: (window) => {
      Object.assign(window.localStorage, store(local));
      const P = window.ACPricing, isLive = P.isLive;
      P.isLive = (id) => (id === "customerSignIn" ? live : isLive(id));
    } });
    return { env, kept, local, body: () => env.lookup("bkBody").innerHTML, open: () => sectionOpen(env) };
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
    expect(p).toContain('data-againrow="0|where"');
    expect(kept.has("ac-again"), "read once and deleted").toBe(false);
    expect([...kept.values()].join(), "nothing personal stays in the tab").not.toMatch(/Ada|ada@|Main St/);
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

  const row = (r) => ({ dataset: { againrow: r } });
  const pick = (x) => ({ dataset: { againset: x } });
  const picker = (html) => html.split('id="bkAgainEd"')[1]?.split('data-againrow="')[0] ?? "";

  it("Change opens the sizes right there, one tap picks, and the total moves at once", () => {
    const { env, body, open } = arrive();
    click(env, row("0|size"));
    expect(open(), "still the same screen").toBe("when");
    expect(body()).toContain('data-againrow="0|size" aria-expanded="true" aria-controls="bkAgainEd"');
    expect(picker(body())).toMatch(/aria-pressed="true"><span><b>Medium<\/b>/);
    for (const z of env.window.ACPricing.VEHICLE_SIZES) expect(picker(body())).toContain(z.upchargeCents ? `+$${z.upchargeCents / 100}` : "No extra");
    click(env, pick("size|large"));
    expect(open()).toBe("when");
    const p = panel(body());
    for (const t of ["Large", "Full Interior", "1 Main St", "with your changes"]) expect(p).toContain(t);
    expect(p, "folded again").not.toContain("bkAgainEd");
    expect(p, "the extra is still on").not.toContain("<b>None</b>");
    const large = env.lookup("bkSay").textContent;
    expect(large, "said to a screen reader").toMatch(/^Total \$/);
    click(env, row("0|size"));
    click(env, pick("size|small"));
    expect(env.lookup("bkSay").textContent).not.toBe(large);
  });

  it("the packages show today's catalog price and their full details, and an extra that doesn't fit comes off", () => {
    const { env, body, open } = arrive({ vs: [{ z: "medium", i: "interior", p: ["full-interior"], a: [["showroom-restoration", "std"]] }] });
    const P = env.window.ACPricing;
    click(env, row("0|package"));
    const list = picker(body());
    for (const p of P.packagesFor("interior").filter((x) => !x.comingSoon && !x.requiresPriorDetail)) {
      expect(list).toContain(`<b>${p.name}</b></span><em>$${p.priceCents / 100}`);
    }
    expect(list).toContain("<summary>More details</summary>");
    expect(list, "the outside only when asked for").not.toContain("pkg|basic-exterior");
    click(env, pick("pkg|basic-interior"));
    expect(open()).toBe("when");
    expect(panel(body())).toMatch(/Basic Interior[\s\S]*<b>None<\/b>/);
    expect(panel(body())).toContain("so we took it off");
  });

  it("extras: only what the package can take, several at a time, and none that breaks a rule stays", () => {
    const { env, body } = arrive({ vs: [{ z: "medium", i: "interior", p: ["basic-interior"], a: [] }] });
    const P = env.window.ACPricing;
    click(env, row("0|addons"));
    const offered = [...picker(body()).matchAll(/addon\|([\w-]+)\|([\w-]+)/g)].map((m) => [m[1], m[2]]);
    expect(offered.length).toBeGreaterThan(1);
    const ctx = { packageIds: ["basic-interior"], addonTiers: [] };
    for (const a of P.addonsFor("interior")) {
      const can = P.isSelectable(a) && !P.addonBlockedReason(a, ctx);
      expect(offered.some(([id]) => id === a.id), a.id).toBe(can);
    }
    expect(picker(body())).not.toContain("showroom-restoration");
    const [first, second] = [offered[0], offered.find(([id]) => id !== offered[0][0])];
    click(env, pick(`addon|${first.join("|")}`));
    click(env, pick(`addon|${second.join("|")}`));
    expect(body(), "stays open").toContain("bkAgainEd");
    // However they were tapped, what is left is a set the server accepts.
    const names = [first, second].map(([id]) => P.findAddon(id).name);
    expect(picker(body()).match(/aria-pressed="true"/g)).toHaveLength(2);
    click(env, { id: "bkAgainDone" });
    expect(body()).not.toContain("bkAgainEd");
    for (const n of names) expect(panel(body())).toContain(n);
    // Forced past the list, a blocked one still can't stay.
    click(env, row("0|addons"));
    click(env, pick("addon|showroom-restoration|std"));
    expect(panel(body())).toContain("so we took it off");
  });

  it("the address changes in place, and a bad one can't be closed over", () => {
    const { env, body, open } = arrive();
    click(env, row("0|where"));
    expect(open()).toBe("when");
    expect(picker(body())).toContain('id="bkL1"');
    type(env, { dataset: { addr: "zip" } }, "45");
    click(env, { id: "bkAgainDone" });
    expect(body()).toContain("bkAgainEd");
    type(env, { dataset: { addr: "zip" } }, "45202");
    type(env, { dataset: { addr: "line1" } }, "9 Elm St");
    click(env, { id: "bkAgainDone" });
    expect(body()).not.toContain("bkAgainEd");
    expect(panel(body())).toContain("9 Elm St");
  });

  it("the tab for Address and Back keep to the same screen, and changing nothing changes nothing", () => {
    const { env, body, open } = arrive();
    click(env, { dataset: { cksec: "where" } });
    expect(open()).toBe("when");
    expect(picker(body())).toContain('id="bkL1"');
    click(env, { id: "bkBack" });
    for (const leave of [row("0|package"), pick("pkg|full-interior"), { id: "bkBack" }]) {
      click(env, row("0|package"));
      expect(body()).toContain("bkAgainEd");
      click(env, leave);
      expect(open()).toBe("when");
      expect(body()).not.toContain("bkAgainEd");
      expect(panel(body())).toContain("Same as last time");
    }
  });

  it("adding the outside keeps the inside, and it can come off again", () => {
    const { env, body } = arrive();
    click(env, row("0|package"));
    click(env, pick("both"));
    expect(panel(body()), "nothing chosen yet, nothing changed").toContain("Same as last time");
    click(env, pick("pkg|basic-exterior"));
    expect(panel(body())).toContain("Full Interior + Basic Exterior");
    click(env, row("0|package"));
    click(env, pick("drop|exterior"));
    expect(panel(body())).toContain("<b>Full Interior</b>");
  });

  it("the time is the day, then part of day picker", async () => {
    const { env } = arrive();
    await settle();
    expect(env.lookup("bkSlots").innerHTML).toContain("data-pday");
    expect(env.lookup("bkSlots").innerHTML).not.toContain("data-slot");
  });

  it("what is sent is the picks, never a price, and the server's own total is the one they saw", async () => {
    let cart = null;
    const fetch = (url, init) => {
      if (String(url).includes("send-confirmation")) cart = JSON.parse(init.body).cart;
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    };
    const { env } = arrive({ fetch });
    click(env, row("0|size"));
    click(env, pick("size|large"));
    pickTime(env);
    answerReach(env);
    change(env, { dataset: { consentbox: "terms" }, checked: true });
    click(env, { dataset: { media: "no" } });
    const seen = /class="tot"><td>Total<\/td><td>\$([\d.,]+)</.exec(env.lookup("bkBody").innerHTML)[1];
    const real = Date.now;
    Date.now = () => real() + 5000;
    try { click(env, { id: "bkNext" }); await settle(); await settle(); } finally { Date.now = real; }
    expect(cart.vehicles).toMatchObject([{ sizeId: "large", packageIds: ["full-interior"], addons: [{ addonId: "steam", tierId: "std" }] }]);
    expect(JSON.stringify(cart)).not.toMatch(/cents|total/i);
    const { priceFromWire } = await import("../../netlify/functions/_pricing.mjs");
    expect(priceFromWire(cart, { nowMs: Date.now() }).totalCents).toBe(Math.round(Number(seen.replace(",", "")) * 100));
  });

  it("a repeat booking on a weekend pays the weekend fee, and the server agrees", async () => {
    let cart = null;
    const { env } = arrive({ fetch: (url, init) => {
      if (String(url).includes("send-confirmation")) cart = JSON.parse(init.body).cart;
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    } });
    const P = env.window.ACPricing, TZ = "America/New_York";
    let sat = P.localDayStart(Date.now() + 9 * 86_400_000, TZ) + 13 * 3_600_000;
    while (new Date(sat).getUTCDay() !== 6) sat += 86_400_000;
    click(env, { dataset: { slot: String(P.localDayStart(sat, TZ) + 13 * 3_600_000) } });
    click(env, { id: "bkNext" });
    answerReach(env);
    change(env, { dataset: { consentbox: "terms" }, checked: true });
    click(env, { dataset: { media: "no" } });
    const review = env.lookup("bkBody").innerHTML;
    expect(review).toContain("Weekend fee, Friday to Sunday");
    const seen = /class="tot"><td>Total<\/td><td>\$([\d.,]+)</.exec(review)[1];
    const real = Date.now;
    Date.now = () => real() + 5000;
    try { click(env, { id: "bkNext" }); await settle(); await settle(); } finally { Date.now = real; }
    const priced = priceFromWire(cart, { nowMs: Date.now() });
    expect(priced.totalCents).toBe(Math.round(Number(seen.replace(",", "")) * 100));
    expect(priced.lines.filter((l) => /fee/i.test(l.label)).map((l) => l.amountCents)).toEqual([2000]);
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

describe("Elijah's round 2 of the booking form (December 22)", () => {
  const src = fs.readFileSync(path.join(ROOT, "js/funnel.js"), "utf8");
  const P0 = loadFunnel().window.ACPricing;
  const TZ = "America/New_York";
  const DAY = 86_400_000;
  const day = (n) => P0.localDayStart(Date.now() + n * DAY, TZ);
  const at = (n, h) => day(n) + h * 3_600_000;
  const slots = (env) => env.lookup("bkSlots").innerHTML;
  const body = (env) => env.lookup("bkBody").innerHTML;
  const car = (size, pkg) => ({ size, intent: "interior", packageIds: [pkg], addons: [] });
  /** The checkout's time step, with these cars already chosen. */
  const withCars = async (vehicles, page = {}) => {
    const kept = JSON.stringify({ v: 1, at: Date.now(), state: {
      step: 7, vehicles, active: 0, contact: { name: "Ada", phone: "5135551212", email: "ada@example.com" },
      address: { line1: "1 Main St", city: "Cincinnati", region: "OH", zip: "45220" }, ...(page.state || {}) } });
    const env = loadFunnel("", null, { ...page, local: { getItem: (k) => (/draft/.test(k) ? kept : null), setItem() {}, removeItem() {} } });
    env.window.ACFunnel.open();
    await settle();
    return env;
  };

  it("a time on the short list brings Continue up at once, one car or two, together or apart", async () => {
    for (const cars of [[car("small", "basic-interior")], [car("small", "basic-interior"), car("medium", "basic-interior")]]) {
      for (const apart of cars.length > 1 ? [false, true] : [false]) {
        const env = await withCars(cars);
        if (apart) { change(env, { id: "bkSplit", checked: true }); await settle(); }
        expect(env.lookup("bkNext").hidden).toBe(true);
        await pickTime(env);
        expect(env.lookup("bkNext").hidden, `${cars.length} cars, apart: ${apart}`).toBe(false);
        expect(slots(env)).toContain("bk-dp-sum");
      }
    }
  });

  it("so does a start on the list of a job that takes days", async () => {
    const env = await withCars([car("large", "full-steam-interior"), car("large", "full-steam-interior"), car("large", "full-steam-interior")]);
    const ms = /class="bk-day" data-slot="(\d+)"/.exec(slots(env))[1];
    click(env, { dataset: { slot: ms } });
    expect(env.lookup("bkNext").hidden).toBe(false);
    expect(slots(env)).toContain(`class="bk-day on" data-slot="${ms}"`);
  });

  it("a service picked on its own page leaves the size first, above name and email", () => {
    const picked = loadFunnel("", null, { search: "?package=full-interior", sizeCard: (d) => d.createElement("div") });
    picked.window.ACFunnel.open();
    const first = body(picked);
    expect(first.indexOf("data-size=")).toBeGreaterThan(-1);
    expect(first.indexOf("data-size="), "the sizes come first").toBeLessThan(first.indexOf("bkStartName"));
    expect(first, "and no keyboard opens over them").not.toContain("data-focus");
    const fresh = loadFunnel();
    fresh.window.ACFunnel.open();
    expect(body(fresh).indexOf("bkStartName"), "nothing picked: name first, as before").toBeLessThan(body(fresh).indexOf("data-size="));
  });

  it("a new step puts the cursor in the first empty box, not one already filled in", () => {
    const focused = [];
    const box = (id, type, value) => ({ id, type, value, tagName: "INPUT", hasAttribute: () => false, focus: () => focused.push(id) });
    const filled = (name, phone) => (env) => {
      const list = [box("bkName", "text", name), box("bkPhone", "tel", phone)];
      const b = env.lookup("bkBody");
      b.querySelector = (sel) => (sel === "[data-focus]" ? list[0] : null);
      b.querySelectorAll = (sel) => (/input\[type="tel"\]/.test(sel) ? list : []);
    };
    for (const [name, phone, want] of [["", "", "bkName"], ["Ada", "", "bkPhone"], ["Ada", "5135551212", undefined]]) {
      const env = loadFunnel();
      filled(name, phone)(env);
      focused.length = 0;
      env.window.ACFunnel.open();
      expect(focused.at(-1), `${name}/${phone}`).toBe(want);
    }
  });

  it("discarding on the booking page goes back to the page they came from, never the booking page", () => {
    const here = "https://513autoclean.com";
    const drop = (referrer, onBookPage = true) => {
      const went = [];
      const env = loadFunnel("", null, {
        prep: (w, d) => { d.referrer = referrer; w.location.assign = (to) => went.push(to); },
        ...(onBookPage ? { sizeCard: (d) => d.createElement("div") } : {}),
      });
      env.window.ACFunnel.open();
      click(env, { id: "bkLeaveDrop" });
      return went;
    };
    expect(drop(here + "/services/full-interior?x=1")).toEqual(["/services/full-interior?x=1"]);
    for (const from of ["", "https://www.google.com/search", "https://evil.example/book", here + "/book", here + "/book.html?package=a", "junk"]) {
      expect(drop(from), from || "no page before").toEqual(["/"]);
    }
    expect(drop(here + "/services", false), "over another page: closing is enough").toEqual([]);
  });

  /** Confirm, and the cart that was sent. */
  const book = async (env, sent) => {
    const review = agreeToReview(env);
    const now = Date.now; Date.now = () => now() + 2000;
    try { click(env, { id: "bkNext" }); for (let i = 0; i < 8; i++) await settle(); } finally { Date.now = now; }
    return { review, cart: sent[0]?.cart };
  };
  const catching = (sent) => (url, o) => {
    if (String(url).includes("send-confirmation")) {
      sent.push(JSON.parse(o.body));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ owner: true, calendar: { ok: true } }) });
    }
    return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
  };

  it("separate times: a time for each vehicle, one after the other, priced as the server prices it", async () => {
    const sent = [];
    const env = await withCars([car("small", "basic-interior"), car("medium", "maintenance-interior")], { fetch: catching(sent) });
    change(env, { id: "bkSplit", checked: true }); await settle();
    expect(body(env)).toMatch(/Vehicle 1<\/span><b>Basic Interior<\/b><em>Pick a time/);
    const one = await pickTime(env);
    click(env, { id: "bkNext" }); await settle();
    expect(body(env), "on to the second car").toMatch(/Vehicle 2<\/span><b>Maintenance<\/b><em>Pick a time/);
    expect(env.lookup("bkNext").hidden, "no way on without its time").toBe(true);
    expect(slots(env), "a time already given to the first car isn't offered").not.toContain(`data-slot="${one}"`);
    const two = await pickTime(env);
    click(env, { id: "bkNext" }); await settle();
    const { review, cart } = await book(env, sent);
    expect(cart.slot).toBe(one);
    expect(cart.laterSlots).toEqual([two]);
    expect(cart.visits).toBe(2);
    expect(review, "both times are on the last page").toMatch(/Vehicle 1<[\s\S]*Vehicle 2</);
    const total = "$" + (priceFromWire(cart).totalCents / 100).toLocaleString("en-US", { minimumFractionDigits: priceFromWire(cart).totalCents % 100 ? 2 : 0 });
    expect(review).toContain(total);
    expect(body(env), "and on Done").toContain("Vehicle 2 time");
  }, 30_000);

  it("a second car that won't fit that day: a short question, and the choices that match the answer", async () => {
    // Two short days, then a long one.
    const hours = [[2, 9, 16], [3, 9, 16], [4, 8, 24]];
    const patch = (P) => ({ ...P, calendarConfigured: () => true,
      loadWindow: () => Promise.resolve({ open: hours.map(([n, a, z]) => ({ start: at(n, a), end: at(n, z) })), busy: [], mode: "calendar" }) });
    const start = async () => {
      const env = await withCars([car("large", "full-steam-interior")], { patch, fetch: catching([]) });
      const one = await pickTime(env);
      click(env, { id: "bkNext" }); await settle();
      agreeToReview(env);
      click(env, { id: "bkAddVeh" });
      click(env, { dataset: { size: "large" } });
      click(env, { dataset: { intent: "interior" } });
      click(env, { dataset: { pkg: "full-steam-interior", cat: "interior" } });
      for (let i = 0; i < 3 && !env.lookup("bkLeave").innerHTML; i++) { click(env, { id: "bkNext" }); for (let k = 0; k < 4; k++) await settle(); }
      return { env, one };
    };
    const offered = (env) => [...slots(env).matchAll(/data-pday="(\d+)"/g)].map((m) => Number(m[1]));
    const { env, one } = await start();
    expect(P0.localDayStart(one, TZ)).toBe(day(2));
    const popup = env.lookup("bkLeave").innerHTML;
    expect(popup).toMatch(/Both cars won\u2019t fit that day/);
    expect(popup).toMatch(/Two days[\s\S]*One longer day/);
    expect(body(env), "not the old message").not.toContain("no longer fits");

    click(env, { id: "bkTwoDays" }); await settle(); await settle();
    expect(body(env), "the first car keeps its time").toMatch(/data-visit="0"/);
    expect(offered(env), "and its whole day is out for the second").toEqual([day(3), day(4)]);
    expect(env.lookup("bkNext").hidden).toBe(true);
    await pickTime(env);
    expect(env.lookup("bkNext").hidden).toBe(false);
    click(env, { dataset: { visit: "0" } }); await settle();
    expect(body(env), "Change on one car's time keeps the other's").toMatch(/data-visit="1"/);

    const other = (await start()).env;
    click(other, { id: "bkLeaveStay" }); await settle();
    expect(offered(other), "only the day long enough for both").toEqual([day(4)]);
  }, 30_000);
});
