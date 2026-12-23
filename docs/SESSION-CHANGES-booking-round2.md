# Booking round 2 (December 22)

Elijah tried the test copy and sent notes. Branch `elijah-one-site-booking`.

## A day off could be booked

- **What happened:** the test copy took a 6pm booking for Kris on Christmas Eve, which Kris had marked off.
- **Root cause:** the test copy's `DETAILERS` swaps Kris's bookings calendar for a TEST one, and that was the only calendar the form and the server read for busy times. The day off was on the real one. The live site reads the real one, and refuses that exact time (`day-off.test.ts` has the event as typed).
- **Fix:** `alsoBusy` in `DETAILERS`, read for busy times only, never written. One rule, `busyCalendars()`, for the form and the server.
- **Found next to it, also fixed:**
  - an all-day "Not working" or "Vacation" on an availability calendar is Free by Google's default and blocked nothing. Plain day-off words now block like `DNS`;
  - when Elijah's personal calendar feed failed, the server called the time free. It's now a time to check;
  - with no key to read calendars, the server wrote the job as confirmed. It's now a time to check.
- **Can't be fixed in code:** a Free event on a bookings calendar. Google's free/busy answer leaves it out, so a day off there has to be Busy.

## A chosen time didn't bring up Continue

- **What happened:** with a time chosen, there was no Continue until "More times" was tapped.
- **Root cause:** the tap handler redrew the screen only for a "part of the day" button. The short list sends a different name, so the tap marked the time and stopped. It wasn't only separate times: every booking had it.
- **Why no test caught it:** the test page said yes to "is this button inside the week calendar?" for every button, so the tests took the calendar's path. It now says no unless the test says so.
- **Fix:** any chosen time redraws the picker.

## The booking page and the first step

- **Plain white, no picture** on `/book`. The 9:16 video slot is gone from the page, `config/booking-page.json` and `render-site.mjs`.
- **A service picked on its own page** puts the size question first, above name and email, and no keyboard opens over it.
- **The cursor skips boxes already filled in** when a step opens, and after an address is picked.
- **Discard on `/book`** goes back to the page of ours they came from, else the home page. Never `/book`.

## Two cars: two days, or one longer day

- **The popup:** when a second car no longer fits the chosen day, a short question replaces "the time you picked no longer fits": "Both cars won't fit that day", then **Two days** or **One longer day**, each with what it costs or how long it takes. If the day still works at another time, there's no popup, only a line saying to pick a new time.
- **Two days** keeps the first car's time and asks for the second car's, on another day. **One longer day** shows only days long enough for both. Work too long for any one day offers "Days in a row" instead.
- **"My vehicles need separate times" now does what it says.** It used to charge the drive twice and still take one time for both cars. Now each car gets its own time, its own fee and its own calendar event, all with the same detailer.
- **On the server:** `laterSlots` on the booking. Every time is checked before any is written, so nobody ends up with half a booking. The total is on the first event only, and the others are titled "Day 2 of 2", which the Accounting sheet and the team app already read as one booking.
- **Not offered** for paint correction, Help me decide, an ad page, or a car that needs more than a day on its own.

## Changing a booking

Elijah: let them change it themselves, but it waits for the owner, so 100 submissions can't break anything.

- **Where:** "Something needs changing" on the booking form's last screen, and "Change my time" on each upcoming booking in My bookings (which is still off, `config/signin.json`). Same form for both, `web/lib/booking/changeForm.ts`: a day, a time, and an optional note.
- **The times** are the free ones on that detailer's own calendars, read by the server, with the booking's present time not counted against it. From 24 hours out to 6 weeks.
- **It's a request.** `booking-change.mjs` writes one small record per booking and nothing else. The newest replaces the last. The old time stays held, and the page says "Waiting for us to confirm".
- **Limits:** 5 requests a day per booking, 12 calls a minute per connection, and one email a day to the owner per booking. The test sends 100: at most 5 kept, one open, one email, no calendar write.
- **The owner answers in the team app**, Business, Needs you. Yes reads the calendar again, then moves the one event, keeping its length. It refuses if the time was taken since, the booking was moved by hand, or the customer asked for something newer. The customer gets one email with the answer.
- **Only the time moves.** Services and prices don't change by themselves: a customer types those in the note and the owner handles them. The price isn't worked out again for a weekend, early or late start.
- **Still a message to us instead:** bookings under 24 hours away, over several days, with a time per vehicle, or that are only a request so far.

