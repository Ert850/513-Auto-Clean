# Session changes: PayPal and Venmo in the team app (branch `elijah-crew-paypal`, December 24)

How it works and the owner's steps: `docs/DETAILER-APP.md`, "PayPal and Venmo".

## Added
- "PayPal or Venmo" among the main ways to pay, once the three PayPal settings are in Netlify. Off until then, and the app looks as it did.
- `/pay`, the customer's page, and `/api/pay` behind it. Noindex, no analytics, its own enforced security policy.
- `onsitePaypal` in `capabilities.ts`: the switch that turns it off whatever keys are set.
- A pretend PayPal in `tools/crew-demo`.

## Changed
- `paypal-order.mjs` gets its address and token from `_paypal.mjs`. The booking page does the same as before.
- `crew-sync` also finishes PayPal payments nobody watched.
- A gift card or card code is refused while a PayPal payment is going through, and making a card code turns a PayPal code off.
- With PayPal connected, the Venmo and PayPal usernames move to Other ways to pay.

## Fixed in review (December 24)
- A capture that never reached PayPal was sent again after cash, a cash tip or "can't finish" was marked. Cause: only "still owed" was checked, and only after a minute.
- PayPal's "previous request in progress" could be read as a decline, and the money then never recorded. The order is now read before a no counts, and money PayPal shows on it is always recorded.
- A declined order PayPal still calls approved was tried again on every look. Now only after the customer says yes again.
- Cash marked with no signal, arriving after PayPal's payment, didn't tell the owner about paying twice.
- The detailer's screen said "Nothing was charged" about a payment that needs the owner to look.

## For the owner to decide
- The privacy policy doesn't name PayPal yet: its line follows the booking page's switch. Worth adding before this goes live. Legal pages weren't touched.

## What to test (Deploy Preview with sandbox keys, then one small real payment)
1. Settings > Connections: PayPal and Venmo, Connected.
2. A test job: tip, PayPal or Venmo, scan with a second phone, pay. Both screens say paid. Week shows the job and the tip.
3. Venmo on an iPhone in Safari and an Android in Chrome, with the app installed. Venmo opens, comes back, and the page says paid. The sandbox may not do this; use the small real payment.
4. Make a code, go back, then try to pay with it: turned off, not charged.
5. Approve, then close the page at once: the detailer's screen still turns green.
6. Refund it in PayPal.
7. The booking page and gift cards: unchanged.
