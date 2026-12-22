# GoHighLevel setup: the 15-minute part

**Who:** someone logged in to the 513 Auto Clean sub-account (Elijah's login, or Imperion), plus someone with Netlify access.

**What it does:** it gives the website permission to send each booking into GoHighLevel. Nothing changes on the live site until the feed is built and merged. The website keeps writing to Google Calendar exactly as today; GoHighLevel runs alongside it.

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
4. **Third variable, the switch, last of all:** `GHL_FEED` = `on`. Deploy Previews first; Production only after a preview test and the check in "Before it goes on". Any other value, or none, is off.
5. Close the GoHighLevel token window.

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

Optional: two opportunity custom fields, text, with the keys `booking_key` and `detailer`. The feed fills them in once they exist.

## 5. How the feed works (built December 21, `netlify/functions/_ghl.mjs`)

For each job the website has just put on the calendar, after both booking emails have gone:
1. **Contact:** created, or matched by phone or email and updated: name, phone, email, address.
2. **The customer's two answers, as tags:** `ok service texts` and `ok marketing`. The latest booking wins: an unticked box takes the tag off. The feed never changes do-not-disturb, so a STOP stays.
3. **Opportunity** in "Website bookings" at **Booked**: the job's title, the total, the date.

- **It never sends a message.** Workflows in GHL do, only to contacts with the right tag.
- **Not covered:** jobs typed onto the calendar by hand, requests without a time, cancellations and moves. Those are changed in GHL by hand.
- **If GHL is down or a name was changed,** the booking is untouched and Elijah gets one email, "CHECK GOHIGHLEVEL". Nothing retries it. It adds at most 4 seconds to the reply.
- **Log lines:** `[ghl] {"action":"fed"|"failed","key":...}`, no customer details.

## Before it goes on

- **Privacy policy, section 4** says opt-in data and consent "will not be shared with any third parties". The feed gives the two answers to GHL, our texting provider. Elijah and Imperion settle that sentence first.
- **The new consent boxes** go live only once Imperion says a wording change won't upset the number's verification.
- Test on a preview: one booking, one contact, one opportunity; then delete all three and the event.
