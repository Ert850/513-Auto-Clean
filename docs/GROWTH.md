# The owner's Growth page

`/admin` > Growth. The change log (searchable), work by month, and Claude's Top 5 lists and answers. Owner only, behind the second lock (`OWNER-LOCK.md`), `noindex`, `no-store`.

## Where it reads from

Everything is read when the page opens. Each source works or is off by itself, and the page says which and why.

| Source | Needs |
|---|---|
| Books by month | Books (`BOOKS.md`) |
| Job calendars | already connected |
| Change log, decisions and facts | `GROWTH_SHEET_ID`, and the sheet shared with the service account as **Editor** |
| Leads | the GoHighLevel token |
| Website visits | `GA4_PROPERTY_ID`, the Analytics Data API, the service account as Viewer |
| Google search | `SEARCH_CONSOLE_SITE`, the Search Console API, the service account as a user |
| Website tests, Google reviews | already connected |
| Business stage guides | nothing: `_stageguide.mjs`, in our own words, with where each point came from |
| Done less than before | the books, bookings, leads and change log above |
| Claude | `ANTHROPIC_API_KEY`, with a monthly limit set in the Claude Console |

The service account is `BOOKS_SERVICE_ACCOUNT_JSON`. The accounting sheet stays shared as Viewer.

## The sheet

Two tabs, with these exact top rows:

- `Change log`: id, date, area, status, title, what, why, after, by
- `Decisions and facts`: id, date, area, title, what, why

"Why" is the owner's reason or stays empty. No customer names. The page can add and change entries in the first tab; the second is edited in the sheet.

## What is kept and what is sent

- This page stores nothing. Leave it and the answers are gone. (Books keeps its own private copy of its rows, as before.)
- Claude gets totals and counts, plus the log's, search terms' and question's own words. In those, emails, phone numbers and street addresses are blanked, and so are the full names of customers on the calendar in the last 120 days. If the calendar can't be read, nothing anyone typed is sent and a question has to wait. A first name alone, or an older customer's name, would go through: keep names out of the log and questions.
- Anthropic can keep a request for up to 30 days. The model used requires that.

## More than trends in the numbers

Owner request, December 24. Every list looks three ways:

- **This business's own facts.**
- **What a business at this stage usually needs**, from Alex Hormozi's free scaling roadmap and the SBA. Claude works out the stage from the helpers, jobs and sales. It's general advice, and a point that stands only on it says "General advice for this stage". Reread the guides before changing `_stageguide.mjs`; never add to it from memory.
- **What went with better months and has faded.** `fadedFacts` compares each kind of regular spending, jobs, work, lead source and ended change with before. It looks for a drop, never for a name, so nothing is named in the code.

"What this stage needs" and "What we stopped doing" are lists of their own too.

## What is believed

- Every fact sent has a number. A point that names no fact we sent is thrown away, so a list can have fewer than five.
- Cost, revenue and leads are estimates, shown with how they were made. A gain above a normal month gets a warning.
- An answer that was refused, cut short or broken shows an error, never half an answer.
- `fallbacks: "default"` is on: if the main model declines, another Claude model answers.
- A run costs a few cents, shown under the answer.

## Files

`netlify/functions/growth.mjs` (sources, Claude), `_growth.mjs` (facts, prompt, checks), `js/growth.js`. Tests: `web/lib/growth.test.ts`. The model and effort are at the top of `growth.mjs`; the function has 60 seconds in all.
