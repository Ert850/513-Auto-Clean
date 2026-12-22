# Ad offer pages: December 21, 2026 (branch `elijah-ad-offers`)

Three draft booking pages for paid ads. Each sells one service. All three are **off** in `config/ad-offers.json`.

| Page | Package booked | Price |
|---|---|---|
| `/lp-standard-interior` | Basic Interior, called "Standard Interior" here | the package's normal price |
| `/lp-full-interior` | Full Interior | the offer price, usual price struck through |
| `/lp-full-interior-steam` | Full Interior with Steam | the offer price, usual price struck through |

## What the customer does

Book now, then contact, address, time, review, Confirm. It is the site's own booking form (`js/funnel.js`) opened at its checkout, with the service set by the page (`<html data-offer>`). It asks one thing about the vehicle, whether it has a third row. No service, package, extras, garage, promo code or second vehicle questions. It is one page: the next part opens when the last one is filled in, with no Continue. One required terms tick, on the review, with the choices folded inside its box.

## Owner decision, December 21

- One price for every size of vehicle. Changed December 22: the price is for a standard size vehicle, and a third row adds to it (below).
- The calendar always holds the time the **largest** size needs (`extraMin`, from the catalog), so a big vehicle can't run into the next job.
- Sales tax, travel past the free minutes, and the early and late fees are still added. The review shows the full total before Confirm.

## Fixes after the first review, December 21

- Photos are now pairs Elijah approved, right under the Book now card: back-seat-toys, audi-seat, infiniti-floor (a Basic Interior job, like the package that page sells). Captions are the gallery's without the package name ("Back seat", "Back floor"), so none names a service the page doesn't sell. The gallery itself is unchanged.
- After a short-notice request the form says "Request sent" and "not confirmed until we reply" everywhere, and the receipt says "Service", not "Vehicle". Offer pages only.

## Owner answers, December 22

- **No rush fee on an offer.** `rushWindow()` answers 0 days for one, and the server only says "offer" for one that is on. Early and late starts still add their fee. Every other booking pays the rush fee as before.
- **Full Interior's checklist** is in his plainer words, on that page only (`words` in `config/ad-offers.json`). The steam page says "Scrub upholstery" too (his later answer the same day).
- **Consent.** One required tick for the terms and privacy policy. It opens three separate, optional, unticked boxes: texts about this booking (`sms`), marketing texts and offers (`marketing`), photos and video (`media`). A box left alone is recorded as a no. (Reworked later that day, below.)

## Owner answers, later on December 22

- **One page is the layout.** The steps and the `?layout=one` switch are gone from ad pages. The normal form keeps its steps.
- **Times.** The main booking's picker (`paintPicker`, `docs/SESSION-CHANGES-time-picker.md`): a day, then Morning, Afternoon or Evening, with clock times behind "See more times". The ad page's own list of days and hours (`paintDays`) is gone.
- **Terms.** One box: the tick, one line saying what it covers, and "See more details", which opens the three choices. The cancellation fee line is gone from this box (the normal form still has it).
- **Photos under the terms tick, texts on their own (approved December 22).** `termsCoverPhotos` in `config/ad-offers.json`, on. The photo box starts ticked under "See more details"; booking texts and marketing texts start unticked. Terms section 10 is written from the same switch, and the build stops if they disagree.
- **Remembered picks.** A size picked on the site answers the third row question. The ad's service is what the site's booking opens with later, at the site's own price.
- **Third row.** The first question is "Does it have a third row?". Yes adds the price list's Large extra (`THIRD_ROW_SIZE`, a stand-in until Elijah names an amount) and the total changes at once. The browser sends `cart.thirdRow`; the server refuses an offer without an answer (`offer_third_row`), sets the size itself and ignores any other size sent. The calendar entry says yes or no.
- **The pages.** "Same price for any standard size vehicle." Under Book now, one line: "Tax and travel fee added. Friday to Sunday adds $20." (the amount is `weekendFeeDollars` in `config/scheduling.json`; the larger of it and an early or late fee is charged, never both). An early or late fee shows on its time and in the total before Confirm. The steam page adds "Light stain extraction" and its own not-included stain line (`notIncluded` in `config/ad-offers.json`). Order: Standard Interior, Full Interior, Full Interior + Steam.
- **A call.** "Not sure? Call us" is at the top of every step, and X opens "Not sure? Give us a call" with Call us, Keep booking and Close. The number comes from `config/business.json`. Close keeps what they typed until they leave the page.
- **Contact details are sent only when they leave.** The immediate "Booking started" email is gone. Closing the form or the page still sends what they typed, even if they only finished the contact part.
- "Nothing is charged either way" is gone from the ad pages' short-notice line.

Before switching an offer on, the legal pages need wording they don't have (not changed here):

- Privacy: when someone leaves without finishing we may call as well as send the one email.
- Terms, sections 10 and 11, and privacy: agreeing covers photos on ad pages; texts are their own boxes.
- Terms, section 11: the text program describes quote and appointment texts only, not marketing texts.
- Terms, section 3: the early and late start fee, and what an ad price covers (one standard size vehicle; a third row costs more).

## How the price is kept

- The browser sends the offer's id, never a price. `validateWire` (`web/lib/pricing/wire.ts`) refuses an offer that is off or unknown (`offer_unavailable`), or a cart that isn't one vehicle with exactly that package and nothing else (`offer_mismatch`). `priceFromWire` checks again.
- Promo codes don't stack with an offer.
- A refused offer books nothing: the form says so and links to `/book` at the usual price.
- An unfinished-booking email links back to the offer page while the offer is on, otherwise to `/book`.

## Drafts and going live

- The pages are generated by `web/scripts/render-offers.mjs` from `web/templates/offer.html`. Don't edit the `lp-` files by hand.
- An offer that is off is left out of a production build, so its address is a 404. Preview builds include the page, but Confirm is refused.
- To switch one on: `"active": true` in `config/ad-offers.json`, then deploy. To end it: `false`, then deploy.
- noindex, not in the sitemap, not linked from any page.

## What to test

- `web/lib/ad-offers.test.ts` and "an ad page's one offer" in `web/lib/funnel.smoke.test.mjs`.
- On a phone, 375 wide: each page, then the form through to the review. No sideways scroll.
- A normal booking from `/book` still asks everything it did and costs the same.
- The first live booking after switching an offer on: the calendar entry, the owner's email and the customer's email show the offer price.

## Steam and ozone wording fixes (December 22)

- **Elijah: "Use the fixes".** The same swaps as `elijah-dec21-booking`, in the catalog, the Full Interior ad page, the stain and odor draft, the price list and the reply templates: "sanitized" is "steam cleaned", "kills bacteria on contact" is "kills many of the bacteria it reaches", "dries in minutes" is "most surfaces dry quickly", and the ozone text claims less. The steam ad page never had these phrases, so its words are the same.
- **Airing out:** Elijah confirmed the team does it "every time", so "aired out afterwards" stays and the ozone text adds "Nobody is in the car while the ozone runs, and we air it out before you get back in."
- **Not here:** the terms note for section 7. It is on `elijah-dec21-booking`, whose session log lists what to keep from each branch when the terms are merged.
- **To test:** each ad page and Services at 375.
