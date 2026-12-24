# Session changes: GoHighLevel without typing (branch `elijah-ghl-auto`, December 24)

On top of `elijah-crew-paypal` (bdbd5f8). Local only: not pushed, not merged, off until `GHL_FEED` is set.

## Changed

- **`_ghl.mjs`:** one client, the test list, and a kept note for every booking and request, tried again until it works. How it behaves: `docs/GHL-SETUP.md`, section 5.
- **New:** `lead.mjs` (`/api/lead`), `ghl-sync.mjs` (every 5 minutes), `_ownertexts.mjs`.
- **`GHL_FEED` now also switches the team app's side.** Before, a token and location were enough.
- **`send-confirmation.mjs`, `cart-capture.mjs`, `script.js`:** a booking, a request with no time, an unfinished booking and a quote form each reach GoHighLevel. The Web3Forms email is unchanged.
- **Team app:** Confirm, quotes, offers and past customer for the owner. "We didn't make it" is a new reason. Reasons now say what the customer hears.
- The page stamps (`?v=`) for `script.js`, `team.css` and `js/crew.js` are not committed, to keep the merge with the tips and tax branch clean. The build writes them.

## On the combined branch `elijah-test-all`

This, the tips and tax branch and the town pages together, for one private test site.

- **"We didn't make it" no longer texts by itself.** The tap leaves the owner a row under Customers waiting. The text goes when the owner taps Send, once; the tag is added only then, so workflow 09 is unchanged.
- **A test copy of the site can't reach real customers by a wrong setting** (`_store.mjs` `siteEnv`, any `--513-auto-clean.netlify.app` address): a live Stripe or PayPal key counts as no key, `GHL_FEED` = `on` counts as `test`, and a booking is only written to a calendar with the word TEST in its name. The live domain is not affected.

## Tests

`web/lib/ghl-auto.test.ts`, and additions in `crew.test.ts` and `booking-change.test.ts`, against a pretend GoHighLevel: duplicates, outages, lost answers, retries, events out of order, both yeses, the test list. `node tools/crew-demo/server.mjs` shows the new screens.

## Known limits

- Never tried against the real GoHighLevel. First thing to check: Job start time on the first card.
- The website has no cancel for customers.
- A yes to a new time emails the customer, and texts them too if they said yes to texts.
- Privacy policy, section 4, still has to be settled before `GHL_FEED` is `on`.
