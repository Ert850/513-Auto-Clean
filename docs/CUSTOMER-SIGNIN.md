# Customer sign-in (branch `elijah-customer-signin`, December 22, 2026)

Elijah asked for two things: remember a customer on their own device, with a tick box after booking, and sign-in by email so it works on any device. Both are **off** (`config/signin.json` `enabled: false`). Off means no page, no links, no tick box, and the functions answer 404.

No passwords, no new dependency, no new outside service.

## What a customer can see

After signing in: their upcoming and past bookings, each with the day and time, size, packages, extras and price. Each past booking has **Book same detail**, the latest one most prominent.

**Rule: nothing the booking confirmation email didn't already send to that address.** People mistype emails. If someone books with a stranger's address, that stranger can sign in and see the booking, so the street address, phone, name, vehicle label and notes never leave the server. For the same reason a rebooking on a new device asks for the address and phone again. On a device the customer chose to remember, the form fills them in.

They can ask for another time here (**Change my time**, below). To cancel, the page tells them to text or call.

## Change my time

A request, never a change: `docs/SESSION-CHANGES-booking-round2.md`, "Changing a booking". The booking keeps its time until the owner says yes in the team app.

## Book same detail

Elijah, December 22: "It should be super simple. No friction at all." It is the ordinary booking form (`js/funnel.js` `startAgain`), not a second one, opened with last time's picks.

- **On a remembered device** it lands on the time, under one summary, "Same as last time", with a Change beside the vehicle, package, extras, contact and address. Five taps in all: the button, a time, the terms, the recording question, Confirm. The last three share one screen.
- **A change opens right there** (`againRow`, December 22), never a step back: Change beside the vehicle, package, extras, contact or address unfolds its choices under that line, one at a time. A tap on a size or package picks it and folds; extras and the address have Done. Names, prices and "More details" come from the catalog (`pkgHow`, shared with the package cards), and the total moves at once. Only extras the package can take are listed, and one that stops fitting comes off, with a line saying so. Back, Escape and Continue close an open one first; a wrong address can't be closed over.
- **The time** is the main form's day, then part of day picker.
- **On a new device** it asks for the name, phone and address first, and says why. The address has to come before the time: the times offered depend on the drive.
- **The price** is never carried over as a price. The form works it out from today's catalog, and the server again when they confirm. The review says what it was last time if it is different.
- **Not carried over:** discount codes, notes, and every yes (terms, recording, texts, offers). A saved draft is left where it is.
- **A package or extra that can't be booked now** is left out and the form says so, without naming it: a person may have typed that line on the calendar. With no package left it asks for one first.
- **Nothing goes in the address.** The picks and their email cross to `/book` in `sessionStorage` (`ac-again`), read once and deleted. Until December 22 the link carried the email after the `#`.
- Leaving without booking sends no unfinished-booking details when this device filled them in: they typed nothing.

## Where the data comes from

The bookings calendars, read when the page loads (`_mastercal.mjs` `listWindow`), as far back as `pastMonths`. There is no second copy of a booking to go stale: a job Elijah moves shows its new time, a deleted one disappears.

- A booking belongs to a customer when the event's `WHO` line, as `send-confirmation.mjs` writes it, **ends** in exactly their email (any letter case). The match is made on the server, on the whole address. Only the first `WHO` line counts, so a name typed to look like one can't claim a booking.
- Jobs typed in by hand have no `WHO` line, so they don't show. Neither do requests with no time (they never reach a calendar), or "Day 2 of 3" events.
- One calendar failing fails the whole read: the page says it couldn't load, never a partial list.
- 513 All Jobs is never read (CLAUDE.md, Live calendars).

## The link

