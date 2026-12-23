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
