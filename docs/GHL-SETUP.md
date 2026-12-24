# GoHighLevel setup: the 15-minute part

**Who:** someone logged in to the 513 Auto Clean sub-account (Elijah's login, or Imperion), plus someone with Netlify access.

**What it does:** it gives the website permission to send each booking into GoHighLevel. Nothing is sent until the switch in step 3 is on. The website keeps writing to Google Calendar exactly as today; GoHighLevel runs alongside it.

**Rules:**
- The token goes straight from GoHighLevel into Netlify. Never paste it into chat, email or a document.
- GoHighLevel shows the token **once**. If it's lost, delete the integration and make a new one.

## 1. Make the Private Integration (5 minutes)

1. In GoHighLevel, open the **513 Auto Clean** sub-account (not the agency view).
2. Go to **Settings → Private Integrations → Create new integration**.
   - **If "Private Integrations" isn't in Settings:** Imperion has to switch it on at the agency level. Ask them, and skip to step 3 meanwhile.
3. **Name:** `513autoclean.com website`. **Description:** `Website bookings into contacts and the bookings pipeline`.
4. **Tick these permissions (scopes)**, and nothing else:
   - **Contacts:** View Contacts, Edit Contacts
   - **Opportunities:** View Opportunities, Edit Opportunities

   That is all the feed uses. It sends no messages and reads no calendars, so leave Conversations and Calendars off.
5. Click **Create**. **Leave the window open with the token showing** and go straight to step 3 below.

## 2. Copy the Location ID (1 minute)

In the same sub-account, open **Settings → Business Profile**. The **Location ID** is near the top, with a copy button.
It's also the code in the address bar after `/location/`, for example `app.gohighlevel.com/v2/location/`**`AbC123xyz`**`/dashboard`.

The Location ID isn't secret; it's fine to send it in chat.

## 3. Put both into Netlify (4 minutes)

1. Netlify → site **513-auto-clean** → **Site configuration → Environment variables → Add a variable → Add a single variable**.
2. **First variable:**
   - **Key:** `GHL_PRIVATE_TOKEN`
   - **Value:** paste the token.
   - Tick **"Contains secret values"**.
   - **Scopes:** Functions. **Deploy contexts:** all (Production and Deploy Previews), so the feed can be tested on a preview before it goes live. (It stays off until step 3's third variable.)
   - **Create variable.**
3. **Second variable:**
   - **Key:** `GHL_LOCATION_ID`
   - **Value:** the Location ID.
   - **Scopes:** All. **Deploy contexts:** all.
   - **Create variable.**
4. **Third variable, the switch, last of all:** `GHL_FEED`. Deploy Previews: `test`. Production: nothing, until the test is done and "Before it goes on" is settled.
   - `test`: only people on the test list are sent. Everyone else is left alone and not written down.
   - `on`: everyone.
   - Anything else, or none: off.
5. **Fourth variable, the test list:** `GHL_TEST_ALLOW` = your own phone and email, with a comma between. A booking counts only if **every** phone and email on it is on the list. Empty means nobody.
6. Close the GoHighLevel token window.

Nothing redeploys and nothing on the site changes from this.

## 4. Make the bookings pipeline (4 minutes)

In GoHighLevel: **Opportunities → Pipelines → Create new pipeline**.
- **Name:** `Website bookings`
- **Stages, in this order:**
  1. Booked
  2. Confirmed
  3. In Progress
  4. Completed
  5. Paid
  6. Cancelled
- These are Elijah's statuses (November 13). Completed and Paid are separate, because a finished job may not be paid yet. Only **Paid** counts as revenue.
- Save.

The website finds the pipeline and its stages by name. No IDs need copying.

Then, in **Settings → Business Profile**, turn on **Allow duplicate opportunities** (without it, a repeat customer's second job is refused and Elijah gets an email).

Custom fields the feed fills in once they exist. Job card: `booking_key`, `detailer`, `calendar_event_id`, `job_start_time` (date and time), `job_day_text`, `arrival_text`, `package`, `day_before_kind`, `vehicle_count`, `booking_state`. Person: `consent_source`, `consent_date`, `asked_for`.

## 5. How the feed works (`_ghl.mjs`, everything automatic since December 24)

Nobody types a contact, a card or a tag. Which workflow starts from what: `NO-TAGS-MAP.md` in the handoff folder, `systems/ghl-dec22`.

| What happens | What GoHighLevel gets |
|---|---|
| A booking | The contact, the two answers as tags, a card at **Booked**. Their card in Leads moves to Booked. |
| A quote form, or a booking form with no time | The contact, what they asked, the tag `quote request` (`lead.mjs`) |
| Someone types their name and a phone or email, then leaves | The contact and the tag `unfinished booking` |
| The owner taps **Confirm** in the team app | The card moves to Confirmed |
| The owner says yes to a new time | New time on the card, back to Booked, 90 seconds later Confirmed |
| A job is moved on Google Calendar by hand | The same, and the customer is told nothing |
| A job is deleted from Google Calendar | The card moves to Cancelled. More than 3 gone at once is held, because that is probably a mistake |
| Taps in the team app | `docs/DETAILER-APP.md`, GoHighLevel |

- **The two yeses** are passed on exactly as ticked. On the booking form the latest answer wins both ways. On a quote form the boxes are optional, so a tick adds and an empty box takes nothing away. A late retry never undoes a newer answer. The feed never touches do-not-disturb, so a STOP stays.
- **It never sends a message.** Workflows in GoHighLevel do, to people with the right tag.
- **Nothing is made twice.** Every booking has one note in the store `ghl-feed`. A try whose answer was lost looks for the card by its booking key before making another.
- **If GoHighLevel is down,** the booking is untouched. `ghl-sync.mjs` tries again every 5 minutes, further apart each time, for 3 days. After an hour the owner gets one email. Too many requests (429) stops the whole run. It adds at most 4 seconds to a booking's reply.
- **On a Deploy Preview** schedules don't run, so the open team app does it: once a minute while someone looks at Business or My day.
- **Kept:** name, phone, email and time until 14 days after the job; a request for 30 days.
- **Old customers are never brought in.** Jobs typed onto the calendar by hand get no card.
- **The API** is called with `Version: v3`. v4 is newer and handles `locationId` differently; change both together.

### Not known until the first real test
- That a date and time sent as `2027-01-09T14:00:00.000Z` lands in **Job start time** correctly. GoHighLevel's docs don't say. Check the first card.

## Before it goes on

- **Privacy policy, section 4** says opt-in data and consent "will not be shared with any third parties". The feed gives the two answers to GHL, our texting provider. Elijah and Imperion settle that sentence first.
- **The new consent boxes** go live only once Imperion says a wording change won't upset the number's verification.
- Test on a preview: `TEST-BY-DOING.md` in the handoff folder, `systems/ghl-dec22`.
