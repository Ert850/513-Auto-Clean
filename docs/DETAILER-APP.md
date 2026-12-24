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

One number: what the customer gave. Up to the job's total is the job, the rest is the tip. The tip buttons are No tip, 15%, 20%, 25% and Custom: a percent of the price before tax, to the nearest cent. None is picked until someone picks it: the customer can do that on their own phone. Price, sales tax, tip and total are listed under it (`docs/SALES-TAX.md`).

| Way | How it's confirmed |
|---|---|
| **Customer pays on their phone** (the main button) | They scan one code, pick a tip, and pay by card, Apple Pay, Google Pay, PayPal or Venmo. It turns green by itself. |
| **Cash** (beside it) | Marked by hand. |
| Gift card | The code is checked in Stripe and the amount comes off there. |
| Tap to pay | Taken in Stripe's own app, then marked here by hand. A website can't use a phone's card reader. |
| Venmo, Cash App, PayPal by username | A code that opens their app with the owner's name. Marked by hand. |
| Zelle, Apple Cash, check, other | Marked by hand. |

- **A card code closed too early still counts.** `_cards.mjs` asks Stripe whenever the job is read, and `crew-sync` every 10 minutes. Once the job is paid another way, a code still open is closed so nobody pays twice.
- **One change to a gift card at a time.** The app and the gift card page both go through `_giftlock.mjs`, which remembers each amount taken by its request, so a try sent again is never taken twice. While Stripe hasn't said whether a deduction went through, no card code is made and no second gift card is taken for that job (the app says to try again in a few seconds).
- **Tips** show under whoever worked the job, in the week the money came in.

Card refunds happen in Stripe, PayPal and Venmo refunds in PayPal. A payment marked by hand can be undone; one that Stripe or PayPal confirmed can't. The record of it stays either way.

Everything but the first two is under Other ways to pay.

### The customer's phone

1. After **Collect**, the detailer taps **Customer pays on their phone** and shows the code. They don't have to touch the tip. One already picked carries over and can be changed.
2. The customer scans it with their own camera. `/pay` opens: the services, the price, sales tax and total, then a tip, then how to pay. **Stripe is first.** PayPal and Venmo are under it. A way that isn't set up isn't shown, and without Stripe, PayPal is first.
3. The card button opens Stripe's own page, with Apple Pay and Google Pay on phones that have them. A declined card is tried again right there.
4. The detailer's screen says what's happening ("They're choosing a tip", "They're paying by card") and turns green with the job amount and the tip.
5. The customer sees "Paid. Thank you!", can ask for a receipt, and gets one plain question for a Google review.

- **The link holds a random token and nothing else.** The page shows the services and the amounts, never a name, an address or a full email. It works for 30 minutes.
- **One code, one payment.** Stripe takes the money by itself, so its page is written on the job before anyone is sent there, and only one is open at a time. A PayPal approval closes Stripe's page first; if the card went through after all, PayPal is never charged. A new tip closes both and starts over with the new total.
- **The page after Stripe proves nothing.** The server asks Stripe. So does `crew-sync`, every 10 minutes, for someone who paid and closed everything. No webhook is needed.
- **A payment that lands late** (after cash, or after the code was closed) is always recorded, and goes on the owner's "Needs you" list.
- **The tip** is worked out on the server from the price before tax, and is never taxed. The most it can be is the price of the job, or $100 if that's more.
- **Receipts** (`_payafter.mjs`) go by email, only when asked for. The typed address is used for that one email and never saved. The booking's own address shows as `j***@gmail.com`. At most three for one payment.
- **The review question** is the same for everyone, whatever they paid or tipped, and can be skipped. A customer (by phone number) is asked at most once in six months, and never again after opening the review page. Google doesn't say who left one, so that's the closest we can tell. The detailer's own review code counts as asking, and the row in Finish up says when they were already asked.

### PayPal and Venmo

