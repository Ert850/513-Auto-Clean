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
