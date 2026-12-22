# Session changes: picking a time, and remembered choices (branch `elijah-time-picker`)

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
- **Friday to Sunday fee:** `weekendFeeDollars` in `config/scheduling.json`, 0 (off). When on, the customer pays the larger of it and the early or late fee, never both. The rush fee is separate and still adds. Before turning it on, add it to the terms.

## Everything they tapped is remembered

- Size, service, package, extras, a second vehicle and a copied promo code, from any page, are set when booking opens. They show as one line, "You picked: Medium, Full Interior", with Change. Only what is still missing is asked.
- A general Book Now keeps the last choices. The Book Now buttons on area and service pages suggest their own service only when nothing is chosen yet (`data-book-general`).
- Tapping another package replaces the first. Extras that no longer fit are dropped.
- Kept in the browser tab only (sessionStorage `ac-picks`) until they book, discard the quote or close the tab. No name, contact detail or address. Privacy section 6 says so; policy dated 2026-12-22.
- A size picked before the name was typed no longer has to be tapped twice: Continue is there.

## What to test

- On a phone: pick a day, a part, read the price, continue. Then "See more times" and back.
- Tap Book Full Interior on Services, close, tap Book Now on another page: the line is there, and nothing is asked twice.
- Tests: `day-parts.test.ts`, and in `funnel.smoke.test.mjs` "a day, then morning, afternoon or evening" and "booking remembers everything they tapped this visit".
