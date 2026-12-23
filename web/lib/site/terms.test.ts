import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CAPABILITIES, GATED_COPY, IN_PERSON, copyFor, isLive } from "./capabilities.js";
import { DEFAULT_RULES as R } from "../pricing/rules.js";

/**
 * The terms page is generated, so this checks the generator actually ran and
 * that nothing was hand-edited back out of step.
 *
 * The important one is the LAST block: a claim that depends on a feature must
 * not appear while that feature is switched off. That is the check that would
 * have caught the self-service booking link being promised before it existed.
 */
const terms = readFileSync(fileURLToPath(new URL("../../../terms.html", import.meta.url)), "utf8");
const text = terms.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("the terms page is generated, not hand-maintained", () => {
  it("has no placeholder left unfilled", () => {
    expect(terms).not.toContain("PLACEHOLDER");
  });

  it("still carries every marker, so the next build can rewrite it", () => {
    for (const name of [
      "EFFECTIVE", "CONFIRMATION", "TRAVEL_BASIS", "PAYMENT_METHODS",
      "MESSAGES", "CANCEL", "CHANGES", "HOWTOCHANGE",
    ]) {
      expect(terms, name).toContain(`<!-- TERMS:${name}:START -->`);
      expect(terms, name).toContain(`<!-- TERMS:${name}:END -->`);
    }
  });
});

describe("every number matches the pricing rules", () => {
  it("no cancellation fee anywhere, and we may choose not to serve someone who cancels (owner, December 22)", () => {
    expect([R.cancelMidWindowBp, R.cancelLateWindowBp, R.lateRescheduleFeeBp]).toEqual([0, 0, 0]);
    expect(text).toContain("There is no fee to cancel or move a booking.");
    expect(text).toContain("If you cancel your detail, we reserve the right not to serve you again.");
    expect(text).not.toMatch(/late move fee|cancellation fee|of the booking, kept|cancel late/i);
  });

  it("quotes the short notice change rate", () => {
    expect(text).toContain(`${R.shortNoticeChangeBp / 100}% short notice rate`);
  });
});

describe("no claim outruns the build", () => {
  it("uses the right half of every gated sentence", () => {
    for (const row of GATED_COPY) {
      const wanted = copyFor(row.id);
      const unwanted = isLive(row.capability) ? row.notYet : row.live;

      const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      expect(text, `${row.id} should say the ${isLive(row.capability) ? "live" : "not yet"} version`)
        .toContain(strip(wanted));

      // Only meaningful when the two halves actually differ.
      if (strip(unwanted) !== strip(wanted)) {
        expect(text, `${row.id} must not still say the other version`).not.toContain(strip(unwanted));
      }
    }
  });

  it("does not mention a booking link while there is no booking link", () => {
    if (!isLive("bookingLink")) {
      expect(text.toLowerCase()).not.toContain("booking link");
    }
  });

  it("does not promise ONLINE wallet checkout we cannot take", () => {
    // Two different claims wear the same brand names, and only one of them
    // depends on a Stripe key.
    //
    //   "pay by Apple Pay on the day"  is Elijah holding a phone reader. True
    //                                  now, true with no integration at all.
    //   "pay by Apple Pay at checkout" is a wallet button on this website.
    //
    // The first version of this test banned the words outright, which was
    // right while the only mention was the checkout one, and became wrong the
    // moment the terms started listing what he can take in a driveway. So it
    // now reads the sentence around the name.
    if (isLive("digitalWallets")) return;

    for (const w of ["Apple Pay", "Google Pay", "PayPal", "Venmo"]) {
      const sentences = text.split(/(?<=[.!?])\s+/).filter((x) => x.includes(w));
      for (const sentence of sentences) {
        expect(
          sentence,
          `"${w}" is offered as online checkout, but digitalWallets is off`,
        ).not.toMatch(/at checkout|when you book|pay (?:in full )?online|on this (?:page|site|website)/i);
      }
    }
  });

  it("says in-person payment is in person", () => {
    // The list only means anything if it is pinned to the day of the detail.
    // "We take Venmo" on its own reads as a checkout button.
    expect(text).toMatch(/On the day you can pay by/);
    expect(text).toContain(IN_PERSON);
  });

  it("keeps a reason on every capability that is not live", () => {
    // So the switch is never just off with nobody knowing why.
    for (const c of CAPABILITIES.filter((x) => !x.live)) {
      expect(c.blockedBy, c.id).toBeTruthy();
    }
  });
});

describe("what steam and ozone can do", () => {
  it("section 7 carries the note Elijah approved, word for word", () => {
    const section = terms.slice(terms.indexOf('id="results"'), terms.indexOf('id="damage"'));
    expect(section).toContain(
      "When we say we steam clean or sanitize, we mean we clean the surface and go over it with high-heat steam, which lowers the amount of bacteria on it. We don't test for germs. It is not a medical or disinfection service, and we don't promise that all germs, allergens or smells are gone.",
    );
  });

  it("the catalog doesn't claim more than the note does", () => {
    const catalog = ["addons.ts", "seed.ts"]
      .map((f) => readFileSync(new URL(`../catalog/${f}`, import.meta.url), "utf8"))
      .join("\n");
    expect(catalog).not.toMatch(/sanitiz|kills bacteria|dries in minutes|leaves nothing behind|seat foam/i);
  });
});
