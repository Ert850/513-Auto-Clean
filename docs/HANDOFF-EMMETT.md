# Handoff to Emmett: the one site (PR #23, December 22, 2026)

**Older note. Use [HANDOVER-EMMETT.md](HANDOVER-EMMETT.md).**

Everything Elijah asked for is in one draft, `elijah-one-site`. Nothing is live. What changed: [SESSION-CHANGES-one-site.md](SESSION-CHANGES-one-site.md).

**A question for Elijah?** Comment on PR #23 and start it with **For Elijah:**. One question per comment, with a screenshot if it's about how something looks. Please leave out customer names: this repo is public.

## Done
- One design on every page. A short menu. "Get a quote" next to Book Now.
- 38 approved before and afters, and a package comparison with checks and X's.
- A $100 minimum on any booking, checked by the form and the server.
- Booking: two times first on each day, a short last step, "How did you hear about us?" required, no cancellation fee.
- Exterior is hidden until spring (`config/season.json`). Paint correction, coatings and scratch work are hidden until Elijah says they're ready.
- New pages: interior, stains and odor, glass water spots, exterior, headlights, company vehicles, West Price Hill, Indian Hill and Madeira.
- Team app, team admin, gift cards, sales tax by county, follow-up emails, website tests.
- Tests: 1,274 pass. One fails on Windows only (backslashes in a file path, `seo-audit.test.ts`).

## You decide
1. **Is PR #23 the one to review?** It holds 18, 20, 21 and 22. If you agree, those four can be closed.
2. **Terms and privacy.** Both changed: no fee to cancel or move, we may choose not to serve someone again, and one line about anonymous counts.
3. **Which draft pages go live.** Each is `"status": "draft"` in `config/services/` or `config/locations/`. A draft shows on the preview only.
4. **Page titles, search data and redirects** for the new pages (docs/SEO-COMPLIANCE.md).
5. **When it goes live, and how to go back** if something breaks.

## Before it can go live
| What | Who | Where |
|---|---|---|
| Google sign-in for `/admin` and `/team` | Elijah, with help | ADMIN-PORTAL.md |
| A build hook, `GIFT_REBUILD_HOOK`, so website tests can start | Elijah or you, in Netlify | AB-TESTING.md |
| One full test booking on the preview, then delete its calendar event | Tell Elijah first | TEST-SITE-SETUP.md |
| Leave `TEST_SITE_PASSWORD` empty for Production, or the live site locks | Whoever publishes | TEST-SITE-SETUP.md |

**Off on purpose, each needs its own yes from Elijah:** ad offers (`config/ad-offers.json`), customer sign-in (`config/signin.json`), and paying in full online.

## Still coming from Elijah
- Their own words for the common questions.
- Photos of a glass job.
- Newer job photos, and an hourly rate for the company vehicles page.
- Videos for the service pages.

## Suggestions
- Keep the automatic website tests off for the first week, so a drop in bookings has one cause.
- After it goes live, book once on a phone and once on a computer, and check that both calendar events and emails arrive.
