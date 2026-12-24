# Session changes: one site (branch `elijah-one-site`, December 22)

Everything unmerged, joined: booking (#20), team app (#21, with #18), service pages (#22), ad offers, customer sign-in. On top of that, one look and tests that run themselves.

## Changed
- **Look:** white pages, each with a dark photo top like the home page. Same buttons, cards and spacing on gift cards, ad pages, terms, "not found" and sign-in.
- **Menu:** Services, Areas, Reviews, Gift Cards, Call, Book Now. Everything else moved to the bottom of the page.
- **Get a quote** beside Book Now on home, service and area pages: name, phone or email, what the car needs. The message says which page it came from. Words in `config/contact-form.json`.
- **Home page:** three full reviews instead of the moving strip; "See prices" goes to the prices on Services.

## Added
- **Website tests that run themselves:** `docs/AB-TESTING.md`. Five are queued: "Get a quote" or "Ask for a price", three reviews or one, "Book Now" or "See times & prices", three top buttons or two, two top lines or one. They wait until `hero-headline` ends and `GIFT_REBUILD_HOOK` is set.
- One sentence in the privacy policy about the anonymous counts.

## Still off, waiting for a separate yes
- Ad offers (`active: false`), customer sign-in (`enabled: false`), service and area pages (drafts).

## What to test (Deploy Preview)
1. Home on a phone: Book Now, Get a quote, See prices, the menu, the footer.
2. A service page: Book starts with that job; the quote form names the page.
3. Gift cards, a gift card page, an ad page: same look, checkout unchanged.
4. `/admin`, Settings, Website tests.

## Fixes after an independent review (December 22, 2026)

- The nightly check read `js/config.js` with spaces the minifier removes, so the live site would have rebuilt every night. It reads both now.
- The first version of a test shows without scripts and before the first paint (`class="exp-on"`, checked by the build).
- Time paused, or behind a test started by hand, no longer counts toward a test's weeks. `auto.enabled: false` really stops the queue.
- The last week needs at least half the usual visitors, or the first version stays.
- `/api/ab` counts each thing once a request, slows an address down sooner, and stops at 300 of a thing a day.
- If the live site can't say which tests are done, the build reads it from the live `js/config.js`, so past winners stay.
- "Pause all tests" is now "Pause the queue": a test started by hand keeps running.

## The PR 20 review fixes, and the reload loop (December 22, 2026)

- **PR 20's five review fixes** (`docs/SESSION-CHANGES-dec21-booking.md`, "Fixes from the review of PR 20") are merged in. In the privacy policy, this branch's sentence about the anonymous counts stays and PR 20's paragraph about an unfinished booking is added; the lock is redone.
- **`/admin` could reload forever** when a different person signed in on the same phone and the sign-in check answered slower than the job list. Cause: the "someone else signed in" answer reloaded the page but left the first person's saved day (`513-team-day`), so each reload opened as the first person again. `js/crew.js` now drops the saved day before reloading.
- **To test:** sign in to `/admin` as one person, then as another on the same phone without signing out, on a slow connection. It should settle on the second person.

## Elijah's changes (December 22, 2026, evening)

**What customers can see**
- **Exterior is off everywhere until spring**, not only on the home page. One switch: `config/season.json` `showExterior`. It covers the home page, Services, FAQ, ad pages, gift cards, the service pages, search data and the booking form. It replaces `showExterior` in `config/home-services.json`.
- **Anything we can't do yet is hidden**, not shown as "Not available" (`web/lib/catalog/offered.ts`). Paint correction, coatings and scratch work stay hidden even when exterior comes back. The catalog keeps them, so old bookings still read right.
- **Glass water spots** are bookable, alone or with a detail: one to four door windows, four plus the back glass, or the windshield. Prices are in `web/lib/catalog/addons.ts` (`glass-*`). Same price on any size. Owner only for now. Page: `glass-water-spots-cincinnati` (draft).
- **Headlight page** is written and hidden with the season switch.
- **Add-on cards** show the name, one line and the price. The rest is under "How it works".

**Booking**
- **No cancellation fee, and no fee to move a booking.** Terms say we may choose not to serve someone again after they cancel. The line is gone from the checkbox. The rush fee for a change made at the last minute is unchanged.
- **"How did you hear about us?" is required** on the main form. Ad pages don't ask, since the ad is the answer.
- **Time step:** a few days, then two times on that day. "More times this day" and "See the full calendar" open the rest (`web/lib/availability/dayTimes.ts`).
- **Review step** is a short summary: vehicle, date, address, price. Tap a line for the detail.
- **Closing the form** first offers a call or text to the owner, even with nothing filled in yet (once a visit when empty).

**Photos**
- Home cards are 16:9 on a computer (they were a thin strip).
- Interior and stains pages can show "What does yours look like?" (tap the mess, see one like it before and after) and a wall of before and afters: `web/scripts/work-wall.mjs`, `js/work.js`, `data/work.json`. The stains page picker shows five pairs Elijah approved on December 22. The interior picker and the wall stay hidden until their photos are approved: the repo is public, so each photo gets a yes first.

**To test:** book glass alone; book an interior with glass; two vehicles; close the form early; Services and FAQ show no exterior work.

## Elijah's answers (December 22, 2026, night)

- **$100 minimum on any booking.** The work on every vehicle at list price, before travel, tax, fees and discounts (`web/lib/pricing/minimum.ts`, amount in `rules.ts`). The form says so on the extras step and the server refuses it too (`below_minimum`). Gift offers and Help me decide are not affected. A $75 Express Exterior alone will be too small when exterior comes back.
- **What's in each package:** packages across, the work down, a check or an X (`web/scripts/compare.mjs`), on Services and the interior page. Only sides being offered show.
- **38 approved before and afters** on the interior page, strongest first, and the interior picker is on. The home interior card has its new photo.
- **Glass water spots** now describe what we do: machine polishing, not an acid.
- **Steam** no longer mentions vents. We never steam them.
- **New draft page:** `fleet-car-detailing-cincinnati`, for company cars, vans and dealers. The main button asks for a quote (`quoteFirst`). No hourly rate or discount is named until Elijah sets one.
- **Crew guides:** most of the "not written down yet" lines are filled in from Elijah's answers. What's left is marked in the guide.

**To test:** one door window alone is stopped with the $100 message, two go through; the comparison on a phone; the fleet page's quote button.

## Handover check (December 23, 2026)

- "Copy my booking link" on the last booking screen turned into "Copy quote link" after copying. It keeps its own words now (`js/funnel.js`).
- The home headline test is ended (Elijah). No winner, so "Greater Cincinnati" stays. The result is in the test's `note`.
- The GoHighLevel feed fills in `job_start_time` (was `job_start`), the key of the field that now exists there. The feed is still off.

## Maintenance Interior price (December 23, 2026, Elijah)

- Maintenance is $145, the same as Basic Interior (was $115; `web/lib/catalog/seed.ts`). The $115 steam extra is unchanged.
- Took out "at a lower price" (tagline) and "priced lower" (note): both were false at the same price.
- `docs/PRICE-LIST.md` regenerated. It also picked up the glass water spots rows that were missing from it.
- Later the same day (Elijah): Maintenance stays, $15 under Basic, so it is $130. Basic stays $145, steam stays $115. The note says regulars save $15 compared with a Basic Interior, worked out from the two prices.

## December 23 (late): cookie box, gallery step, one photo, daily reviews

- **Cookie box covered Book Now on phones** (Elijah's website audit; checked at 390 x 844). Root cause: a tall box pinned 76 px from the bottom, where the hero's button is on most phones. Now a short strip under the header below 720 px, with shorter words. Wider screens keep their place. Checked at 390 x 844, 375 x 667, 360 x 640 and 320 x 700: it never touches Book Now, and the menu opens over it.
- **"Real cars. Real results."** moves three at a time when three are in view (Elijah; it was two). One or two in view still move one. The arrows still move one.
- **"Wrappers and crumbs"** (work pair 113): the before photo is the original again, with no blurred boxes (Elijah, December 23: the brands may show).
- **Reviews are asked for about once a day** (Elijah). `max-age` alone was kept by each browser, so every new visitor was a paid Places call. `Netlify-CDN-Cache-Control` with `durable` keeps one answer for everybody for 24 hours; `Netlify-Vary` stops made-up query strings from forcing new calls. A deploy starts fresh, and an error is never kept.
- **To test:** open the preview on a phone in a private window; let the home gallery run on a computer; open the interior page and tap "Wrappers and crumbs". After the launch, `/api/reviews` should answer from Netlify's cache (`Cache-Status`) on the second load.

## December 23: Indian Hill & Madeira story

- Added a short true story of a May job (white Audi e-tron, two long-haired dogs) to the page's Common questions, from Elijah's own words (the local paragraph has a 180-word limit and stays as approved) (`config/locations/mobile-detailing-indian-hill-madeira-oh.json`). No photo; the page stays a draft.
- Added to the go-live list in `docs/HANDOVER-EMMETT.md`: index all six service pages at launch, and a town page only with a real local job. No noindex setting changed.
- **To test:** open the Indian Hill & Madeira page on the Deploy Preview and open the first question under Common questions.

## December 24: town page job photos

- Five before/after pairs Elijah approved are on their pages: two Sunman Jeep floors (Southeast Indiana), one sedan back seat (Indian Hill & Madeira), two SUV floors (West Price Hill). All are `mainGallery: false`, so the home gallery doesn't show them.
- Area pages can now show jobs (`jobs` in `config/area-pages.json`, `web/scripts/render-areas.mjs`). A single job card no longer stretches across the page.
- No noindex setting changed. The home gallery test lists the new pairs as skipped.
- **To test:** `PREVIEW_BUILD=1` or the Deploy Preview; open the three pages on a phone and a computer and look under "Jobs we've done here".

## December 24: glass as one question, and the time before the address

- **Glass booking** (Elijah): one picker, "How many door windows?" as a list, then check marks for the back glass and the front glass. Any mix can be booked: $50 a door window, the back glass $50, the windshield from $195. It still writes `glass-windows` and `glass-windshield`, with four new tiers (`back`, `one-back`, `two-back`, `three-back`). Tiers marked `mix` are left out of written price lists.
- **Windshield wording**: "we agree it with you" is gone. "Bad spots can cost more, and we'll tell you the exact price before we start."
- **Time now comes before the address** (Elijah), on the main form and the ad pages. The time decides which detailer does the job, and the free drive time is measured from that detailer's home (`DETAILER_HOMES`).
- Times are offered on the usual drive allowance. If the measured drive needs more room and the detailer's calendar doesn't have it, Time opens again with the reason (`driveTooLong`). The server still checks before it writes anything.
- Before the address is in, the time card says "before tax and travel", because neither is known yet.
- The garage tick sits with the times while the weather check is on, because it changes which times are offered.
- **Glass, polishing and paint correction are Elijah's** (`OWNER_WORK` in `crew.ts`). "all" in `DETAILERS` doesn't cover them for anyone else; a detailer trained for one has it listed by name.
- **To test:** on the Deploy Preview, book glass with 3 windows, back and front ($395 before tax). Then book an interior: pick a time, type an address, and check the travel line.

## December 24: two jobs in a day, and the glass price

- **An early and a late time** (Elijah): the day picker's two times leave room for each other, so booking one never blocks the other when the day can hold both. 10am and 4pm up to a 5 hour job; a 6 hour job gets 10am and 5pm. `topTimes` with `durationMin` in `dayTimes.ts`.
- **The full calendar** starred only Kris's one Monday BEST (10am) and suggested changing 4pm to it. It now stars both (`starTimes`). No calendar was changed.
- **Glass** (Elijah): $50 to start, then $50 a window; the back glass counts as a window. One is $100, two $150, five panes $300. The windshield keeps its own price, from $195, with no $50 added. One window alone now reaches the $100 minimum visit.
- **To test:** book glass with 1 window ($100), then 3 windows and the back ($250). Then a Full Interior on a Monday: 10am and 4pm.

## December 24: the review ask after paying

- `pay.html`, `js/pay.js`, `team.css`: on the customer's phone the Google review ask is now the first thing under "Paid", in its own box with the red button. The receipt comes right after it.
- "Not now" opens one popup that asks once more. The X, "No thanks", a tap outside or the phone's back button clears it for good.
- Unchanged: the same words for everyone whatever they paid or tipped, at most once in six months, never again once they've opened the review page.
- **To test:** pay for a test job, press "Not now", then the X. Load the page again: the question may show again on that same page until they open the review link.

## December 24: Growth, and a second lock for the owner

- **Growth** (Elijah): the change log is on the admin page, searchable and filtered by area, status and month, with work by month above it. Eight Top 5 lists and a question box ask Claude. Each point shows difficulty, cost, expected revenue and leads, and the facts it stands on. `docs/GROWTH.md`.
- **Second lock** (Elijah): password, a phone face check and a texted code on top of Google and the authenticator. Covers Books, Growth, the team list, payment settings and downloads. Off until `ADMIN_PHONES` is set. `docs/OWNER-LOCK.md`.
- New packages: `@anthropic-ai/sdk`, `@simplewebauthn/server`.
- **Bug found in testing:** a wrong password closed the lock and signed the owner out. Root cause: it answered 401, which `js/crew.js` reads as signed out. It now answers 403.
- **To test:** `node tools/crew-demo/server.mjs`, open `/as/owner`, tap Growth; `/codes` shows the codes. On the Deploy Preview it needs the settings in both docs.
- **Found in the security review, before it was pushed:** the lock's cookies were signed with the sign-in's key and had its fields, so one left behind after signing out worked as a sign-in. Root cause: `sessionPerson` never checked what kind of cookie it had. Lock cookies now have their own key, and a sign-in has to be a finished one.
- Also from the review: tax fixes, paid hours, older weeks and `/gift-admin` now need the lock; a new phone replaces the old one; the lock won't take the code someone signed in with; more ways of typing an address or phone number are blanked before anything goes to Claude.

## December 24 (later): all four checks, a quick one for the day's work, and stage advice

- **Owner's pages** (Elijah): every unlock asks for all four: authenticator code, texted code, password, phone. No device is remembered. An authenticator app gives a code; it has no button to approve.
- **The day's work** (Elijah): the clock, jobs, payments and gift cards take one face check on the phone, good for 12 hours, for everyone on the team. The first time it asks for an authenticator code. A tap made before the check, or with no signal, keeps its own time and is sent after. On with the same `ADMIN_PHONES` setting. `docs/OWNER-LOCK.md`.
- **Gift cards for detailers** (Elijah): they could already type a code on a job's payment screen, but scanning a card led to the owner's page, which asked them for a key. A scan now opens the app on their job with the balance checked.
- **Growth** (Elijah): two more lists, "What this stage needs" and "What we stopped doing", and every list weighs both. `docs/GROWTH.md`.
- **Bug found on the way:** after a gift card was used, the "Paid" screen said "Card". It says "Gift card" now.
- **To test:** `node tools/crew-demo/server.mjs`, `/as/alex`, clock in (`/codes` has the code and a gift card), start a job, then open `/gift-admin.html#c=<gift>`.
