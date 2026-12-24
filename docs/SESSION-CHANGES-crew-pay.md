# Session changes: one code for paying, Stripe first (branch `elijah-pay`, December 24)

Elijah asked for Stripe as the default, and for the customer to pick the tip, the way to pay, a receipt and a review on their own phone. How it works: `docs/DETAILER-APP.md`, "The customer's phone".

## Added
- **Customer pays on their phone**, the main button after Collect, with **Cash** beside it. Everything else is under Other ways to pay.
- On `/pay`: a tip (none picked for them), Stripe first, then PayPal and Venmo, then a receipt by email and one plain Google review question.
- The detailer sees each step: waiting, choosing a tip, paying, paid.
- `_payafter.mjs`: the receipt and the review rule (once in six months, never again after they opened it).
- `onsiteStripe` in `capabilities.ts`: the switch that turns it off whatever key is set.
- Settings > Connections says Connected, Test mode or Not set up, for Stripe and for PayPal.
- What Stripe or PayPal kept (`feeCents`) on a payment, when they say so.
- A pretend Stripe page in `tools/crew-demo`.

## Changed
- "Card on their phone" and "PayPal or Venmo" are one code. `card_start` and `paypal_start` still answer a phone that has last week's app open.
- The live site takes live keys only, and test sites take test keys only. Before, a live PayPal setting also worked on a preview.
- Changing the price, part payments, "can't finish" and a gift card now also turn off a code that's up.
- A card payment that arrives after another payment, or after its code was closed, goes on "Needs you". Only PayPal's did.
- The review row in Finish up knows when the customer was already asked, on their phone or on a recent job.

## Left out
- **Receipts by text.** There's no approved way to text someone who only gave a number to pay.

## For the owner to decide
- The privacy policy doesn't name Stripe or PayPal for paying on the job, or the receipt email. Legal pages weren't touched.
- GoHighLevel can send its own review request when a job reaches Completed. It doesn't know this page already asked, so one of the two should go.

## What to test (Deploy Preview with test keys, then one small real payment)
1. Settings > Connections: Stripe says Test mode.
2. A test job: Collect, Customer pays on their phone, scan with a second phone, pick 20%, pay with Stripe's test card 4242 4242 4242 4242. Both screens say paid with the same tip.
3. Stripe's test card 4000 0000 0000 0002 is declined; another card on the same page works.
4. Apple Pay on an iPhone in Safari, and Google Pay on an Android in Chrome: they show on Stripe's page.
5. Open Stripe's page, go back, change the tip, pay: the new total is charged once.
6. Open Stripe's page, then the detailer goes back and takes cash: Stripe's page says it has expired.
7. Send a receipt to the booking's email and to another one.
8. The review button opens Google. The same customer isn't asked on the next job.
9. Gift cards and the booking page: unchanged.
