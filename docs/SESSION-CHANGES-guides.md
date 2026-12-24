# Session changes: how-to guides in the team app (branch `elijah-detailer-guides`)

Asked by Elijah (owner) on December 22. Local only until they approve it. Based on `elijah-one-site`.

- **37 guides**, from the kit check to the end of the day: every package and extra that can be booked, products and where not to use them, what to do when something comes up, a first week, and four for the owner. They replace the six short ones typed in `js/crew.js`.
- **One file, checked:** `config/detailer-guides.json`. Each step says where it came from. The build (`build:guides`) stops on a missing source, anything private, a package part no step covers, or a bookable extra with no guide.
- **Nothing guessed:** what isn't written down anywhere (products, mixing, waiting times, protective gear) says so in the guide and tells the detailer to ask.
- **In the app:** a Guides tab on phones, a side bar on tablets and computers (from 768 pixels wide, where the bottom tabs go away), search, and "How to do it" on every job with that job's own guides, for each vehicle.
- **Checklists** remember their ticks on that phone, by job and vehicle, and open at the next step.
- **No signal:** the words are saved with the app. Pictures are saved once seen (`team-pictures-1` in `admin-sw.js`).
- **"Ask the owner about this"** at the end of each guide sends the existing report, marked with the guide's name. Nothing new is stored.
- The stand-in data for trying the app now has a Full Interior + Steam with ozone, so those guides can be seen.
- Not changed: the server, the order of the day, payments.
