# Session changes: customer sign-in (branch `elijah-customer-signin`, December 22, 2026)

Asked by Elijah. Built and **switched off**: `config/signin.json` `enabled: false`. How it works, the threats and the steps to turn it on: `docs/CUSTOMER-SIGNIN.md`.

## Changed

- **Your bookings** (`/my-bookings`): a customer types their email, gets a link that works once for 15 minutes, and sees their upcoming and past bookings, the past ones with "Book same detail" (below). No password. A link in the footer and the phone menu.
- **Remember my details on this device**: a tick box after booking, off by default. The form fills in next time and offers "Forget my details".
- **Privacy policy**: describes both, only while the switch is on.
- `_store.mjs` `asRequest` now passes `waitUntil` through, so work can finish after a reply. Nothing else uses it yet.

While off, the live pages differ only in their `?v=` stamps.

## Needs, before turning on

- `SIGNIN_SECRET` in Netlify (32 or more random characters).
- Click tracking off in Resend.
- The privacy policy date, then `npm run lock:legal`.

## Test on the private preview, with it on

1. Book with your own email. Open Your bookings from the footer and ask for a link.
2. Open the email on another device, press the button, and check the list against the calendar.
3. Open the same link again in a private window: it should say it was already used.
4. Press "Book same detail": the same picks, then your name, phone and address asked once, then the time. Tick "Remember my details" at the end, go back and press it again: straight to the time.
   Change the vehicle, package, extras and address in turn: each opens under its own line, and the total moves as you tap. Check the price note on the review.
5. Sign out, then go back: the list is gone.
6. After a booking, tick "Remember my details", reopen the form, then press "Forget my details".
7. Ask for a link with an email that never booked: the same message, and no email.

## Book same detail (December 22, later)

Elijah: keep the details filled in from last time, and add a button to book the same detail with a couple of changes. "No friction at all." It replaces "Book this again". Still **switched off**.

- **The button** is on every past booking, big and red on the latest. Upcoming bookings no longer have one.
- **Where it lands:** the time, with "Same as last time" above it and a Change beside each line. How it behaves, and what isn't carried over: `docs/CUSTOMER-SIGNIN.md`, "Book same detail".
- **The terms and the recording question are on the review** for these bookings, so there is one Continue less.
- **Unchanged:** the address stays hidden on a new device, and sign-in lasts 30 days (`sessionDays`, checked in the cookie and on the server by `signin.test.ts`).
- **Privacy policy:** one more sentence, shown only while the switch is on.

Bugs found on the way:

- **"Full Interior + Steam" came back as Full Interior.** Root cause: package names on the calendar are joined with " + ", and that package has one in its name. They are matched by the longest name now, and a test reads every package back.
- **The rebooking link held the customer's email** after the `#`. It now crosses in the tab's own storage and is deleted once read.
- **The review's table could show an older total than the bar.** Root cause: the drive is measured half a second after a time is picked, and nothing redrew the table. `repaintTravel()` does now, for every booking.

While off, the live pages differ in their `?v=` stamps, and in that last fix.

## Change in place (December 22, last)

Elijah: "Right when you click change, you should be able to click small or large", "so they don't have to dive back into the details".

- `elijah-time-picker` is merged in, in its own commit: the day and part of day picker, and picks remembered for the visit.
- Change unfolds the choices under its own line (`againRow`, `againSet` in `js/funnel.js`). No step is opened any more, for contact and address too. Details: `docs/CUSTOMER-SIGNIN.md`, "Book same detail".
- The one exception: when last time's package can't be booked now, the package step still opens first, because there is nothing to price yet.
- Still **switched off**.
