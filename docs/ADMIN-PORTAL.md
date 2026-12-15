# Team portal (`/admin`)

Branch `admin-portal`, December 15. The first piece of the admin panel in `docs/ROADMAP.md`: sign-in and the team list. Everything else (Today screen, bookings, detailer jobs, clock-in) is built behind this sign-in.

## How signing in works

1. **Google.** "Sign in with Google" (basic sign-in only: name and email, no Gmail or Calendar access, so the Google app needs no review). The server checks the token with Google and looks the address up on the approved list. Not on the list: turned away.
2. **A 6-digit code** from an authenticator app. Google Authenticator, Microsoft Authenticator, Duo Mobile, Authy and 1Password all work: they read the same standard QR code (TOTP, 6 digits, 30 seconds).
   - First sign-in: the page shows a QR code to scan, plus the key to type in by hand on the same phone. The first correct code turns it on.
   - Every sign-in after: Google, then the code.
3. A signed, HttpOnly cookie keeps them signed in for 30 days. Removing someone, or resetting their code, signs them out on their next request.

Five wrong codes in a row lock that person's code step for 15 minutes.

## Adding a person (the owner)

Team section: name, Gmail address, role (Detailer or Owner), **Add and send invite**. They get an email with the link and three steps (get an authenticator app, sign in with Google, scan the code). If the email can't go, the page says so and shows the link to send yourself. Each person's row has Resend invite (not set up yet), Reset code (lost phone) and Remove.

- **Owner:** the team list and every tool (gift card lookup for now).
- **Detailer:** their own page (a placeholder until My jobs and the guides are built).

The owner in `ADMIN_OWNER_EMAIL` is always on the list and can't be removed. If that owner loses their phone, another owner can reset the code; Google Authenticator and Microsoft Authenticator can back codes up to the person's account, and Duo Mobile has its own backup, so a new phone often keeps working.

## Setup (Netlify and Google Cloud, once)

1. **Google Cloud Console**, the project that already holds the Calendar service account: APIs & Services > Credentials > Create credentials > OAuth client ID > Web application.
   - Authorized JavaScript origins: `https://www.513autoclean.com`, `https://513autoclean.com`, and the Deploy Preview origin you test on (each preview has its own address; add the one you use).
   - No redirect URIs are needed (the button uses a popup).
   - OAuth consent screen: External, app name "513 Auto Clean", scopes left at the defaults (openid, email, profile). Publish it, or add each tester while it's in Testing.
2. **Netlify > Site configuration > Environment variables** (Functions scope):
   - `GOOGLE_CLIENT_ID`: the client ID from step 1.
   - `ADMIN_SESSION_SECRET`: 32+ random characters (`openssl rand -base64 48`). Changing it signs everyone out and clears everyone's authenticator setup (they set it up again).
   - `ADMIN_OWNER_EMAIL`: the owner's Gmail. Kept in Netlify, never in the repo (it's public).
   - `RESEND_API_KEY` and `RESEND_FROM` are already set for the gift cards; invites use them.
3. The approved list lives in Netlify Blobs (store `admin-team`), which Netlify provides to functions with no setup. Authenticator secrets in it are encrypted with a key derived from `ADMIN_SESSION_SECRET`.

Without the first three variables, `/api/admin` answers 503 and the page says the portal isn't switched on. Nothing else on the site changes.

## Files

- `admin.html`, `js/admin.js` (reuses the vendored `js/qrcode.js` and the gift tool's `.gca` styles), `.adm-*` in `styles.css`.
- `netlify/functions/admin.mjs` (one endpoint, an `action` per request) and `_admin.mjs` (codes, cookies, encryption, the Google check, the invite email).
- `/api/admin` in `netlify.toml`; Google's sign-in script added to the report-only security policy.
- Tests: `web/lib/admin-portal.test.ts` (RFC 6238 code values, forged and expired cookies, the full sign-in and invite flow, lockout, remove and reset).

## Not done yet

- The gift card lookup still asks for its own key. Moving it behind this sign-in is the next step, then the Today screen.
- Two owners adding people in the same second could overwrite each other's change (the list is one record). Fine for a team this size.
