# Release branch: the approved website work in one place (branch `elijah-release`)

Put together on December 22, 2026 for Elijah to review as one thing. Local until he says to push; Emmett still approves going live.

**In it, all approved by Elijah:**

- `elijah-dec21-booking` (9d2e895): name and email first, unfinished-booking email, second vehicle, his wording, no opening hours, steam and ozone wording, terms sections 5 and 7. See `SESSION-CHANGES-dec21-booking.md`.
- `elijah-time-picker` (e73961f): pick a day, then a part of it; choices remembered; the $20 Friday to Sunday fee; terms section 3. See `SESSION-CHANGES-time-picker.md`.
- `elijah-simple-page` (e6cc54f): `/ig`, exteriors off the home page, shorter pages on phones. See `SESSION-CHANGES-simple-page.md`.

**Not in it:** `elijah-ad-offers` and `elijah-customer-signin`.

**How it was merged:** source files by hand, pages rebuilt. The opening hours block in `render-site.mjs` stays deleted, so no page says "6 AM to midnight" (Contact's laptop panel had the last ones on the simple-page branch). The home headline and its test (`hero-headline`, to December 24) are what is live now.

**To test on the preview:** one booking on a weekday and one on a Saturday (test calendar), Contact at 375 and 1440, `/ig` on a phone, terms sections 3, 5 and 7.
