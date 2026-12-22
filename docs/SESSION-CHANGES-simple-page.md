# Session changes: simple page and simpler home page, December 22 (branch `elijah-simple-page`)

Asked by Elijah (owner) on December 22. A local draft: nothing is live until Elijah has seen it and Emmett has said yes. The parts are separate commits, so each can be taken alone. After taking one alone, run `npm run build`: the `?v=` stamps may differ.

## 1. The Instagram page, 513autoclean.com/ig

- **What:** `lp-instagram.html`, Elijah's pick of two mockups ("just simple"). Book, See prices and photos, Text us a question, one photo, the Google rating. No header, menu, footer or booking form.
- **Address:** `/ig` is a 302 in `netlify.toml` that adds `utm_source=instagram`, the way `/golf` does. The label goes into the booking email and calendar event ("SOURCE"), with no new tracker.
- **Search:** `noindex`, no canonical, not in the sitemap, and the `/lp-*` header rule covers it.
- **Kept from the data:** the rating (`data/reviews.json`, then live through `js/reviews.js`) and the Text link's number (`config/business.json`) are written by `render-site.mjs`.
- **Photo:** the `back-seat-toys` after photo, approved by Elijah December 21. It goes live with the gallery change this branch starts from, so this page can't go live before that one.

**Test on the preview:** open `/ig` on a phone. Each button goes where it says; Text opens a message to the business number. Book from it on the TEST calendar: the email's SOURCE says `instagram / social / bio`.
