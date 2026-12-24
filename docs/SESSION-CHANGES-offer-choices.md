# Session changes: one page with every offer (December 22)

- New page `lp-offers.html`: the three ad offers as choices, each button opens that offer's own booking form (`lp-*.html#book`, no script change). Built from `web/templates/offer-choices.html`, `config/ad-offers.json` and five answers from `faq.html`.
- noindex, not in the sitemap, linked from nowhere. Published only when an offer page is (an offer switched on, or a preview build); live, it shows only the offers that are on.
- Tests changed: an offer page may be named by `lp-offers.html`, and a "Book" link may go to an offer's own form.

To test: `PREVIEW_BUILD=1 npm run build`, open `lp-offers.html` at 375 px and desktop, press each button and check the form shows that offer's price.
