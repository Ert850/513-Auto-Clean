# The how-to guides in the team app

Every guide lives in `config/detailer-guides.json`. `web/scripts/guides.mjs` checks it and `web/scripts/render-guides.mjs` writes `js/guides.js`, which the app loads. Never edit `js/guides.js`.

After a change: `cd web && npm run build:guides && npm run build:stamp`. A full build does both.

**This repo is public, and so is `js/guides.js`: anyone can open it, signed in or not.** No phone numbers, addresses, prices, pay, codes, names or customers. "Owner only" guides are hidden from detailers in the app. They aren't secret.

## Changing a step

- `text`: what to do, in one or two short sentences. `**bold**` works.
- `src`: where it comes from, a key in `sources`. The app doesn't show it. Anything about a product, a machine, a temperature or a waiting time needs the owner, the catalog, the Terms, the maker's own page or an official one (EPA, OSHA). `plain` (everyday good practice) won't pass.
- One of these if it isn't a step to tick: `warn` (amber), `note` (a fact), or `gap` with `"src": "gap"` (not known yet, ask).
- `photo`: `{ "file": "guide-<name>.webp", "alt": "..." }`, in `images/`, with no GPS. `video`: `{ "url": "<YouTube link>", "title": "..." }`.
- `act`: a button that opens a report, like `["report", "damage", "Report damage"]`.
- `shot`: a picture or clip we still want. Only for us.
- `covers`: the catalog parts this step does. A package's guide has to cover all of them.

When you've read a guide and it's right, set `checked` to today. The build lists guides not checked in six months.

A section can be `{ "part": "blowout" }` to share the same steps between guides. Change it once in `parts`.

## A new package or extra

The build stops until it has a guide: add its id to a guide's `for`. An extra also needs `jobWords`, the words that find it on a job's `+` line.

## How it behaves

- A job shows the guides for its package and extras, for each vehicle, plus Arriving before it starts and Finishing after.
- Ticks stay on that phone. They belong to the job and vehicle. With no job they start fresh each day, except guides with `"keeps": "always"`. They're a memory aid, not a record: nobody else sees them.
- Changing a step's words gives it a new tick.
- Every guide's words are saved with the app, so all of them open with no signal. Pictures are saved the first time they're seen.
- "Ask the owner about this" sends a normal report (`other`), marked with the guide's name. It waits for signal like everything else.
