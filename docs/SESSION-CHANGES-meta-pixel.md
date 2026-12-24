# Meta Pixel (2026-12-23)

## What changed

- `js/analytics.js`: Meta Pixel 2707924966392828 behind the same banner as Google Analytics and Clarity. Nothing from Facebook loads until Accept. No `<noscript>` image.
- Accept now saves `granted-ads` when the pixel is configured. Someone who had accepted the analytics-only banner keeps Google and Clarity and is asked again.
- Events: PageView; Lead (`question_sent`, `booking_request`); Schedule (`booking_complete`); Contact (tap on a `tel:` link). Nothing else goes with them. Booking events carry the booking's `bookingKey()` as `eventID`, the same value sent as `idempotencyKey`, for server events later.
- `autoConfig` off, no user data passed to `init`, no page view on address changes.
- The id is filled in by `web/scripts/render-config.mjs` on the production build only (`CONTEXT=production`). Previews and local builds have no pixel.
- Banner and privacy policy no longer say "never used for advertising" for the pixel. New `adPixel` capability and "Meta Pixel" processor; privacy date 2026-12-23; re-locked. One hand-written sentence in `privacy.html` (advertising profiles) reworded.
- Report-only CSP: `connect.facebook.net` (script), `www.facebook.com` (img, connect).

## To check after it is live

1. Private window on the live site: before Accept, no request to facebook in the Network tab. Decline, reload: still none.
2. Accept: Meta Events Manager, Test Events, shows PageView. Tap the phone number: Contact. Send a question: Lead.
3. In Events Manager, Settings, keep "Automatic advanced matching" OFF. It is a switch on Meta's side that the code does not control.

## Suggestion for Emmett: the quote form's consent line (not changed)

The owner approved this line for the ad form and would like you to consider it for the quote form:

> By submitting, you agree that 513 Auto Clean may call or text you about your quote and appointment, including automated texts. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.

- **It would replace** the first, optional tick box (`consent.smsBox`: "513 Auto Clean may text me the necessary alerts ... Not a condition of purchase.") with a line under the button, on the quick "Get my quote" form and the Contact form.
- **It would not replace** the offers and rebooking box (`consent.marketingBox`). That stays separate and unticked.
- **Before choosing it:** today texting is a yes the customer ticks. With this line, sending the form is the yes, and it drops "Not a condition of purchase". The texting registration was set up around the box, so check with Imperion first.
- **Code that would change:** `config/contact-form.json` (a new line for these forms); `TICKS()` in `web/scripts/contact-form.mjs` (no SMS box, add the line); what the email records as "SMS consent" (`data-yesno` handling in `script.js`, and anything that reads it, including the GoHighLevel feed if it does); `web/lib/site/a2p.test.ts`; the text messaging section of the privacy policy if it describes the box. The /book page and booking form use the same `consent` and `reach` words, so decide whether they stay as they are (the suggestion assumes they do).
