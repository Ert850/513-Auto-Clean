# A/B testing on 513autoclean.com

Built November 11, 2026, after the owner asked to test whether showing GOLF10 on the golf page changes bookings. Everything is set in `config/experiments.json`. A change goes live on the next deploy.

## How it works

- **Who's in a test:** a visitor in a running test is given one version at random on their first view. It's stored in their browser, so they see the same page on every visit. With `sources: ["golf"]` only people who arrived through 513autoclean.com/golf join. Once in, they stay in, even when they come back another way.
- **Everyone else:** they see the **first** version listed, the control, and nothing is stored for them.
- **Showing a version on a page:** an element shown for one version only carries `data-exp="test-id:version"`, for example `<p data-exp="golf-code:code">Use GOLF10 for 10% off</p>`. Elements of the first version also carry `class="exp-on"`, so they show without scripts; `js/analytics.js` moves the class before the first paint. The build checks this. In code: `window.AC_EXP("golf-code")`.
- **Changing the words of something the page always needs** (a headline): keep the control's words in the page, and put each other version's HTML in an attribute: `<h1 data-exp-words="hero-headline" data-exp-cincinnati="…">…</h1>`. `js/analytics.js` swaps them in for a visitor in that version before the first paint: it loads from the head without `defer` and swaps each element as soon as the parser has closed it, so a slow phone never shows the control's words first. The build fails if a page's `data-exp-<version>` attributes don't match the test's versions (`checkExperimentPages`). Search engines, and anyone without scripts, read the control. Don't use `data-exp` for this: the page would carry several headlines.
- **Every booking names every running test the visitor is in**, wherever they book: a headline seen on the home page is still in the email for a booking made from Services. Until November 16 only the tests asked about on the booking's own page were listed.
- **Where the results go:**
  - **Every booking:** the booking email (an "A/B TESTS" line) and the calendar event name the version. This works even when the visitor declined analytics, so **count bookings per version from these**.
  - **Google Analytics, after Accept only:**
    - an `experience_impression` event with `exp_variant_string`, for example `ac-golf-code-code` (Google's own pattern for outside testing tools);
    - every other event carries the same parameter, naming every running test the visitor is in (a booking on Services still names the home page's headline).
  - **Clarity, after Accept only:** a tag, `exp_golf-code = code`. Filter recordings and heatmaps by it.
- **Privacy:** the privacy policy says all of this. The stored version identifies nobody.

## Tests that run themselves (Elijah, December 22, 2026)

A test with `"status": "queued"` needs nobody. The site runs queued tests one at a time, in the order they're listed.

- **Counting:** `js/analytics.js` tells `/api/ab` "saw it", "tapped" (book, call, text, email or quote) and "lead" (a booking or quote sent), once each per visitor. Only the test, the version and the word are stored, in the site's own Netlify Blobs. It works without the analytics consent because nothing in it says who.
- **Deciding:** `ab-nightly` looks once a night, and only acts when a whole week has just finished. A version wins when it is 95% sure to get more taps, after at least 2 weeks and 150 visitors each. At 6 weeks an 80% lean is enough, with at least 75 visitors each; under that the first version stays. Two versions that are really the same still give a "winner" fairly often at 80%: that costs nothing, but don't read it as proof. More taps don't win if they bring clearly fewer leads, and a lopsided split ends the test with the first version.
- **Then:** the winner is saved, the next test starts, and the site rebuilds through `GIFT_REBUILD_HOOK` (a Netlify build hook for `main`). **Without that setting nothing starts.** A failed rebuild is tried again the next night.
- **The owner's screen:** `/admin`, Settings, Website tests: counts, winners, what's next, "Keep this one" and "Pause the queue" (a test started by hand keeps going). Time spent paused, or behind a test started by hand, doesn't count toward a test's weeks.
- **A public counter can be fooled.** Anyone could post fake taps to `/api/ab`. Each request counts a thing once, each address is slowed down, and each version stops at 300 of a thing a day, so a flood can skew a test but not break the site. If numbers look strange, end the test by hand.
- **Hand-run tests go first.** While any test says `"running"`, the queue waits.
- **Adding one:** put both versions in the page (`data-exp` or `data-exp-words`), then add the test to the end of the list with `"status": "queued"` and `labels`. The first version must be what the page shows today. The rules are at the top of `config/experiments.json`.
- **Afterwards:** a finished test keeps showing its winner from the stored result. When tidying, make the winner the plain page and take the test out of the file.
- The rules and the maths: `web/lib/site/abTests.ts`, with tests. A Deploy Preview always shows the first queued test running, with its own counts.

## Running a test by hand

1. Build what the versions show (elements with `data-exp`), and any code they need. For the golf code test: switch GOLF10 on in `config/promo-codes.json`.
2. **Before starting, in Google Analytics:** Admin → Custom definitions → Create custom dimension: name `Test version`, scope **Event**, parameter `exp_variant_string`. GA4 only collects it from the day it's registered.
3. **Decide the stop date and the question in advance**, and write them in the test's `note`. For example: "Run until 2027-08-31. Question: does showing GOLF10 raise bookings per golf visitor?"
4. Set `"status": "running"` and deploy.
5. **When it ends:** set `"status": "ended"` and `"winner": "<version>"`, so everyone gets the winner and nothing more is recorded. Later, make the winner the plain page and remove the test.

**Never rename a running test or its versions.** The names are what the results are counted by.

## Later: when to start the golf code test (`golf-code`)

Noted November 11, 2026. Not urgent: nobody scans before the booklets go out.

- **When:** the week the golf booklets reach golfers, spring into summer 2027 (owner). Start it then, not before, so every reader is counted from their first scan.
- **The day before:**
  1. Switch GOLF10 on: `"active": true` in `config/promo-codes.json`.
  2. Decide whether "one per customer" must be enforced first (owner wants it; it isn't built yet).
  3. Write the stop date and the question in the test's `note`.
  4. Set `"status": "running"` in `config/experiments.json`, and deploy.
- **Check after starting:** open `513autoclean.com/golf` in a private window a few times. Some visits should show the GOLF10 line with its Copy code button, some shouldn't, and each should keep its own version on reload.
- The GA4 dimension "Test version" (`exp_variant_string`) is already registered (November 11), so data collects from the first day.

## Reading the result

- **Bookings per version:** count the "A/B TESTS" lines in the booking emails. This is the number that matters.
- **Visitors per version:** GA4 → Explore → Free form, with the dimension `Test version`, the metric Active users, and the event filter `experience_impression`. Visitors who declined analytics aren't in it, so use it for rates, not totals.
- **Check the split first.** At 50/50, the visitor counts should be close. A lopsided split (for example 70 against 30 out of 100) means something's broken; fix that before believing any result.
- **Expect a directional answer.** Spotting a booking rate that doubles from 5% to 10% takes about 430 visitors per version. A print QR code won't get there in one season. Treat a small test as a lean, not proof. Report plain counts: "B: 9 bookings from 120 visitors, A: 5 from 115."

## Why a random split, not two weeks on and two weeks off

The owner suggested alternating periods. A split per visitor is the industry standard here (research, November 11), because each period would be mixed up with things that change on their own:
- **The calendar:** when the booklet and the magazine land;
- **The weather,** which drives detailing demand;
- **The season:** the end of golf season.

Two-week blocks over a season give only a handful of periods to compare.

The one thing periods do better is crediting phone bookings by date. For those, the checkout question "Where did you hear about us?" and asking callers "did you have a code?" fill the gap.

Netlify's own Split Testing can't be added to new sites since August 2026, splits whole branches only, and turns off Edge Functions. Hosted tools (GrowthBook, PostHog, Statsig) would add a script, an account and more consent wording, and their statistics can't fix a small sample. At this traffic, about 100 lines of our own are enough.
