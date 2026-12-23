# The team app (`/admin`)

The phone app detailers and owners use to run the day: jobs, clock, photos, getting paid, reviews, hours. Branch `elijah-detailer-app`, December 22. It sits behind the sign-in in `docs/ADMIN-PORTAL.md`. It works on any phone; nothing in it is written for one person.

## What a detailer sees

- **Today.** The next job (arrive time, name, address, vehicle, the work, arrival details), one big button for the next step, and Directions, Call and Text.
- The day goes in one order, and the server holds it, not just the screen:
  1. **Clock in** on arrival at the first job.
  2. **Start** a job. Only one can be open.
  3. **Finish up**: after photos, payment, review code, then **Complete**. A job can be completed unpaid with a reason, and the owner is told.
  4. **Clock out** only when every job of the day is complete. "Can't finish this job" closes one that couldn't be done, with a reason.
  5. Breaks any time in between.
- **Coming up** (7 days), **My week** (hours, tips, drives) and **Help** (report damage or an injury, fix a time, short how-tos).
- They see their own jobs, and earlier visits by the same customer. Nobody else's.

**A booking over days in a row** is one calendar event a day and one bill. Each day is started and finished on its own; the customer, price, photos and payments are shared, the money is due on the last day, and GoHighLevel hears "Completed" then.

## What an owner sees

**Business** (needs you, money today, who's working where, every job), **My day** (their own jobs, the same screens as a detailer), **Week** (hours, payments, corrections with the old times kept, spreadsheets) and **Settings** (team, payment names, review link, gift cards, what's connected).

## Guides

How to do each package, each extra and everything around the job, from `config/detailer-guides.json` (see [DETAILER-GUIDES.md](DETAILER-GUIDES.md)). A tab on phones, a side bar on tablets and computers. An open job shows the guides for its own package and extras, and remembers which steps are ticked on that phone.

## Getting paid

One number: what the customer gave. Up to the job's price is the job, the rest is the tip.

| Way | How it's confirmed |
|---|---|
| Card on their phone | They scan a Stripe Checkout code. The app checks with Stripe and turns green by itself. |
| Gift card | The code is checked in Stripe and the amount comes off there. |
| Tap to pay | Taken in Stripe's own app, then marked here by hand. A website can't use a phone's card reader. |
| Venmo, Cash App, PayPal | A code that opens their app with the owner's name. Marked by hand. |
| Cash, Zelle, Apple Cash, check, other | Marked by hand. |

- **A card code closed too early still counts.** `_cards.mjs` asks Stripe whenever the job is read, and `crew-sync` every 10 minutes. Once the job is paid another way, a code still open is closed so nobody pays twice.
- **One change to a gift card at a time.** The app and the gift card page both go through `_giftlock.mjs`, which remembers each amount taken by its request, so a try sent again is never taken twice. While Stripe hasn't said whether a deduction went through, no card code is made and no second gift card is taken for that job (the app says to try again in a few seconds).
- **Tips** show under whoever worked the job, in the week the money came in.

Refunds happen in Stripe. A payment marked by hand can be undone; the record of it stays.

## No signal

Every tap shows at once and is kept on the phone (IndexedDB) until the server has it. Taps go in order, with the time they were made, and each has an id so sending twice records once. The server accepts a tap up to 7 days late, marks it late on the shift, and never lets it go before the tap it follows. A clock in or out that arrives more than 15 minutes late also goes on the owner's "Needs you" list with both times. A tap the server refuses is never thrown away: it stays under "didn't go through" with the reason, until the person tries it again or removes it. `admin-sw.js` lets the app open with no signal; it only covers `/admin` and never saves an API answer.

Card codes, gift cards and photos already on the server need a connection.

## GoHighLevel

`_sync.mjs` moves the booking's card in the **Website bookings** pipeline (`docs/GHL-SETUP.md`): job started > In Progress, completed > Completed, completed and paid > Paid. GoHighLevel's own automations do the rest; this app never texts a customer.

- It finds the contact by phone, then the card. It never moves a card back, and when two cards could match it leaves both alone.
- It runs after the tap is answered. If GoHighLevel is down, `crew-sync` (every 10 minutes) tries again for 3 days.
- **The cards have to exist.** The feed that creates one for each booking is separate work.

## Photos

Kept in Netlify Blobs, shown only to someone who can see the job. With Google Drive on, before and after photos are also copied to "513 job photos", one folder per job named by date and vehicle, never the customer. Damage photos stay in the app. The folder can be moved anywhere in Drive.

## Settings (Netlify, Functions scope; never in the repo)

| Setting | For |
|---|---|
| `GOOGLE_CLIENT_ID`, `ADMIN_SESSION_SECRET`, `ADMIN_OWNER_EMAIL` | Sign-in. Without them the app is off. |
| `DETAILERS` and the Google Calendar settings | Whose jobs are whose (`docs/ADD-A-DETAILER.md`). |
| `STRIPE_SECRET_KEY` | Card codes and gift cards. |
| `GIFT_CODE_SECRET` | Gift cards. |
| `RESEND_API_KEY`, `RESEND_FROM` | Emails to the owner about damage, injuries and unpaid jobs. |
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | Moving pipeline cards. |
| `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` | Photo copies (`drive.file`: it can only see files it made). Run `npm run drive:token` once; the Google app made for the calendar works. |

Payment names (Venmo and so on) and the review link are typed in the app: Settings > Getting paid.

## Trying it on a computer

`node tools/crew-demo/server.mjs`, then http://localhost:4513. Made-up people and jobs, stand-ins for every service, nothing leaves the computer. `DEMO_ROOT=dist` tries the built site.

## Files

- `admin.html`, `team.css`, `js/admin.js` (sign-in), `js/crew.js` (the app), `admin-sw.js`, `team.webmanifest`
- `netlify/functions/crew.mjs` (one endpoint, an `action` per request), `_crew.mjs` (jobs, money and time, no network), `_store.mjs` (storage with compare-and-set), `_cards.mjs` and `_giftlock.mjs` (Stripe), `_sync.mjs`, `_photostore.mjs`, `crew-sync.mjs`
- Tests: `web/lib/crew.test.ts`

## Not tested yet

Real Google sign-in, Calendar, Stripe, GoHighLevel and Drive; Safari on a real iPhone; Google's sign-in window inside an app saved to an iPhone's home screen; Venmo's link on a real phone.