## A stain booked on its own

- **Where:** "Just a stain" on the service step, and every Book button on the stain page. How many seats or spots, mold or severe, then an interior if they want one. It holds a real time and shows a range. No card, no total, no promo box.
- **Every number is in `config/stain-visit.json`.** From Elijah (December 22): floor $100, usually $125, $150 or more for mold or a severe stain, $100 to $250 as the usual range people see, 20% off an added interior.
- **The price depends on the stain, never the vehicle** (Elijah). Our steps: each range is $50 wide, 2 or 3 spots add $25, 4 or more add $50.
- **The biggest jobs** (4 or more spots with mold or a severe stain) show "from $200" with no top price, and say to call or text for a custom quote.
- **"Talk to us"** is one line in the same file (`talk`), on the stain page and the stain step.
- **The stain page's interior buttons** open a stain visit with that interior: `/book?package=full-interior&addon=stain`.
- **The 20%** comes off the interior's price with its size charge, never the stain work, and nothing else joins it: a stain visit is one vehicle, inside only, with no promo code, no ad offer and no pay-in-full.
- **Time held:** 4 hours, the Help me decide block. With an interior: that interior plus the longest stain time in the catalog (2 hours), and never under 4.
- **How it's built:** an `advice` booking with the answers on its vehicle (`stain`), so nothing prices it by accident. `web/lib/pricing/stainVisit.ts` gives the form, the emails and the calendar the same range.
- **Not changed:** Stain Treatment as an extra on a normal interior, at the catalog's price.

## Elijah's 13 notes on the stain page and booking (December 22, late)

- **One Continue.** The small dark one inside the checkout's sections is gone (`fitCkCont`, `ckGoState` and their styles with it). The red one in the bar does the checks, the errors and the focus, as it always did. The rule about the small one in `CLAUDE.md` ("Checkout continues from the bottom bar, plus a small in-section Continue") is out of date and still needs its edit.
- **Other, for how they heard about us,** opens a short optional box. It goes where the answer already went, as "Other: ...": owner email, calendar, unfinished-booking email. 60 characters, one line, escaped. Analytics still gets only "Other".
- **A stain visit is confirmed, not held:** the time step, review, last screen and customer email. A short-notice time, or one the calendar couldn't save or check, is still a request. Help me decide still says held.
- **Kinds of stain** are `types` in `config/stain-visit.json`. Book Now under a photo carries its kind (`data-book-stain`, `/book?addon=stain&stain=head-rest`), and it shows in the form, the review, both emails and the calendar. A head rest is $100 flat (`flatDollars`) and asks nothing more. Every other kind keeps the range until Elijah gives a price. Mold starts with "mold" answered, One stain with "1 seat or spot".
- **A kind picked after an interior** joins it as a stain visit at 20% off. With a bigger job (steam, extras, two vehicles) the stain is the normal extra and the kind goes in the notes.
- **The page:** mold on a seat is the first photo, the side view is gone, the cargo floor pair is cropped to match, interiors show the price after the 20%, and ozone has its own section (`extra` in the page's config, price from the catalog).
- **The quote form** on this page says "Get a custom quote" and "Tell us more about your car" (`quote` in the page's config). Other pages keep "Not ready to book?".
- **Leaving a stain visit** says stains are unique to each vehicle, with call and text.
- **Photos:** ten more pairs on the interior wall (126 to 133, 135, 136) and one headlight pair. Two approved pairs were already on the site (06 and 103), so they weren't added again.
- **The care guide** customers get by email is now two pages, like the printed card.

## Headlights on an interior or an exterior

- An extra marked `alsoOn` is listed and charged once when both are booked.
- It needs only the detailer who does the detail it's on, on the form and the server.
- On an interior it isn't stopped by the cold. With an exterior package, that package's cold rule still applies.
