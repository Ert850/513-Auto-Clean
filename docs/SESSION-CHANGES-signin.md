# Session changes: customer sign-in (branch `elijah-customer-signin`, December 22, 2026)

Asked by Elijah. Built and **switched off**: `config/signin.json` `enabled: false`. How it works, the threats and the steps to turn it on: `docs/CUSTOMER-SIGNIN.md`.

## Changed

- **Your bookings** (`/my-bookings`): a customer types their email, gets a link that works once for 15 minutes, and sees their upcoming and past bookings, each with "Book this again". No password. A link in the footer and the phone menu.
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
4. Press "Book this again": same picks, a new time, the address asked again.
5. Sign out, then go back: the list is gone.
6. After a booking, tick "Remember my details", reopen the form, then press "Forget my details".
7. Ask for a link with an email that never booked: the same message, and no email.
