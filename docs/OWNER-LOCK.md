# The lock on the owner's pages

Signing in to `/admin` (Google, then the authenticator code) opens the day's work. Books, Growth, changes to the team list and website tests, where customers' payments go, tax, paid hours, weeks before this one, the downloads, and cancelling or resending a gift card need a second unlock, which lasts 30 minutes.

## What it asks for

| When | Steps |
|---|---|
| First time | authenticator code, texted code, choose a password, add the phone |
| Every time after that | authenticator code, texted code, password, the phone |
| Forgot the password | authenticator code, texted code, the phone, new password |
| New phone | authenticator code, texted code, password, add the phone |

The phone step is a passkey. An iPhone checks with Face ID and an Android with the face or fingerprint it's set up with. On a computer the browser shows a code to scan with the phone, and Bluetooth has to be on for both. The computer's own sign-in and USB security keys are refused.

Open on purpose with only the sign-in, because they are the day's work: today's and this week's jobs and payments, changing a job's total or taking back a payment, answering a customer's time change, and the texts an owner starts.

A new phone takes the old one's place, so a lost phone stops working.

## The quick check before the day's work

Owner decision, December 24: the clock, jobs, payments and gift cards take only a face check, and it has to be fast. It's for everyone on the team.

- One look opens them for 12 hours. The phone starts it by itself after the first tap of the day.
- The first time, or on a computer, or when a face check won't work: a new authenticator code. On a phone it then offers to save the face check.
- Looking at the day, the week and the guides takes no check.
- With no signal, or before the check, a tap is kept on the phone with the time it was made and sent afterwards. Nobody loses clock time to it.
- It never opens an owner's page, and a phone saved this way is refused by the full lock. An owner who just did the full unlock isn't asked again.
- Adding a phone replaces the last one. For a lost phone, an owner taps Reset code, which ends its sign-in, its check and its face check.

**Gift cards.** Scanning a card's code with the phone's camera, signed in, opens the app with the code filled in and the balance checked, on the job being worked on. An owner can pick any unpaid job today, or look the card up at `/gift-admin`.

## What it can't promise

- The phone says "the owner was checked", not how. If a face check fails, a phone can fall back to a fingerprint or the phone's passcode, and the site can't tell.
- A texted code goes through GoHighLevel, so anyone with access to that account can read it there. That's why it is never enough by itself.

## Turning it on

Nothing changes until the first one is set (Netlify, Functions scope).

1. `ADMIN_PHONES`: `owner@example.com=5135550100`, more owners after a comma. An owner who isn't listed can't open these pages.
2. The GoHighLevel private token needs the "Edit conversation messages" permission (`conversations/message.write`), and the owner has to be a contact there with that number.

Growth stays shut until the lock is on. Books works as before without it.

**Locked out of everything** (phone lost, password forgotten): another owner taps Reset code. With only one owner, take `ADMIN_PHONES` out in Netlify, or delete the `lock/...` record in the `admin-team` Blobs store.

## Rules

- Five wrong tries at any one step, then 15 minutes. Three texts in 15 minutes, twenty a day. Codes and challenges work once.
- A new password or phone shuts every other open device.
- The password is kept only as a scrypt hash. No face or fingerprint is ever sent to the site.
- A refusal is a 403, never a 401: the page reads a 401 as signed out.
- A new action in `crew.mjs` takes the quick check unless it's added to `LOOKING`.
- A new owner-only action that shows money, people or exports needs `mustUnlock` (`_lock.mjs`).

## Files

`netlify/functions/lock.mjs`, `_lock.mjs`, `js/lock.js`, `@simplewebauthn/server`. Tests: `web/lib/owner-lock.test.ts`. The demo (`tools/crew-demo`) shows both codes at `/codes`.
