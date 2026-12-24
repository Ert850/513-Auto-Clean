/**
 * County and rate by ZIP, against the Ohio Department of Taxation's own
 * tables (sources in tax.ts). Before December 21, 2026 every 451 ZIP but one
 * was charged as Hamilton County, and every 450 ZIP but one as Butler.
 */
import { describe, expect, it } from "vitest";
import { OHIO_ZIPS, SEED_TAX_TABLE as T, computeTax, lookupRate } from "./tax.js";
import areas from "../../../config/areas.json" with { type: "json" };

const at = (zip: string) => { const r = lookupRate(zip, T, 2026); return [r.county, r.rateBp]; };

describe("Ohio sales tax by ZIP", () => {
  it.each([
    ["45040 Mason", "warren", 725], ["45036 Lebanon", "warren", 725], ["45039 Maineville", "warren", 725], ["45152 Morrow", "warren", 725],
    ["45002 Cleves", "hamilton", 780], ["45030 Harrison", "hamilton", 780], ["45052 North Bend", "hamilton", 780], ["45174 Terrace Park", "hamilton", 780], ["45140 Loveland", "hamilton", 780],
    ["45103 Batavia", "clermont", 675], ["45150 Milford", "clermont", 675], ["45157 New Richmond", "clermont", 675], ["45122 Goshen", "clermont", 675],
    ["45011 Hamilton", "butler", 650], ["45014 Fairfield", "butler", 650], ["45069 West Chester", "butler", 650],
    ["45154 Mount Orab", "brown", 700], ["45177 Wilmington", "clinton", 725], ["45133 Hillsboro", "highland", 725], ["45070 West Elkton", "preble", 725],
    ["45220 Cincinnati", "hamilton", 780],
  ])("%s", (place, county, rateBp) => {
    expect(at(place.slice(0, 5))).toEqual([county, rateBp]);
  });

  it("a $235 detail in Mason is taxed $17.04, not Butler's $15.28", () => {
    expect(computeTax(23500, "45040", T, 2026).taxCents).toBe(1704);
  });

  it("every ZIP names a county that has a rate, and no ZIP is listed twice", () => {
    for (const [zip, c] of Object.entries(T.zipToCounty)) {
      expect(T.rates.some((r) => r.county === c.county && r.state === c.state), zip).toBe(true);
    }
    const zips = Object.values(OHIO_ZIPS).join(" ").split(" ");
    expect(new Set(zips).size).toBe(zips.length);
  });

  it("no ZIP we serve falls back to the default rate", () => {
    for (const zip of Object.values(areas.areas).flat()) expect(lookupRate(zip as string, T, 2026).usedFallback, zip as string).toBe(false);
  });
});
