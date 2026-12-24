# Handover to Emmett (December 23, 2026)

One pull request, one test site. Nothing is live. Questions: comment on the PR starting with **For Elijah:** (this repo is public, so no customer names).

Test site: the Netlify comment on the PR has the link (`deploy-preview-<number>--513-auto-clean.netlify.app`). Same password as before.

The new PR holds everything in PRs 18, 20, 21, 22 and 23, and `main` has nothing it lacks.

## 1. What changed

**Look and pages**
- One design on every page, a short menu (Services, Areas, Reviews, Gift Cards), "Get a quote" next to Book Now.
- 38 before and afters and a package comparison.
- Draft pages (test site only): interior, stains, glass water spots, headlights, company vehicles, West Price Hill, Indian Hill and Madeira.
- Ad offer pages (test site only). Two-page care guide.

**Booking and prices**
- $100 minimum visit. Stain visit on its own. Glass water spots. Two vehicles, on one day or two.
- Two times first on each day. "How did you hear about us?" is required.
- No fee to cancel or move. A customer can ask for another time from the last screen.
- Sales tax by county, from Ohio's October 2026 rates.
- Exterior, paint correction and coatings are hidden.

**Behind the site**
- Team app at `/admin`, customer sign-in, follow-up and after-job emails, GoHighLevel feed, one "all jobs" calendar, website tests that run themselves. Most are off (section 6).

## 2. What you decide

1. **Text message wording.** It needs your OK. Elijah approved it December 22.
   - Box 1 (quote form and `/book`, optional): "513 Auto Clean may text me the necessary alerts about my quote and appointment: confirmation, reminders, on-the-way alerts and one review request. Some texts are automated. Message frequency varies. Message & data rates may apply. Reply STOP to opt out, HELP for help. Not a condition of purchase."
   - Box 2 (optional): "Also text or email me 513 Auto Clean offers and rebooking reminders (some automated). Frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Not a condition of purchase."
   - Booking checkout, required choice: "How should we reach you about your appointment?" Either "Text me (fastest)." with box 1's words (without the last sentence), or "Call or email me instead." Then "You can book either way."
   - Ad pages have their own optional boxes under "See more details": "Texts about this booking", "Marketing texts and offers".
2. **Terms and privacy.** No fee to cancel or move; we may choose not to serve someone again; anonymous test counts; an unfinished booking may get a follow-up.
3. **Which draft pages go live.** Each is `"status": "draft"` in `config/services/` or `config/locations/`. On the live site today's branch leaves them out.
4. **Website tests.** `auto.enabled` is `true` in `config/experiments.json`. Suggested: set it to `false` for the first week, so a drop in bookings has one cause.
5. **Home headline: done.** Elijah ended the test on December 23. There was no winner: two online bookings in four weeks, one saw "Greater Cincinnati" and the other was in no test. "Greater Cincinnati" stays, and `hero-headline` is set to `ended`. The live site keeps testing until this is merged. No need to wait for December 24.
6. **Page titles, search data and redirects** for the new pages (`docs/SEO-COMPLIANCE.md`).

## 3. What to test

Before any test booking: check the Deploy Previews values point at the TEST calendars (`docs/TEST-SITE-SETUP.md`), tell Elijah, and delete the events after. Use your own name, phone and email.

On the test site the quote form and question form **can't send** (Web3Forms only takes the live domain). "Something went wrong" is expected there. Bookings go through the site's own function and do work.

### Booking (phone, then computer)

- [ ] **One car.** Home, **Book Now**, pick a size, **Interior**, **Basic Interior**, address, a day and time, your details, **Confirm booking**. Expect "You're fully confirmed" and the same total as the review step.
  - [ ] Same on a computer.
- [ ] **Two cars.** Add a second vehicle. Expect 20% off the second on one visit, 10% if it needs its own day, and a popup if both don't fit one day.
  - [ ] Same on a computer.
- [ ] **Stain visit.** At the service step tap **Just a stain**, choose "What does it look like?", how many spots, and mold or severe. Expect a price range (never one total; "Head rest" is $100 flat) and a request to text or email a photo.
  - [ ] Same on a computer.
