# Session changes: booking form, December 21 (branch `elijah-dec21-booking`)

Asked by Elijah (owner) on December 21. Preview first; he approves the merge.

## Changed

- **Name and email on the first screen.** The booking form's first screen asks "Your name" and "Email" above the sizes. A size picked before both are filled stays on that screen with a line saying what's missing. The /book page's own size cards are unchanged (sizes only); a size picked there lands on this screen. Checkout's details arrive already filled in.
- **Unfinished bookings get one email to the customer**, 5 to 7 minutes after they leave, in Elijah's words, with "Finish my booking" (the shared quote link) and a one-click unsubscribe. Elijah's own "Unfinished booking" email is unchanged. Any booking from the same address cancels it. One per address per 30 days, and none for 30 days after a booking. The numbers are in `config/followup.json`. Files: `netlify/functions/_followup.mjs`, `cart-followup.mjs` (every 2 minutes), `email-optout.mjs` (`/api/email-optout`). Stored in Netlify Blobs (`cart-followup` store, `cart-followup-preview` everywhere but the live domain); the queue key is a keyed hash of the address.
  - **Off until set in Netlify:** `FOLLOWUP_SECRET` (any long random string) and `MAIL_POSTAL_ADDRESS` (the LLC's address; CAN-SPAM requires it in the email). Kept out of the repo, which is public.
  - Captures now start once someone is past the first screen, not only at checkout. Privacy policy updated (2026-12-21).
- **A second vehicle is added at the end of the review, on the same booking** (Elijah, December 21, 4:20 pm; it replaces the first version, a separate booking from the Done screen). The review's last line, just above Confirm: "Have another vehicle? Add it to this visit and take 20% off its price." It asks only size, service, package and extras, then comes back to the review with one new total. "Don't add this vehicle" goes back with nothing changed.
- **Discounts, per vehicle: the bigger one, never both.**
  - Vehicle 1 takes the promo code, if there is one.
  - Each vehicle after it takes 20% off its own price (package, extras and size, after any $25 interior and exterior saving), or the code if the code is worth more on it. 10% instead of 20% when the customer ticks "My vehicles need separate times".
  - A dollars-off code comes off vehicle 1 only.
  - Travel is never discounted. Paying in full (switched off today) still comes off on top.
  - This replaces "10% off everything" for two or more vehicles, on the site too: the offers banner, the FAQ, the price list and the reply templates say the new rule from the same setting (`additionalVehicleDiscountBp`).

  | Small cars, ZIP 45220, travel free | No code | LIKENEW (10%) | FRIANDFAM (25%) |
  |---|---|---|---|
  | Vehicle 1, Full Interior $235 | $235.00 | $211.50 | $176.25 |
  | Vehicle 2, Basic Interior $145 | $116.00 (20%) | $116.00 (20%) | $108.75 (the code, 25%) |
  | Before tax | $351.00 | $327.50 | $285.00 |
  | Tax 7.80% | $27.38 | $25.55 | $22.23 |
  | **Total** | **$378.38** | **$353.05** | **$307.23** |

- **Confirm can't be pressed by accident.** There is no Confirm on screen while a vehicle is being added. Coming back, it ignores presses for 0.8 seconds, so a double tap on Continue doesn't book. Once Confirm is pressed, adding or removing a vehicle does nothing. A longer job has its time checked again first.
- **No discount after booking.** Done says "Book another vehicle", with the details carried over and the normal price. A 10% offer there for another day needed the server to look up the first booking and remember who had used it; Elijah asked for simpler, so that code is gone.
- **The server works out every price itself** from the vehicles sent, in the same code as the form. A request can't name a discount (`two-vehicles.test.ts`).

- **Eight new before and after pairs lead the home page gallery** (Elijah approved the pictures December 21): `infiniti-floor`, `back-seat-toys`, `camry-trunk`, `crv-front`, `civic-back-floor`, `audi-seat`, `crv-cargo`, `audi-cargo`. `crv-front` has no service tag because Elijah wants it as a general example, not tied to a package. Each after is moved, rotated and scaled onto its before, both are cut to the same 4:3 frame, and both get the same light noise softening. Nothing in the photos was retouched.

## What to test on the preview

1. Open Book Now: name and email are first; picking a size without them stays put.
2. Go to checkout and close the tab: Elijah gets "Unfinished booking"; with the two settings set for previews too, wait 5 minutes and press **Run now** on `cart-followup` in that preview's functions in Netlify (schedules run only on the live site): the customer email arrives, "Finish my booking" reopens the picks, and its unsubscribe link asks before stopping them.
3. On the review, "Add a vehicle": pick one, check the total against the table above, then confirm. One calendar event and one TOTAL. (Test calendar only; warn Elijah first, delete the events after.)
4. After the merge, once on the live site: leave a booking and see the email arrive by itself in 5 to 7 minutes.

## Not changed

- One visit is charged travel once, two visits twice, as before.

## Review fixes (December 21, evening), before the merge

| What was wrong | Root cause | Now | Test |
|---|---|---|---|
| The customer email never sent, and unsubscribe failed | The functions exported `handler`. Netlify gives that format no Blobs settings until `connectLambda(event)`, and no strong reads even then. The test replaced the Blobs package with a Map, so it stayed green | `cart-capture`, `cart-followup` and `email-optout` have default exports (`_store.mjs`); `send-confirmation` calls `connectLambda` and only writes | `followup.test.ts` runs the real package against its own server, called as Netlify calls each format (`blobsNetlify.ts`). It fails on the old functions |
| A stranger could send their own words and link from our address | `name`, `picked` and the link were passed on as typed | One plain-letter first name or none; package and link rebuilt from catalog ids (`web/lib/booking/followup.ts`); 3 a day per connection, 20 a day for the site | "a stranger filling in someone else's address" |
| A preview's emails would have gone out from the live site after the merge, however old | One store for every deploy; queued emails never expired | A separate preview store; an email over an hour late is dropped | "a preview never touches the live queue", "drops an email that is too late" |
| Someone who had booked could get "you didn't finish" | A booking only deleted what was queued at that moment | The address is marked as booked; the form also says so for a second vehicle, and for someone leaving to ask a question | "nothing goes to anyone who booked" |
| Someone still booking could get it | The clock ran on after they came back | Opening the form holds the email; leaving again starts the wait over | "waits while they are back in the form"; `funnel.smoke.test.mjs` "what the form reports" |
| "Your picks are saved" stopped working after a day | Quote links last 24 hours | That link lasts 14 days, and the email says so | "lasts as long as the email says" |
| Two runs could both send; a failed send was lost | Read, then delete | The right to send is one conditional write; a failure stays queued and is retried under the same Resend id | "two runs at once" |
| Mail scanners could unsubscribe people | Opening the link did it | Opening shows a button; the button and one-click (POST) do it | "goes once ... and the unsubscribe link works" |
| Elijah's email said "reached checkout"; the closing panel said answers "never reach us" | Written for the old checkout-only capture | Both say what happens now | - |

- **Turnstile is not used here.** It isn't switched on (no keys), and a page that is closing can't get a token. So a stranger can still cause one plain email per address (Elijah's words, maybe a first name they chose), up to 20 a day in all, and filling that limit would hold back real ones that day. Elijah gets his own email for each.
- The privacy policy's wording is still true, so it is unchanged.

## Pay box wording (Elijah, December 21)

- The box above Confirm now says "Nothing to pay today. You pay once the detail is finished. You're good to go." It was longer and read like a sales pitch ("Send it and the time is yours").
- "Nothing is taken beforehand" and "After you book, a few quick questions help us get ready" are gone from this box. Short-notice and request bookings still say they wait for our reply.
- **To test:** open a booking to the last step with a normal time, then with a short-notice time.

## Site wording in Elijah's words (December 21)

- After a booking: "Your time is booked and confirmed. We're looking forward to seeing you."
- After a request: "Once you confirm, your time is held for you and the booking is yours."
- Package intro on the home and services pages: "Pick the best package for you. Every detail is done with care, by hand, at your home or office."
- "It came off our live calendar as you picked it" is gone from the held-time line too.
- He kept the Full Interior line and "No upsells, no pressure" as they were.

## Meet the Team: Elijah's story (December 21)

- The paragraph on `about.html` is now the three he approved, word for word. The heading, photo and three promises are unchanged.
- Both numbers are stamped by the build (`STAMPS` in `render-site.mjs`): "100+ cars" from `carsDetailed` in `config/business.json`, the five-star count from `data/reviews.json`. `js/reviews.js` updates the count when the live Google feed answers.
- **The page says 32, not the 33 he approved.** Google showed 33 on December 21, but the stored copy (September 10) has 32 reviews, and `reviews.test.ts` needs every counted review to be in it. Add the newest review to `data/reviews.json`, raise `count` and `fetchedOn`, and rebuild: every page then says 33.
- The story is longer, so at 1440 by 790 the Google score now starts at 770 px, just under the edge (it was at 668). The owner's first-screen rule for this page needs a shorter heading or his OK.
- `styles.css`: from 1000 px, a small gap between the story's paragraphs (there was none, because it used to be one paragraph).
- **To test:** Meet the Team at 375 and 1440.

## Shorter lines (Elijah, December 22)

- **Home:** the two hero lines, the Book Now intro, the "Ready to book?" line and the packages link are his shorter versions. The offers banner (home and Services) says "Each one after the first is 10-20% off": 20% in the same visit, 10% when vehicles need separate times. Both numbers come from `additionalVehicleDiscountBp` and `additionalVehicleSeparateVisitBp` in `rules.ts`.
- **Packages:** shorter taglines for Express Exterior, Full Exterior, and Paint Correction and Protection, and a shorter "not yet" note (`web/lib/catalog/seed.ts`).
- **Booking form:** a shorter "no time to offer" panel (it no longer mentions paying) and a shorter "separate times" note. With no travel fee, the note says "charged twice" instead of an amount.
- **Not changed:** the "no good location" help, and "Flexible on the time?", which customers can still reach.
- **The hero lines changed while the headline test runs (to December 24).** Every version of the test shows the same new lines.
- **To test:** the home hero, the Book Now section, the offers banner and the Exterior tab at 375 and 1440; in the form, two vehicles on the Time step.
- **Contact and Range & Travel** use his shorter lines. The page no longer says "12 hours each way", so that stamp is gone; the form's own limit (`MAX_ONE_WAY_MINUTES`) is unchanged.
- **End of booking:** shorter lines for a short-notice request (before and after sending) and for the text on the way. The "Help me decide" line stays until he has seen where it shows.
- **"Most popular" is on Full Interior** now, not Full Interior + Steam (Elijah, December 22), and the Steam tagline no longer says it. A package can carry its own short `tag` in the catalog; none is set yet, Elijah picks the words.

## Elijah's answers, December 22 (second round)

- **Help me decide, after a time is picked:** one short message (`ADVICE_NEXT` in `web/lib/pricing/wire.ts`), the same on the last step, the Done screen and the confirmation email. "Tell us about the vehicle" sits below it. The last step says "Confirm below and your time is held", because the calendar event is only written on Confirm. Short notice and an unconfirmed calendar now say it's a request.
- **Interior packages:** "Scrub upholstery" replaces "Shampoo scrub upholstery"; "Treat and reduce minor stains" is on the Full Interior list; Full Interior + Steam lists "Light stain extraction" and has clearer stain lines. Prices and booked lengths didn't change.
- **Full Interior + Steam** carries the "Most thorough package" tag.
- **Meet the Team:** the heading and three check marks he approved.
- **Area drafts:** Indian Hill and Madeira approved with one line changed. West Price Hill reworded (approved later the same day). Both stay drafts.

## Claims, hours and the late travel price (December 22, third round)

- **No hours:** every page, the footer and `llms.txt` say "7 days a week". `openingHoursSpecification` is gone from the home page's hidden data and `hours` from `config/business.json`; no other hours were put in. Bookable times didn't change.
- **Steam and ozone:** no more "kills bacteria", "sanitized", "leaves nothing behind" or "dries in minutes" in the catalog, price list or service drafts. Each says what it generally helps with and the idea behind it. The FAQ has one answer for each, linking to the National Park Service (steam softening heavy dirt) and the EPA (ozone, including that it isn't safe to breathe at those levels).
- **"Sealed and aired out after"** is off the ozone wording. (Settled in the sixth round, below.)
- **FAQ:** "Are you insured?" and "Can you detail my car without my water or power?" (yes, any detail; a tap or outlet is optional).
- **Bug fixed, every booking:** if the drive was measured after the review opened, the bar showed the new total and the table kept the old one. `repaintTravel()` in `js/funnel.js` now redraws the table too (the same fix as `elijah-customer-signin`, without the rest of that commit).
- **Area pages:** a job counts only from a town in the page's `areaServed` (`jobInTown()`), not from its neighborhood list or ZIP.
- **To test:** FAQ, Services (both "How it works" texts), the footer and Contact at 375 and 1440.

## Saying no, and the cancellation fee (December 22, fourth round)

- **Help me decide:** "If you decide not to, you only pay the travel fee, plus tax." now ends the message on the last step, the Done screen and the confirmation email (`adviceNext()` in `web/lib/pricing/wire.ts`). It is left off only when the measured drive is free. The card below it says "If you go forward, you pay once the detail is finished."
- **Sales tax:** with no package the total bar is travel plus sales tax on it. Elijah, December 22: they owe the tax too when they say no, so the total stays as it is. **About** has his line about customers who come back ("Some", which the job records support).
- **Terms, section 5:** charging a cancellation fee is our choice, it may be added to the next booking, and it is let go if there isn't one (`feeChoice()` in `web/scripts/render-legal.mjs`). Terms version 2026-12-22. The booking form's fee line, the FAQ and the emails don't contradict it, so they didn't change.
- **West Price Hill draft:** Elijah approved the words and two photo pairs (`muddy-back-floor`, `rusty-wheel`). They are lined up to the same spot, at the end of the gallery and in the page's local jobs. The page stays a draft.
- **To test:** Help me decide with a time, one address with a travel fee and one without; terms section 5 at 375.

## Steam and ozone back to the live words (December 22, fifth round)

- **Elijah: the live steam section converts well, keep it.** The steam and ozone wording in the catalog is the live site's again, which undoes that part of the third round. The two FAQ answers on steam and ozone are gone. His other approved changes stay (scrub, light stain extraction, the insurance answer).
- **Which words the facts support:** settled in the sixth round, below.
- **To test:** Services, both "How it works" texts, and the FAQ, at 375 and 1440.

## Steam and ozone wording fixes, and the terms note (December 22, sixth round)

- **Elijah: "Use the fixes and the terms note".** Only these words changed, everywhere the catalog text shows (Services, the home page, the interior page, the stain and odor draft, booking) and in the reply templates:
  - "sanitized" is "steam cleaned".
  - "the heat kills bacteria on contact" is "the heat kills many of the bacteria it reaches".
  - "everything dries in minutes" is "most surfaces dry quickly".
  - Ozone "can oxidize odor molecules and smoke residue" and reaches "the vents and headliner". "Leaves nothing behind" is gone, and the vehicle is "closed up" while it runs, not "sealed".
- **Airing out:** Elijah confirmed the team does it "every time", so "aired out afterwards" stays and the ozone text adds "Nobody is in the car while the ozone runs, and we air it out before you get back in."
- **Terms, section 7:** a new paragraph says what "steam clean or sanitize" means and what isn't promised. It is approved word for word, and `terms.test.ts` holds it. The version stays 2026-12-22 because nothing with that date is live yet; the lock was rerun.
- The same word swaps are on `elijah-ad-offers`, without the terms note.
- **To test:** Services, both "How it works" texts, and terms section 7, at 375 and 1440.

## The before and after gallery, approved pairs only (December 22, seventh round)

- **Elijah's answer on the 14 pairs:** the five realigned ones, the Infiniti floor, the headlights and the CR-V front stay. Main gallery order: Camry trunk, Infiniti floor, back seat with toys, Audi back seat, Civic back floor, CR-V cargo, CR-V front, headlights.
- **New crops** of the five (same photos, lined up again): `camry-trunk`, `back-seat-toys`, `audi-seat`, `civic-back-floor`, `crv-cargo`.
- **Off the site:** `audi-cargo`, `pethair`, `sonic-interior`, `jeep-cargo`, `crv-interior`, `console`. Their photo files are still in `images/`; the build doesn't publish photos nothing uses.
- **Where those were used:** the Interior button on the home page now shows the Audi back seat, and Spills and Stains shows the Camry trunk. The interior, Indian Hill and West Price Hill drafts use approved pairs.
- **`"mainGallery": false`** (new, optional, in `data/gallery.json`) keeps a pair off the home page gallery. The two West Price Hill pairs have it: they were approved for that page only.
- **Not in the site yet:** new dog hair and stain pairs, until Elijah has seen them. The stain and odor draft still has no photos.
- **To test:** the home page buttons and gallery, at 375 and 1440.

### Merging the terms: read this first

Four unmerged branches changed the terms and all say version 2026-12-22. The date is the same, so it won't warn anyone if a merge drops a paragraph. Keep all of these:

| Branch | Terms text to keep |
| --- | --- |
| `elijah-dec21-booking` | Section 5, the fee is our choice (`FEE_CHOICE`, `feeChoice()`). Section 7, the steam note (typed in `terms.html`). |
| `elijah-time-picker`, `elijah-customer-signin` | Section 3, early, late and weekend starts (`PRICE_FEES`, `priceFees()`), the same text on both. |
| `elijah-ad-offers` | Section 3, the same plus "Ad prices": use this branch's `priceFees()`, it is the fuller one. Section 10, photos (`MEDIA`, `MEDIA_YES`, from `termsCoverPhotos` in `config/ad-offers.json`). Section 11, the text boxes (`TEXT_BOXES`) and "If you choose marketing texts, we also send news and offers." |

The privacy policy changed too, on every one of these branches (version 2026-12-21 on this one and on `elijah-simple-page`, 2026-12-22 on the other three). `elijah-ad-offers` has the fullest text about unfinished bookings. `elijah-customer-signin` also adds the sign-in and remembered details parts, which follow `config/signin.json`.

After each merge:

1. In `web/lib/site/legal.ts`, keep the dated comment lines from both sides.
2. In `web/scripts/render-legal.mjs`, keep every function and marker in the table.
3. Don't pick a side of `web/legal.lock.json`. Run `npm run build`, then `npm run lock:legal` in `web/`, then build again.
4. Read terms sections 3, 5, 7, 10 and 11 against the table.
5. If any 2026-12-22 version has gone live by then, use a new date.

## Fixes from the review of PR 20 (December 22)

- **Leaving while adding a second vehicle was never captured.** Cause: `captureUnfinished` read "on the first screen" as "came back and left at once", but Add a vehicle and Change also go back to it. It now also needs `state.moved` to be false (never past the first screen since the form opened).
- **A taken start on a job over several days stayed on "Finding the next opening."** Cause: `slotTaken()` leaves the choice to whoever paints the times, and `paintMultiDay` never took it up. It now picks the next start. A new way of painting times must handle `state.lost`.
- **Exterior add-ons stayed shut after turning a phone sideways.** Cause: folded once at load, while the tappable heading exists only under 700 px. `script.js` now follows the width.
- **The privacy policy denied that contact details are kept in the browser.** `ac-captured` holds them until the tab closes. The policy now says so (version still 2026-12-22, not live yet; lock rerun). **Elijah to read the new paragraph under cookies.**
- **Opening and closing the form a few times used up the capture's limit of 4 a minute.** The "back" and "left again" messages have their own limit (30).
- **To test:** Services at 390 wide, then 844, then back; add a second vehicle at the review and close the form; the privacy page's cookies section.
