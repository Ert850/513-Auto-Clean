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
