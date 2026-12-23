# Session changes: picking a time, and remembered choices (branch `elijah-time-picker`)

> Replaced December 22 (evening): the step now shows two times for each day, then "More times this day". `dayTimes.ts` took over from `dayParts.ts`. See SESSION-CHANGES-one-site.md.

Asked by Elijah (owner) on December 22. Local only until they approve it. Based on `elijah-dec21-booking`.

## Picking a time (all booking)

- **A day, then Morning, Afternoon or Evening.** Before 12pm, 12 to 6pm, 6pm or later. Evening starts where the late fee does (`lateFromMinutes`), so the two can't drift.
- **Only Kris's days show first** (whoever is `Priority: 1` on the calendars). Parts Kris can't take are gray ("Not open"). The rules are in `web/lib/availability/dayParts.ts`, from the same calendar read as before.
- **Work Kris doesn't do** (exterior), or two weeks with nothing from Kris: Elijah's days, with Friday to Sunday held back unless they are all there is.
- **A part is a real start:** the earliest in it without a fee, or the earliest with one when they all have it. Then the button shows the fee. The arrival window and full price show before Continue.
- **"See more times"**, a small link, opens the week with clock times and everyone's openings.
- **Taken while they were deciding:** the calendar is read again and the next opening is picked, with a line saying so. They still confirm it themselves.
- **The server puts Kris first too** (`firstChoice` in `send-confirmation.mjs`, `crewFor` in `_detailers.mjs`): any booking at a time Kris can take goes to Kris, whoever the form named. It never raises the price the customer saw, and a retry of a saved booking is left alone.
- **"Flexible on the time?" is gone**, with "Our recommended times" and the "tell us when suits" form. The one way out is to call or text. The server still accepts a request without a time, for pages already open in someone's browser. `recommendBestDays` (`week.ts`) is no longer used by the form.
- **Friday to Sunday fee, on at $20** (owner, December 22): `weekendFeeDollars` in `config/scheduling.json`; 0 turns it off everywhere. The customer pays the larger of it and the early or late fee, never both. The rush fee is separate and still adds. Paint correction only starts on weekends, so it never pays it, nor does anything booked with it. Other jobs of several days can start on a weekday, so they pay it on a weekend like any other. It shows on the day (once every time that day has a fee, "from" when some cost more), on the part of the day, beside each time, on the chosen time, in the review and in the emails. Terms section 3 says it (`priceFees()` in `render-legal.mjs`, terms dated 2026-12-22), and so do the FAQ price answer and "When is there a fee?" (`feeRules()`).

## Everything they tapped is remembered

- Size, service, package, extras, a second vehicle and a copied promo code, from any page, are set when booking opens. They show as one line, "You picked: Medium, Full Interior", with Change. Only what is still missing is asked.
- A general Book Now keeps the last choices. The Book Now buttons on area and service pages suggest their own service only when nothing is chosen yet (`data-book-general`).
- Tapping another package replaces the first. Extras that no longer fit are dropped.
- Kept in the browser tab only (sessionStorage `ac-picks`) until they book, discard the quote or close the tab. No name, contact detail or address. Privacy section 6 says so; policy dated 2026-12-22.
- A size picked before the name was typed no longer has to be tapped twice: Continue is there.

## Three small fixes (December 22)

- A size tapped on the booking page is not asked again after name and email. It shows as "You picked".
- Phones show "Step 2 of 8" in place of the eight tabs, which ran off the screen. The checkout keeps its four tabs, which fit, with the count beside them. Wider screens are unchanged.
- Vehicle, Service and Package are one line each. Two packages use smaller text, and only the longest pair is cut short.

## What to test

- On a phone: pick a day, a part, read the price, continue. Then "See more times" and back.
- Tap Book Full Interior on Services, close, tap Book Now on another page: the line is there, and nothing is asked twice.
- Tests: `day-parts.test.ts`, and in `funnel.smoke.test.mjs` "a day, then morning, afternoon or evening" and "booking remembers everything they tapped this visit".