- [ ] **Glass.** One door window is $100, two are $150, and each one after adds $50. The back glass counts as a window. The windshield is from $195.
- [ ] **Today.** Pick a time within 24 hours. Expect "Request sent", not a confirmation.
- [ ] **Help me decide.** Tap **Not sure? Help me decide**. Expect no package price, and a time or preferred days.
- [ ] **Back button and lost signal** halfway through. Expect your picks to still be there.

### Price math

- [ ] Package prices on `/services` start at $145, $235 and $315, and match the booking form.
- [ ] ZIP 45040 shows 7.25% tax, 45150 shows 6.75%, 45002 shows 7.80%.
- [ ] A Friday, Saturday or Sunday adds $20. Before 10 AM, or 6 PM and later, adds 20%. On a weekend early or late start you pay the larger of the two, never both.
- [ ] Today or tomorrow adds 20%. Today or tomorrow plus early or late adds 30%.
- [ ] The lines in the price breakdown add up to the total.

### Change or cancel

- [ ] After a confirmed one-time booking, tap **Something needs changing** on the last screen, pick another time and send. Expect nothing to move on the calendar and an owner email.
- [ ] Tap **Copy my booking link**. Expect "Copied", then the same words again, and the link reopens your picks.
- [ ] There is no cancel button and no change link in the emails. They say to text or call. Check you're happy with that.

### Emails and calendar

