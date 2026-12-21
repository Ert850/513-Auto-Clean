# Session changes: GoHighLevel feed and split consent (branch `elijah-dec21-ghl-feed`, December 21)

On top of `elijah-dec21-booking`. Approved to build by Elijah; not merged.

## Changed

- **Website to GoHighLevel feed**, off unless `GHL_FEED=on` with the token and location ID (`_ghl.mjs`, called from `send-confirmation.mjs` after both emails). How it works and what to set: `docs/GHL-SETUP.md`.
- **The two consent boxes are now service and marketing.** The first mixed job alerts with "occasional marketing", which HighLevel's toll-free guide asks to keep apart. Neither names a phone number: they said "Text HELP to" the site's number, which isn't the number that will text. Same words on the Contact form, /book and the booking form.
- **Terms** section 11 names the review request, and offers for those who tick the second box. **Privacy** describes what the customer management provider gets. Both dated 2026-12-21.
- `.inq-compact .inq-tick` padding .45rem to .4rem: the Contact page's Send button still ends inside 1440x790.

## What to test on the preview

1. Contact, /book and checkout show the two new boxes, unticked, at 375 and 1440.
2. With `GHL_FEED` unset: a booking behaves exactly as before.
3. With it on, for the preview only: one booking makes one contact with the right tags and one opportunity at Booked. Delete them and the event after.

## Known limits

- Someone who ticked the old first box agreed to a mixed wording. The tag only says yes or no, so keep the booking email as the record of what they saw.
