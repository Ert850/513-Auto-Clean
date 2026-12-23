/** Book link words come from config/booking-page.json bookLinkParams; values from the catalog. */
import { describe, expect, it } from "vitest";
import { BOOK_INTENTS, BOOK_LINK_PARAMS, arrivalQuery, arrivalStainType, arrivalStainWith, parseArrival } from "./bookLinks.js";

describe("Book link parameters", () => {
  it("round-trip every kind through the address", () => {
    for (const [kind, id] of [["package", "full-interior"], ["interest", "showroom-exterior"], ["intent", "exterior"], ["browse", "1"]] as const) {
      const q = arrivalQuery(kind, id);
      expect(q).toBe(`?${BOOK_LINK_PARAMS[kind]}=${id}`);
      expect(parseArrival(q)).toEqual({ kind, id });
    }
  });
  it("only accept what the catalog has", () => {
    expect(BOOK_INTENTS).toEqual(expect.arrayContaining(["interior", "exterior"]));
    expect(arrivalQuery("addon", "stain")).toBe(`?${BOOK_LINK_PARAMS.addon}=stain`);
    expect(parseArrival(`?${BOOK_LINK_PARAMS.addon}=stain`)).toEqual({ kind: "addon", id: "stain" });
    // Listed, not bookable today; and no such thing.
    expect(arrivalQuery("addon", "paint-correction")).toBe("");
    expect(arrivalQuery("addon", "boats")).toBe("");
    expect(arrivalQuery("intent", "boats")).toBe("");
    expect(arrivalQuery("package", "no-such-package")).toBe("");
    expect(parseArrival(`?${BOOK_LINK_PARAMS.package}=no-such-package`)).toBeNull();
    expect(parseArrival("?utm_source=gbp")).toBeNull();
    expect(arrivalStainType("head-rest")).toBe("?addon=stain&stain=head-rest");
    expect(parseArrival(arrivalStainType("head-rest"))).toEqual({ kind: "addon", id: "stain", stain: "head-rest" });
    expect(parseArrival("?addon=stain&stain=made-up")).toEqual({ kind: "addon", id: "stain" });
    expect(arrivalStainType("made-up")).toBe("?addon=stain");
    expect(parseArrival(arrivalStainWith("full-interior")), "an interior with a stain visit").toEqual({ kind: "package", id: "full-interior", addon: "stain" });
  });
});