- [ ] Customer email arrives, with the right day, arrival window, address and total.
- [ ] Owner email arrives (on the test site it goes to the preview's `OWNER_EMAIL`).
- [ ] The TEST calendar has one event, titled with the package and name (a detailer's name first if one was given; "SHORT NOTICE, accept or decline:" first within 24 hours).

### Other pages (phone and computer)

- [ ] **Desktop call button.** On a computer, **Call** beside **Book Now** at the top offers (513) 279-2915.
- [ ] **Quote.** **Get a quote** on home, a service page and an area page opens the short form. It can only be sent on the live site.
- [ ] **Fleet.** `/fleet-car-detailing-cincinnati`: $60 per hour, 10% off for more than one vehicle, **Get a quote** and no online booking.
- [ ] **Gift card.** `/gift-cards`, **Buy for $50 $40** (sale ends December 25, then full price). Stripe's page should say **TEST MODE**; if it doesn't, stop. Pay with 4242 4242 4242 4242 and expect a code. Steps: `docs/GIFT-CARDS-SETUP.md`, section 3.
- [ ] **Gift admin.** `/gift-admin`, look up that code with `GIFT_ADMIN_KEY`, then refund it in Stripe.
- [ ] **Team app.** `/admin`. It needs the sign-in settings and the test site's address allowed in Google (`docs/ADMIN-PORTAL.md`). Without them it says it isn't switched on. With them: your TEST job shows, and a change request is under **Needs you**. To try it with made-up data instead: `node tools/crew-demo/server.mjs`, then http://localhost:4513.
- [ ] **Redirects.** `/golf`, `/prestige`, `/ig`, `/book`, `/book.html` and `/about.html` each land on a working page.
- [ ] **Website tests quiet.** Home shows "Get a quote", three reviews and "Book Now". The headline is the same on every visit.
- [ ] **Tracking.** Footer, **Analytics choices**. Decline: no requests to googletagmanager.com or clarity.ms. Accept: they appear, if `GA4_MEASUREMENT_ID` and `CLARITY_PROJECT_ID` are set for previews.

## 4. Tested and not tested

**Tested** (December 23, on Windows, against stand-ins): 1,382 automated tests, 1,381 pass. The one failure is a Windows file path check in `seo-audit.test.ts`. The site builds, live and preview, with its own build checks. A scan of the changes found no keys, customer details or photo location data.

`npm run typecheck` reports type errors, mostly in test files (two in `web/lib/availability/dayTimes.ts`). The build doesn't run it.

**Not tested:** the real Google Calendar, real emails (Resend), GoHighLevel, the Netlify functions and scheduled jobs on Netlify, real Google sign-in, Stripe from the team app, Google Drive photo copies, and an iPhone's Safari for the team app. Netlify's settings were not opened, so nothing below is confirmed set. Scheduled jobs only run on the live site.

## 5. Netlify settings, by name

**Booking, email, maps, gift cards, analytics (please confirm they're there):** `GOOGLE_CALENDAR_ID`, `GOOGLE_CALENDAR_API_KEY`, `GOOGLE_BOOKED_CALENDAR_ID`, `GOOGLE_BUSY_ONLY_CALENDAR_IDS`, `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_OAUTH_CLIENT_ID` + `GOOGLE_OAUTH_CLIENT_SECRET` + `GOOGLE_OAUTH_REFRESH_TOKEN`, `DETAILERS`, `GOOGLE_MAPS_SERVER_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `OWNER_EMAIL`, `STRIPE_SECRET_KEY` (test key for previews), `STRIPE_WEBHOOK_SECRET`, `GIFT_CODE_SECRET` (never change it), `GIFT_ADMIN_KEY`, `GA4_MEASUREMENT_ID`, `CLARITY_PROJECT_ID`.

**Deploy Previews only:** `TEST_SITE_PASSWORD`. Any Production value locks the live site.

**Only when a feature is turned on:** see section 6.

## 6. Switches

| Feature | Switch | State in this branch |
|---|---|---|
| Exterior | `showExterior` in `config/season.json` | off |
| Ad offers | `active` per offer in `config/ad-offers.json` | all off |
| Draft pages | `status` per page | draft |
| Customer sign-in | `enabled` in `config/signin.json`, plus `SIGNIN_SECRET` and a new privacy date | off |
| Team app | `GOOGLE_CLIENT_ID`, `ADMIN_SESSION_SECRET`, `ADMIN_OWNER_EMAIL` | off until set |
| Unfinished-booking email | `FOLLOWUP_SECRET`, `MAIL_POSTAL_ADDRESS` | off until both set |
| After-job email | `AFTERCARE` = `on`, `AFTERCARE_SECRET` | off until set |
| GoHighLevel feed | `GHL_FEED` = `on`, `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID` | off until set |
| All-jobs calendar | `ALL_JOBS_CALENDAR_ID` | off until set |
| Photo copies to Drive | `DRIVE_CLIENT_ID`, `DRIVE_CLIENT_SECRET`, `DRIVE_REFRESH_TOKEN` | off until set |
| Website tests queue | `auto.enabled` in `config/experiments.json`, needs `GIFT_REBUILD_HOOK` | on in the file, nothing starts without the hook |
| Home headline test | `hero-headline` status | ended, "Greater Cincinnati" |
| Card at booking, paying online, automatic texts | `web/lib/site/capabilities.ts` | off |
| Gift cards | `mode` in `config/gift-cards.json` | sale until December 25 |

A change in a file needs a merge and deploy. A change in Netlify needs a redeploy.

## 7. Go live, in order

1. Test (section 3) and tell Elijah what you want changed.
2. The headline test is already ended (section 2, item 5).
3. Check the Netlify settings. `TEST_SITE_PASSWORD` has no Production value.
4. Merge on a quiet morning, not a Friday.
5. On the live site: home, `/services`, `/book`, send one quote, and make one booking on a phone and one on a computer. Check the calendar and emails, then delete those events.
6. Turn on one thing at a time from section 6, a day or more apart.
7. After December 25 the sale ends. Without `GIFT_REBUILD_HOOK`, redeploy on December 26 so the page shows full prices.
8. Close PRs 18, 20, 21, 22 and 23 without merging.
9. At launch, let Google index all six service pages, and a town page only when it has a real local job.

One test (`taxYear`) starts failing on January 1 on purpose, until the 2027 tax rates are checked.

## 8. Roll back

1. In Netlify, **Deploys**, open the last good production deploy, **Publish deploy**. Then stop auto publishing so a later push doesn't undo it.
2. Revert the merge on a branch (`git revert -m 1 <merge commit>`), open a PR, merge it, and turn auto publishing back on.
3. A single feature: turn its switch off (section 6) and redeploy.

Rolling back doesn't remove bookings, calendar events or gift cards already made.
