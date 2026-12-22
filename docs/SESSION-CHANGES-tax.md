# Session changes: sales tax by county (December 21, 2026, branch `elijah-dec21-tax`)

**What was wrong.** The booking form and the emails charged the wrong county's rate on many ZIPs outside Cincinnati.

| ZIPs | Charged as | Now | Rate then, now |
|---|---|---|---|
| 45040 Mason, 45039, 45005, 45065, 45066 and the rest of Warren's 450 ZIPs (not 45036) | Butler | Warren | 6.50%, 7.25% |
| 45036 Lebanon | Warren | Warren | 6.75%, 7.25% |
| 45152 Morrow, 45162 | Hamilton | Warren | 7.80%, 7.25% |
| 45002 Cleves, 45030 Harrison, 45052 North Bend, 45001, 45033, 45041, 45051 | Butler | Hamilton | 6.50%, 7.80% |
| 45150 Milford, 45157, 45122 and the rest of Clermont's 451 ZIPs (not 45103) | Hamilton | Clermont | 7.80%, 6.75% |
| Brown, Clinton, Highland, Adams and Preble ZIPs | Hamilton or Butler | their own | 7.00% or 7.25% now |

**Root cause.** The table matched on the first three digits (450, 451) with one exception each, and rates were only rechecked once a year while Ohio counties can change them every quarter. Warren's rise to 7.25% on October 1, 2026 fell in between.

**Sources** (Ohio Department of Taxation; the links are in `web/lib/pricing/tax.ts`): the rate map effective October 2026, the bulletin on Warren County, and the table of post offices, ZIPs and counties.

**Not settled**
- **ZIPs that cross a county line** (45140, 45241, 45244, 45245, 45249 among them) follow the county the state's table names. Every 452 ZIP is Hamilton there, including 45245, much of which may be in Clermont. Only the address is exact, in the state's Finder.
- **Past bookings** at these ZIPs were charged the old rates: for the CPA, with the first return.
- **January 1:** `taxYear.test.ts` starts failing until the rates are checked for 2027. That is on purpose.

**What to test:** a booking to 45040 shows "Sales tax, 7.25%"; 45150 shows 6.75%; 45002 shows 7.80%.
