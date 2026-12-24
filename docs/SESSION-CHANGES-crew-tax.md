# Session changes: tips by percent, and sales tax in the team app (December 24, 2026, branch `elijah-crew-paypal`)

How it works: `docs/SALES-TAX.md`.

## What changed
- **Tips:** No tip, 15%, 20%, 25% and Custom, with the dollars under each, for every way to pay. A percent of the price before tax.
- **Every total is itemized:** price, sales tax, tip, total. On the job, the payment screens, the customer's PayPal and Venmo page, and Stripe's checkout page.
- **Tax is stored on each payment**, with its rate, state and county.
- **Settings > Sales tax:** a switch per state, off until the owner says they're registered there. On, a price typed in the app gets the tax for the job's address added on top.
- **An address the ZIP can't settle** goes to the owner's "Needs you" list instead of a guess.
- **Tax report** by month, place and way to pay, with a spreadsheet.
- **`config/sales-tax.json`** holds every rate, its source and its start date. The booking site reads the same file. Same rates as before.

## What didn't change
Booking prices, the calendar event, the emails, and what anyone is charged while the switches are off.

## What to test (Deploy Preview)
1. A booked job: collect with 20%. The tip is 20% of the price before tax, and the total adds up.
2. PayPal or Venmo: the customer's page shows price, sales tax, tip and total.
3. Card on their phone: Stripe's page lists the same three lines.
4. Pay part in cash and the rest by card. The Tax report shows both, and the tax adds up to the booking's.
5. Turn on Ohio, open a job with no price, type one: the tax is added once.
6. A booking from the site: its total is the same with Ohio on or off.
7. A gift card with a tip chosen: the card pays the job, then the app asks for the tip.
8. Download the spreadsheet.

## Not covered
- Refunds made in Stripe or PayPal don't come off the report.
- The customer can't pick the tip on their own phone. An idea for later.
