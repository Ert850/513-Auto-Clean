# Gift cards: how to look one up and take a detail off it

For Elijah. November 28, 2026.

## Getting in

- **The page:** `513autoclean.com/gift-admin`. It isn't linked from anywhere on the site and search engines don't list it. Bookmark it on your phone.
- **Signed in to the team app as an owner?** There's no key to type: Settings > Gift cards opens the page.
- **Your key (without the team app):** the gift card admin key in the password manager entry Emmett shares with you. It isn't in any email or text. Let your phone's password manager fill the "Your key" box.
- **Keep the key private.** Anyone with it can take money off any card. If you think someone else has it, tell Emmett: he makes a new one, and the old one stops working.

## Looking up a card

**Fastest:** scan the QR code on the customer's card with your phone's camera. The page opens with the code filled in. If your password manager fills the key, the card shows by itself. If it doesn't, enter the key and tap **Look up**.

**By hand:** type the code printed on the card (`513-XXXX-XXXX-XXXX`) and tap **Look up**.

**Card lost?** Find the payment in Stripe by the buyer's email. Paste its payment id (it starts with `pi_`) into the code box.

The card shows:
- what's left on it;
- its status: Active, Used in full, Cancelled, On hold (payment disputed) or Expired;
- the date it's good through;
- who it's for and who it's from;
- when it was bought, and whether it was bought on sale;
- a history of everything done to it.

## Taking a detail off the card

1. Enter the **amount after tax** that the card pays. If the detail costs more than what's left, enter what's left and collect the rest another way.
2. Add a note if you like (the customer's name and the date of the detail). It goes into the card's history.
3. Tap **Take it off the card**. The button changes to "Tap again to take $X off". Tap it again.
4. The page shows "$X taken off. $Y left."

A double tap or a bad connection never takes the amount off twice. If the page says "Already done: nothing was changed twice", the first tap went through.

## Other buttons (each needs a second tap to confirm)

- **Resend to the buyer** or **Resend to the person it's for:** emails the card again. Use it when someone lost the email.
- **Cancel the card:** stops it working for good. Refunds are done in Stripe, not here (see below).

## Refunds and disputes (in Stripe, nothing to do on this page)

- **A full refund in Stripe** cancels the card by itself.
- **A partial refund** doesn't change the card. You get an email so you can take that amount off here.
- **A disputed payment** puts the card on hold until the dispute closes. If you win, the card works again. If you lose, it's cancelled.
- The site's terms set how long an unused card can be refunded.

## If the page says...

| Message | What to do |
|---|---|
| That key isn't right. | Fill the key again from the password manager. Watch for a space at the end. |
| No card with that code. | Check the code. A card bought in the last minute can take a minute to show up. |
| That doesn't look like a card code... | It's 513 and twelve letters or numbers, or a Stripe id starting with `pi_`. |
| That's more than is left on the card. | Take off what's left; collect the rest another way. |
| This card is used, cancelled or on hold. | Nothing can come off it. Check its history for why. |
| This card is past its date... | It expired. The date is printed on the card. |
| Too many tries. Wait a minute. | The page allows a limited number of tries a minute, to stop guessing. Wait a minute and try again. |
| No connection. Try again. | Your phone lost signal. Try again; nothing is taken off twice. |

## Good habits

- Use the page on one phone at a time. If two people change the same card at the same moment, the changes can clash.
- Take the amount off when the detail is paid, not when it's booked.
