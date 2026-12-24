# The lock on the owner's pages

Signing in to `/admin` (Google, then the authenticator code) opens the day's work. Books, Growth, changes to the team list and website tests, where customers' payments go, tax, paid hours, weeks before this one, the downloads and `/gift-admin` need a second unlock, which lasts 30 minutes.

## What it asks for

| When | Steps |
|---|---|
| First time | authenticator code, texted code, choose a password, add the phone |
| Every day | password, then the phone |
| A device it hasn't seen | password, texted code, then the phone |
| Forgot the password | authenticator code, texted code, the phone, new password |
| New phone | authenticator code, texted code, password, add the phone |

The phone step is a passkey. An iPhone checks with Face ID and an Android with the face or fingerprint it's set up with. On a computer the browser shows a code to scan with the phone, and Bluetooth has to be on for both. The computer's own sign-in and USB security keys are refused.

Open on purpose with only the sign-in, because they are the day's work: today's and this week's jobs and payments, changing a job's total or taking back a payment, answering a customer's time change, and the texts an owner starts.

A new phone takes the old one's place, so a lost phone stops working.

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

- Five wrong tries at any one step, then 15 minutes. Three texts in 15 minutes, ten a day. Codes and challenges work once.
- A new password or phone shuts every other open device.
- The password is kept only as a scrypt hash. No face or fingerprint is ever sent to the site.
- A refusal is a 403, never a 401: the page reads a 401 as signed out.
- A new owner-only action that shows money, people or exports needs `mustUnlock` (`_lock.mjs`).

## Files

`netlify/functions/lock.mjs`, `_lock.mjs`, `js/lock.js`, `@simplewebauthn/server`. Tests: `web/lib/owner-lock.test.ts`. The demo (`tools/crew-demo`) shows both codes at `/codes`.
