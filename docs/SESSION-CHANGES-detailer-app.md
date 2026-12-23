# Session changes: team app (branch `elijah-detailer-app`, December 22)

## Added
- The detailer and owner screens behind the `/admin` sign-in. How it works, settings and files: `docs/DETAILER-APP.md`.
- `/api/crew`, and `crew-sync` every 10 minutes (does nothing until GoHighLevel or Drive is set).
- A gift card can pay for a job from the app.
- `tools/crew-demo`: the whole app on a computer with made-up data. Not published.

## Changed
- `/gift-admin` opens for an owner signed in to the team app, with no key. `GIFT_ADMIN_KEY` still works while it's set.
- `.adm-*` styles removed from `styles.css`; the app has its own `team.css`.

## What to test (Deploy Preview, once the settings are in)
1. Sign in as owner. Settings > Getting paid: Venmo name and review link.
2. Add a test Gmail as a detailer and pick their calendar. Sign in as them on a phone.
3. A test booking today: clock in, start, before photo, finish up, card code (Stripe test mode), complete, clock out.
4. Airplane mode in the middle: keep tapping, turn it off, check the owner's Week shows the right times.
5. Try to clock out with a job open, and to start a second job: both refused.
6. `/gift-admin` as the owner: no key asked.
7. Booking, gift card and home pages: unchanged.