- **The server sets the amount** from the saved job, starts the payment and takes it. It counts only when PayPal says COMPLETED, in dollars, for that exact amount and that code.
- **Approving moves no money.** The server takes it afterwards, and only if the code is still on. Going back, closing the sheet, a new tip, cash or another code turns the old one off, so a late approval is never charged. The whole rule is at the top of `_crewpay.mjs`.
- **A closed page or lost signal** is finished the next time either screen looks, or by `crew-sync` within 10 minutes.
- **Declined:** they can try again or pick another way. **Pending** (rare: the PayPal button asks for instant payment only) shows as pending, not paid, and turns to paid by itself. One that never clears goes on the owner's "Needs you" list.
- **Cash marked in the same moment PayPal takes the money** can't be prevented. Both are kept, and the owner is told to refund one.
- **Venmo isn't guaranteed to show.** PayPal decides. It needs a US customer with the Venmo app, in Safari on an iPhone or Chrome on Android ([PayPal's page](https://developer.paypal.com/docs/checkout/pay-with-venmo/)). When it's missing, the page says why and PayPal still works.
- **No card fields, ever.** Cards are typed on Stripe's page.

**Turning PayPal on (owner):**

1. Have a PayPal **Business** account.
2. Go to developer.paypal.com and log in with it. Open **Apps & Credentials**, switch to **Live**, and tap **Create App**. If the app's page has a Venmo switch, turn it on.
3. In Netlify, add three settings yourself: `PAYPAL_CLIENT_ID` (the app's Client ID), `PAYPAL_CLIENT_SECRET` (its Secret, marked secret) and `PAYPAL_ENV` (the word `live`). Never send the secret to anyone or paste it in a chat.
4. Deploy again. In the app, Settings > Connections shows PayPal and Venmo as Connected.
5. Try one small real payment on a job of your own, then refund it in PayPal.

**Connecting PayPal inside GoHighLevel is separate.** That is for GoHighLevel's own invoices and pages. It doesn't connect this app.

The live site takes live keys only, so pretend money can't mark a real job paid. Test sites take Stripe test keys and PayPal `sandbox` only, so they never take real money. Settings > Connections says which is on. These settings don't turn PayPal on for the booking page; that has its own switches.

## No signal

Every tap shows at once and is kept on the phone (IndexedDB) until the server has it. Taps go in order, with the time they were made, and each has an id so sending twice records once. The server accepts a tap up to 7 days late, marks it late on the shift, and never lets it go before the tap it follows. A clock in or out that arrives more than 15 minutes late also goes on the owner's "Needs you" list with both times. A tap the server refuses is never thrown away: it stays under "didn't go through" with the reason, until the person tries it again or removes it. `admin-sw.js` lets the app open with no signal; it only covers `/admin` and never saves an API answer.

Card codes, gift cards and photos already on the server need a connection.

## GoHighLevel

`_sync.mjs` moves the booking's card in the **Website bookings** pipeline (`docs/GHL-SETUP.md`): job started > In Progress, completed > Completed, completed and paid > Paid. GoHighLevel's own automations do the rest; this app never texts a customer.

- It finds the contact by phone, then the card. It never moves a card back, and when two cards could match it leaves both alone.
- It runs after the tap is answered. If GoHighLevel is down, `crew-sync` (every 10 minutes) tries again for 3 days.
- **The cards make themselves:** the website adds one for each booking (`_ghl.mjs`). A tap that gets there before its card waits for it.
- **Nobody sees a tag.** "On the way" adds one. **Can't finish** and the owner's **Close without finishing** ask why, and say on screen what the customer will hear: **Nobody home** sends a message, **We didn't make it** sends nothing until the owner has read the apology (it offers money off) and tapped Send, **Customer cancelled** moves the card to Cancelled and sends nothing, anything else is a task for the owner. A tap that arrives 12 hours late never texts.
- **Only the owner** sees these, and each shows its words before it goes (`_ownertexts.mjs`): Confirm a booking, I sent the quote, Offer a second vehicle, Offer the open slot, Text a past customer, and the apology for a job we didn't make (under Customers waiting, with **Don't send it**). They are tried once and never kept for later.

## Photos

Kept in Netlify Blobs, shown only to someone who can see the job. With Google Drive on, before and after photos are also copied to "513 job photos", one folder per job named by date and vehicle, never the customer. Damage photos stay in the app. The folder can be moved anywhere in Drive.

## Settings (Netlify, Functions scope; never in the repo)

| Setting | For |
|---|---|
| `GOOGLE_CLIENT_ID`, `ADMIN_SESSION_SECRET`, `ADMIN_OWNER_EMAIL` | Sign-in. Without them the app is off. |
| `DETAILERS` and the Google Calendar settings | Whose jobs are whose (`docs/ADD-A-DETAILER.md`). |
| `STRIPE_SECRET_KEY` | Paying on the customer's phone, and gift cards. The same key. |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV` | PayPal and Venmo on the same page. All three, or it's off. |
| `GIFT_CODE_SECRET` | Gift cards. |
| `RESEND_API_KEY`, `RESEND_FROM` | Emails to the owner about damage, injuries and unpaid jobs, and customers' receipts. |
| `GHL_FEED` (`on` or `test`), `GHL_TEST_ALLOW`, `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | GoHighLevel (`docs/GHL-SETUP.md`). Until December 24 the app needed only the last two. |
| `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` | Photo copies (`drive.file`: it can only see files it made). Run `npm run drive:token` once; the Google app made for the calendar works. |

Payment names (Venmo and so on) and the review link are typed in the app: Settings > Getting paid.

## Trying it on a computer

`node tools/crew-demo/server.mjs`, then http://localhost:4513. Made-up people and jobs, stand-ins for every service, nothing leaves the computer. `DEMO_ROOT=dist` tries the built site. Start a job as Alex, tap Finish up, Collect, Customer pays on their phone, then open http://localhost:4513/customer in another tab: that's the customer's phone, with a pretend Stripe and PayPal that can pay or decline. `/demo?nostripe=1` or `/demo?nopaypal=1` shows it without one of them.

## Files

- `admin.html`, `team.css`, `js/admin.js` (sign-in), `js/crew.js` (the app), `admin-sw.js`, `team.webmanifest`
- `netlify/functions/crew.mjs` (one endpoint, an `action` per request), `_crew.mjs` (jobs, money and time, no network), `_store.mjs` (storage with compare-and-set), `_cards.mjs` and `_giftlock.mjs` (Stripe), `_crewpay.mjs` and `_paypal.mjs` (PayPal), `crew-pay.mjs` with `pay.html` and `js/pay.js` (the customer's page), `_payafter.mjs` (receipt and review), `_sync.mjs`, `_photostore.mjs`, `crew-sync.mjs`
- `_tax.mjs` (sales tax, no network), `config/sales-tax.json` (rates and sources)
- Tests: `web/lib/crew.test.ts`, `web/lib/crew-paypal.test.ts`, `web/lib/crew-tax.test.ts`

## Not tested yet

Real Google sign-in, Calendar, Stripe, GoHighLevel and Drive; Safari on a real iPhone; Google's sign-in window inside an app saved to an iPhone's home screen; Venmo's link on a real phone; any real Stripe, PayPal or Venmo payment, Apple Pay and Google Pay on real phones, and coming back from the Venmo app to `/pay`.