| Question | Answer |
|---|---|
| What it is | `/my-bookings#t=<token>`. After the `#`, so it never reaches a server log or a referrer. The page takes it out of the address bar at once. |
| Signed | `id.expiry.signature`: 256 random bits, and an HMAC-SHA256 over the purpose, id and expiry with `SIGNIN_SECRET`. A link's token can't be used as a session or the other way round. Changed tokens are refused before the store is read. |
| Expires | `linkMinutes` (15), checked against the signed time. |
| Used once | The stored record is swapped for "used" in one conditional write (`onlyIfMatch`), so of two tries at the same moment only one gets in. The email address leaves the record in the same write. |
| Used already | If this browser is signed in, its bookings show, with the email they belong to. Otherwise the page offers a new link. |
| Mail scanners | Opening the link does nothing. The customer presses a button, and that POST uses it up. |
| Other devices | Works in any browser: people ask on a laptop and open the email on a phone. |

Kept in Netlify Blobs (`customer-signin`, with a separate preview store through `_store.mjs`), under a keyed hash of the id. A copy of the store holds no working links.

## No telling who is a customer

The reply to "email me a link" is the same words, status and speed for every address. The calendar look-up and the email happen after the reply has gone (`context.waitUntil`). An address with no booking gets no email, so this can't be used to send mail to strangers. The page says "If that email has booked with us, a link is on its way."

## Rate limits (`config/signin.json`)

- `perEmailPerDay` (5) links per address. Over it: the same reply, no email.
- `perIpPerDay` (15) requests per connection. Over it: 429, before the address is looked at, so it says nothing about it.
- `perDay` (200) requests for the whole site, which protects the calendar quota. Over it: 503.
- `_ratelimit.mjs` in front of every call, as elsewhere.

## The session

- Cookie `__Host-ac-signin`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`, `Max-Age` of `sessionDays` (30).
- The cookie is a signed random token. Who it belongs to is stored on the server, so it can be ended.
- **Sign out** deletes the server's record and the cookie. A copied cookie stops working too.
- Every POST must come from our own page (`Origin` equals the host), on top of `SameSite=Strict`.
- Every reply is `Cache-Control: no-store`.
- Changing `SIGNIN_SECRET` signs everyone out. It is safe to do at any time.

## Remembering a device

After booking: "Remember my details on this device", not ticked. Ticked, the name, phone, email and address stay in that browser (`localStorage`) for `rememberDays` (180), counted from the last booking, and fill the form next time. The form says so and offers "Forget my details". Nothing about this reaches our server, and it is separate from signing in.

## Logged

One line per event: `[signin] link=sent|unknown|limited|unread|failed`, `[signin] open=ok|refused`, `[signin] list=ok|unread`. Never an email, name, token or hash.

## Threats considered

| Threat | What stops it |
|---|---|
| Guessing or changing a link or cookie | 256 random bits and a signature, compared in constant time |
| Using a link twice, or an old one | One conditional write, a signed expiry |
| Reading another customer's bookings | The email comes only from the session. No request can name an email. A change names a booking by an id that only works for a booking under the session's own email |
| Finding out who is a customer | Same reply and timing |
| Flooding an inbox | Only addresses that booked get mail, 5 a day |
| Another site acting as the customer | `SameSite=Strict` and the `Origin` check |
| A script on the page stealing the session | `HttpOnly`; everything from the server is written as text, never HTML; no analytics or recordings on the page |
| Someone sent a link into another person's account | Needs a press, and the page always shows which email is signed in |
| A shared computer | Sign out; the device tick box is off by default |

**Accepted:**
- Whoever can read the customer's inbox can sign in.
- Someone who knows a customer's email can use up that address's 5 links for the day.
- Many connections together can use up `perDay`, and sign-in rests until midnight. Booking is unaffected.
- Someone could book using another person's email, and it would show in that person's list.

## Turning it on

1. Set `SIGNIN_SECRET` in Netlify, 32 or more random characters, for previews first. It also needs `RESEND_API_KEY` and the calendar sign-in, both already used for bookings.
2. In Resend, keep click tracking off: it rewrites links and would see the token.
3. Set `enabled: true`, bump `privacyEffective` in `web/lib/site/legal.ts`, run `npm run build`, then `npm run lock:legal`. The privacy policy, page, menu links and tick box all follow the switch.
4. On the private preview with the TEST calendar: book, ask for a link, open it, open it again, sign out.

To turn it off, set `enabled: false` and rebuild. Remembered details stay in customers' browsers unread until they clear them or the switch comes back.
