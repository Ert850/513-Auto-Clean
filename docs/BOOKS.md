# The owner's Books

December 24. In the team app (`/admin`), a **Books** tab only owners get: what came in, what it cost, what's left, the charts from the accounting sheet, and a list of what needs a look. Estimates, not a tax return, and the page says so.

## What fills it in

| From | What lands in the books | When |
|---|---|---|
| Team app | Each payment on a job: price, sales tax, tip, how it was paid | When Books is opened, and once a day |
| Website | A job paid online, on the day of the job | Same |
| Stripe and PayPal | The fee they kept, and refunds. Read only | Same, for 120 days after a payment |
| Drives | Miles between the day's jobs, from the addresses. The owner says yes or changes the number | The day after |
| Accounting sheet | Every row for 513 Auto Clean. Read only | At most every 10 minutes while Books is used, and once a day |
| The owner | A cost with an optional receipt photo, or a monthly bill that adds itself | When saved, or on its day |

Not automatic: a fee on Venmo, Zelle or Cash App unless the sheet has it, pay sent through Gusto (type it in, or on the sheet), and any bill that only arrives by email.

A job with no payment marked is never counted. It's listed under Needs a look the day after.

## The rules (all in `_books.mjs`)

- **Money in** = the price after any discount + a card fee the customer paid + tips that came through the business - refunds.
- **Costs** = every cost, card fees once, and the owner's miles times the rate that day.
- **Profit** = money in - costs. **Sales tax is on neither side.** It's money held for the state.
- **A helper's tip** has its own line and is never shown as the owner's. It counts in because payroll pays it out, and that cost is in the payroll entry. A helper's cash tip was kept by them, so it's shown and not counted.
- **A refund** comes off the price, the tax and the tip in proportion, to the cent.
- **A gift card** counts when it's used on a job, not when it's bought.
- **Gross margin** = (work - job supplies) / work. **Jobs** need a price: a tip on its own isn't one.
- **A helper's miles** are shown and cost nothing here: they're paid in payroll.
- **Miles** use the rate on the owner's sheet until they say otherwise. A newer IRS rate is offered, never switched to by itself.
- Money is whole cents. The sheet has fractions of a cent, so a month can differ from it by a cent or two.

## The sheet

The tab is Form Responses 1, and the columns are in `COLS`. The app asks Google for those columns and no others. **Purpose** has names in it: it's looked at once to spot a fee row, then dropped, so it's never stored or sent to the browser. The app can't write to the sheet: its sign-in only allows reading.

It adds up the entries, never the sheet's own totals (column D and the Monthly tabs), so a formula changed there changes nothing here. Tax comes out the same whether or not the sheet's tax formula takes the discount off first. A new year needs nothing new on the sheet.

**Once, not twice.** A job in the app and on the sheet counts once. Same price, a day apart at most, and the same tip or total is a sure match, and the app's is used. Anything less sure is left out and asked about, so nothing is doubled while it waits.

**Needs a look** has: a finished job with no payment, a maybe-match, two rows alike, a cost with no category, a tip on a job the owner and a helper both did, a tip over half the price, a row whose parts don't make what was received, a row that's half filled in, a monthly cost with a month missing, drives to confirm and a new mileage rate. Each says how it's counted until it's answered. Answers can be undone under Sheet, miles and answers.

## Settings (Netlify, Functions scope)

| Variable | For |
|---|---|
| `BOOKS_SHEET_ID` | The long part of the sheet's address. Without it the sheet isn't read, and a CSV can be brought in instead |
| `BOOKS_SERVICE_ACCOUNT_JSON` | The key of a Google service account the sheet is shared with as a Viewer. The Google Sheets API must be on in its project |

`GOOGLE_SERVICE_ACCOUNT_JSON` works too if it's already set, but **don't add that one just for the books**: the booking calendars would start using it (`_gcal.mjs`), and bookings would fail until every calendar was shared with it.

Miles need `GOOGLE_MAPS_SERVER_KEY` and the shop's address, as on the booking form.

## Storage and who sees it

Blobs store `books` (`books-preview` anywhere but the live site, so a test never touches the real books). Receipt photos are in the crew store under `photo/books/`. A correction keeps what was there before, and a cost taken out is marked, not erased. Everything is kept until it's removed by hand.

`/api/books` checks for an owner before it reads the request. A detailer gets `owner_only` and nothing else, whatever they ask.

**When something fails:** the page still opens with what it had, and says which part didn't answer. The log has `books sheet`, `books jobs`, `books bills` or `books fee` with the reason, and no names.

With `ADMIN_PHONES` set, Books also needs the second lock (`OWNER-LOCK.md`).

## Files

- `netlify/functions/_books.mjs` (every formula, no network), `_booksheet.mjs` (Google and CSV), `_bookfacts.mjs` (fees and refunds), `books.mjs` (the endpoint), `books-refresh.mjs` (once a day, live site only).
- `js/books.js` (the page and its charts), the Books part of `team.css`.
- Tests: `web/lib/books.test.ts`. Try it with made-up numbers: `node tools/crew-demo/server.mjs`.
