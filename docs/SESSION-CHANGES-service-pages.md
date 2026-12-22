# Session changes: service pages (branch `elijah-service-pages`, December 22)

Asked for by Elijah: each service card opens its own page, and Book on that page starts with that job.

## Added
- Draft pages: `/exterior-car-detailing-cincinnati` and `/headlight-restoration-cincinnati` (`config/services/`). Interior and stains already existed as drafts.
- A Book link can carry an extra: `data-book-addon="stain"`, or `/book?addon=stain`. The booking starts on that side with the extra chosen at its first level; the package is still theirs to pick.
- `hero.image` for a service page with no before/after yet.

## Changed
- Home page cards open the service pages (`config/home-services.json` `linkTo: "page"`). A page still in draft isn't on the live site, so there its card starts the booking instead. Publishing the page switches the card.
- Every Book link on a service page carries that page's service, the header, menu and bottom bar too.
- The Camry trunk pair is also tagged `stain` (dried spill), so the stains page has a before/after.
- The booking total stays hidden until a package is chosen.

## Before publishing (each page's `status`)
- Two before/after pairs of that service: stains has 1, headlights 1, exterior 0. Interior has enough.
- Elijah reads the words; Emmett approves.
