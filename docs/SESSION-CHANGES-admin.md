# Session changes: team portal (branch `admin-portal`, December 15)

## Added
- `/admin` team portal: Google sign-in plus a 6-digit authenticator code, approved list with roles (owner, detailer), owner adds a person with name, Gmail and role and an invite email goes out. Details and setup: `docs/ADMIN-PORTAL.md`.
- `@netlify/blobs` dependency (root `package.json`) for the approved list.
- Google's sign-in script (`accounts.google.com/gsi/`) added to the report-only Content-Security-Policy.

## What to test (Deploy Preview, after the Netlify variables are set)
1. Open `/admin` as the owner: Sign in with Google, scan the QR code, type the code. You land on Tools and Team.
2. Add a test Gmail as Detailer. Check the invite email arrives with the link.
3. Sign in as that person in a private window: QR setup, then the "Coming next" page, no Team section.
4. As owner: Reset code on them (they set up again), then Remove (they're signed out on their next click).
5. Type five wrong codes: the sixth try says wait 15 minutes.
6. Nothing else on the site changed: booking form, gift cards, pages.

## Bugs fixed while building
- The step wrappers were `<section>`s and picked up the site-wide section padding (40 to 72 px gaps); they're `div`s (same lesson as the booking form's time picker).
