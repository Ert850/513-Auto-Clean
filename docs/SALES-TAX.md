# Sales tax

How the site and the team app work out sales tax. Notes on how the code behaves, with the official pages behind it. Not tax advice.

## Two places charge it

| | Booking site | Team app |
|---|---|---|
| When | Every priced booking | Only a price typed in the app, in a state the owner switched on |
| Rate | The job ZIP's county (Ohio), 6% Kentucky, 7% Indiana | The same table |
| Unsure of the ZIP | Falls back to the nearest rule, then Hamilton County | Adds nothing and asks the owner |
| Switch | `website` per state in `config/sales-tax.json` (all on, as before) | Settings > Sales tax (all off) |

Turning `website` off for a state takes its tax line and its tax off new bookings from the next deploy. `terms.html` says Kentucky and Indiana rates are collected, so change that line with it.

## Never twice

A booking's `TOTAL:` already has the site's `Sales tax, 7.80%: $18.33` line in it. The app reads that line, shows it, and never adds to it, on or off (`_tax.mjs`, `taxIn`). A calendar price with no tax line is flagged for the owner once that state is on: added, already in the price, or none.

## Rules

- **Rounding:** tax and tips go to the nearest cent, half a cent up.
- **Tips** are a percent of the price before tax. They are never taxed and never counted as sales.
- **Each payment keeps its share** of the job's tax, with the rate, state and county (`stampTax`). Shares of a job paid in parts add up to its tax exactly.
- **Gift cards** are a way to pay: the job's tax is the same with one or without, and selling a card isn't taxed.
- **Ohio** goes by county, so a ZIP on a county line (`splitZips`) is asked about. Those are the known ones; there may be more. The state's own lookup, by address: https://thefinder.tax.ohio.gov
- **Inside or outside work** is read from the package names. A job with both, where only one is taxed, is asked about.

## The month's report

Settings > Tax report. By place and way to pay, by the day the money came in: sales before tax, taxed sales, sales with no tax, tax collected, and what to set aside. Copy it, or download the spreadsheet (places first, then every payment). Bookings paid on the website count on the job's day. Bookings with nothing marked as paid are listed apart and not counted. Refunds made in Stripe or PayPal aren't taken off. Nothing is filed or paid.

## Changing a rate

Ohio counties can change on January 1, April 1, July 1 and October 1. Add a new row with its `from` date to `config/sales-tax.json`, keep the old one, set `checked`, then `cd web && npm run build:server && npm run build:funnel`. The rate used is the one in force on the day of the job (the app) or the day of the booking (the site). `taxYear.test.ts` fails each January until `ratesYear` is moved on.

## What the official pages say (read December 24, 2026)

- **Ohio** lists washing, cleaning, waxing, polishing and painting a motor vehicle as taxable: [ORC 5739.01(B)(3)](https://codes.ohio.gov/ohio-revised-code/section-5739.01). The rate goes by where the customer receives the service: [ORC 5739.033](https://codes.ohio.gov/ohio-revised-code/section-5739.033). Rates: [map, October 2026](https://dam.assets.ohio.gov/image/upload/tax.ohio.gov/tax_analysis/tax_data_series/sales_and_use/Salestaxmap.pdf). Gift cards: [OAC 5703-9-15](https://codes.ohio.gov/assets/laws/administrative-code/authenticated/5703/0/9/5703-9-15_20261210.pdf). No Ohio page found on tips for this kind of work.
- **Kentucky** taxes only the services it lists, at 6%: [KRS 139.200](https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=58186). Car washing and detailing aren't named. Upholstery and carpet cleaning are, under janitorial services, so interior work is unclear.
- **Indiana** says washes, polishing and waxing at service stations aren't taxed: [Bulletin 15](https://www.in.gov/dor/files/sib15.pdf), and generally doesn't tax services: [Bulletin 89](https://www.in.gov/dor/files/sib89.pdf). Interior cleaning isn't mentioned. The site charges 7% there, which needs an answer from the state or a tax person.
