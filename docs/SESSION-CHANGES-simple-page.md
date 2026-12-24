# Session changes: simple page and simpler home page, December 22 (branch `elijah-simple-page`)

> The `showExterior` switch moved to `config/season.json` and covers the whole site (December 22, evening).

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

# Round two, December 22: the rest of the site, in the spirit of /ig

Elijah approved `/ig`, the simpler home page and the booking page's first step, and asked for the same on the other pages: "Right now, it's probably still a little too complicated." One commit per part, so any can be left out. Those commits hold no `?v=` stamps: the last commit of the round has them, and leaving a part out needs `npm run build` after.

Everything is phones only unless it says otherwise. No heading, price, term, fee, review, consent box or area link was removed from the site.

| Part | What changed | Page length at 390 px |
|---|---|---|
| Home, first screen (all sizes) | The one line is now "We're a small UC student-owned team you can trust." The "We detail your car" line is gone, with the switch on or off, and the team line left the photos section. `heroLine` in `config/home-services.json` is one line | 6,064 to 5,352 for the home page |
| Home, above the packages (all sizes) | "Detailing packages and prices", and "Starting prices. Larger or heavily soiled vehicles may cost more." The old heading is still the title on `services.html` | |
| Home, booking section | Call, Text and Email are three small buttons in one row | |
| Every page, footer and top bar | Link lists side by side; social icons only in the footer | 324 shorter |
| Services | One line above the packages (all sizes; the rest of the old text moved under them, same words). Add-on prices sit beside the names. Exterior add-ons fold; the page still has them all | 6,487 to 3,853 |
| Service area | Shorter map, no right-click tips on touch screens, "Get an exact quote" is the one main button. "Just ask" links to Contact (all sizes) | 2,957 to about 2,400 |
| Gift cards | The four cards two by two | 4,145 to about 3,200 |
| Meet the Team | Shorter photo, one main button, three reviews at a time (all still there, in pages) | 4,783 to about 3,600 |
| Contact | The optional boxes (condition, email, vehicle, city) wait behind "Add your car, city or email (optional)". They open by themselves when one is filled in or Email is picked. The form's HTML is unchanged | 3,021 to about 2,400 |

**No change:** FAQ (already short, and its answers are being edited on `elijah-dec21-booking`), Terms and Privacy, the ad pages, the draft area and service pages.

**For Emmett:**
- The home page's packages heading no longer says "daily drivers, family vehicles & work trucks". The words are still on `services.html`.
- On phones the exterior add-ons are folded and the optional boxes on Contact are hidden until asked for. All of it stays in the HTML.

**Wanted in the parts other branches own (not touched):**
- Booking form (`elijah-time-picker`): on `/book`, tapping a size opens the form, which asks for name and email and then the size again: keep the first tap. The eight-step bar runs off a phone screen: "Step 2 of 8" would fit. The Vehicle, Service and Package rows could be one line. The service step has five choices; "Browse through all options" could go under "Help me decide".
- Meet the Team (`elijah-dec21-booking`): the three check marks repeat the paragraphs above them. Keep one or the other.
- Packages (`elijah-dec21-booking`): the home cards could fold after three lines, as on Services.
- Insurance line: the four promises on the home page are a two-column grid, so a fifth fits under them.

**Merging with `elijah-dec21-booking` (7574d93):** a trial merge conflicts in the page stamps (take either side, then rebuild) and in these:
- `web/scripts/render-site.mjs`: that branch deleted the opening hours block (`HOURS_STAMPS`); keep it deleted. This branch deleted the `svc-pick-more` line under the service buttons; keep that deleted too.
- `index.html`: the same `svc-pick-more` line.
- This branch adds no opening hours. The ones still on its pages are the old shared setting and go with that branch.
- The steam package's extra line and tag need no layout change: the cards grow with their lists, and the tag sits where Most Popular does.

**With `elijah-time-picker`:** `services.html` conflicts once its work is committed or the stamps differ.

**Test on the preview, on a phone:** Services: open Exterior under the add-ons. Contact: pick Email, the email box appears; send a test question with and without the optional boxes. Service area: check a ZIP, drop a pin. Gift cards: tap each of the four. Meet the Team: page through the reviews.

## The home page's first screen, back as it was (December 22, latest)

Elijah on the first-screen card: "Keep it as it was". Both lines under the headline, the three buttons and their spacing are what they were at be8d432, on phones and laptops, with the exterior switch on or off. This replaces what sections 2 and 3 and the round-two table say about that screen. Two things stay: the social icons are off the phone top bar (part of the footer change), and the team line is not repeated by the photos.

## Elijah's answers on round two (December 22)

- **Approved as shown:** the text above the home packages, the home booking section, the footer and top bar (so the social icons stay off the phone top bar), Services, and the service area page.
- **Put back as it was:** the home page's first screen (above).
- **Not answered yet:** gift cards, Meet the Team, Contact.

Emmett's approval is still needed before any of it goes live.

## Newer answers on round two (December 22, latest)

- **Gift cards:** "Keep it as it was". The page is what it was at be8d432.
- **Meet the Team:** as it was (photo, badge, six reviews at a time), except the bottom: one main Book Now with "Ask a Question" as a link under it on phones, which Elijah kept.
- **Phone top bar, every page:** the four icons are back at the top right (Instagram, Facebook, Yelp, Google reviews). This replaces the earlier yes to taking them off. They look the same; each one's tap area now fills the bar's height and the space beside it. The shorter footer stays.

## Contact: "Yes, use it", and a person answers (December 22)

- The shorter phone form stays. Under it, on every screen size: "A real person on our team reads and answers every question. Your answer is not automated, and it's not AI." The words are `humanLine` in `config/contact-form.json`.
- The only automatic reply the site gives is the on-screen note after sending. It now says so: "This is an automatic receipt: we got your question. A real person will answer it, usually the same day."
- **Checked in the code:** the form only emails the question to us (Web3Forms). The site sends the customer no email about a question, and has no chat widget, bot or AI. The site's automatic emails are for bookings, unfinished bookings and gift cards.
- **Not visible from the code:** Web3Forms has an optional auto-reply set in its own dashboard. The missed-call text in GoHighLevel is separate from this form. Take the line out before any automatic or AI answering is turned on.
