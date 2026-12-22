# Session changes: simple page and simpler home page, December 22 (branch `elijah-simple-page`)

Asked by Elijah (owner) on December 22. A local draft: nothing is live until Elijah has seen it and Emmett has said yes. The parts are separate commits, so each can be taken alone. After taking one alone, run `npm run build`: the `?v=` stamps may differ.

## 1. The Instagram page, 513autoclean.com/ig

- **What:** `lp-instagram.html`, Elijah's pick of two mockups ("just simple"). Book, See prices and photos, Text us a question, one photo, the Google rating. No header, menu, footer or booking form.
- **Address:** `/ig` is a 302 in `netlify.toml` that adds `utm_source=instagram`, the way `/golf` does. The label goes into the booking email and calendar event ("SOURCE"), with no new tracker.
- **Search:** `noindex`, no canonical, not in the sitemap, and the `/lp-*` header rule covers it.
- **Kept from the data:** the rating (`data/reviews.json`, then live through `js/reviews.js`) and the Text link's number (`config/business.json`) are written by `render-site.mjs`.
- **Photo:** the `back-seat-toys` after photo, approved by Elijah December 21. It goes live with the gallery change this branch starts from, so this page can't go live before that one.

**Test on the preview:** open `/ig` on a phone. Each button goes where it says; Text opens a message to the business number. Book from it on the TEST calendar: the email's SOURCE says `instagram / social / bio`.

## 2. A switch for exteriors on the home page (off)

- **Why:** Elijah, December 22: too cold for exteriors, probably back in March; "register interest" doesn't need to show.
- **The switch:** `config/home-services.json` `showExterior`, `false` now. Set it to `true` and rebuild, and the home page comes back exactly as it was (`home-services.test.ts` renders both positions). No setting existed: the booking form's own cold pause (`coldPause`) works from the weather forecast and doesn't touch pages.
- **Off hides, on the home page only:** the Exterior and Paint Correction buttons, the Interior/Exterior tabs, the exterior packages with Register interest, the interior and exterior offer, the headlight photos, and "inside and out" under the headline. "See all add-ons" moves under the packages.
- **Not touched:** the title, description, headline test, and the data search engines read. Exterior packages are still in the home page's structured data while the page no longer shows them. That's Emmett's call.

**Exteriors still offered elsewhere (not changed):**

| Where | What it says | Suggestion |
|---|---|---|
| `faq.html` price answer | "Packages start at" the cheapest package, which is an exterior wash | Fix first: say the cheapest interior price while exteriors are off |
| `services.html` | Exterior tab, all four cards, Register interest, the interior and exterior offer | Keep the cards for search; add one line saying exteriors are back in spring |
| Booking form | Exterior and "both" choices, Register interest on paint correction. It already says when it's too cold in the days it can see | Leave it, or give it the same switch in the booking work |
| `lp-golf.html`, `lp-prestige.html` | An "Exterior detail" section each | Leave: printed for 2027 |
| `gift-cards.html` | Exterior packages in the "what it covers" list | Leave: a card is good for years |

**Test on the preview:** the home page on a phone and a laptop: two service buttons, no tabs, three interior packages, no exterior wording. Then `true` on a preview build: all back.

## 3. A simpler home page

- **Why:** Elijah, December 22: closer to the simple page, "visually easier and less overwhelming".
- **Phones, first screen:**
  - Book Now is the one button. View Services and Contact Us are plain links under it (both stay, Emmett's November 28 choice).
  - One line under the headline, not two. "We're a small UC student-owned team you can trust." moved to the Results section.
  - The social icons left the top bar; they're in the footer. Phone number and Gift cards stay.
  - Less empty space over the headline, so Book Now is fully on a 320 x 640 screen.
- **All sizes:** the same one line, and the hours line under the service buttons is gone (it's in the booking section and the footer).
- **Not touched:** the headline and its test (`hero-headline`, until December 24), every heading, the reviews, the packages and prices, the footer's area links, the title, description and structured data. Changing the lines around the headline would muddy the test, so don't merge this before it ends.

**Test on the preview:** the home page at 320, 390 and 1440 px: Book Now goes to `/book`, View Services to `/services`, Contact Us to `/contact`. The gift card note still shows during the sale.

## 4. The booking page's first step, on phones

- **Why:** on `/book` a tall car photo and the area and contact lists came before "How big is your vehicle?", so the first question was off the first screen (about 1,030 px down at 390 px wide; now about 460).
- **What:** under 720 px the photo is a strip with the location pill on it. The areas, phone and email moved under the size question and the texts boxes (`.bp-more`), so tablets get that order too. Nothing was removed. From 1000 px the page is pixel for pixel the same (compared at 1440). If a 9:16 video is set later, it keeps its tall slot.
- **Not touched:** the booking form itself, the texts and offers boxes and their wording.
- At 320 px, "Medium" no longer runs over its card's edge.

**Test on the preview:** `/book` on a phone: pick a size, the form opens. Tick the texts box first: the form's box is ticked too.
