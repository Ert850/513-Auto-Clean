/**
 * When the legal pages last changed, by hand.
 *
 * These used to be the build date, which meant every deploy announced a new
 * version of the terms nobody had written, and section 14 ("the version that
 * applies is the one published when you booked") pointed at nothing.
 *
 * Bump the date when the WORDING changes. legal.test.ts keeps a hash of each
 * rendered page in legal.lock.json and fails if the words moved but the date
 * did not, so this cannot be forgotten. Run `npm run lock:legal` after a
 * deliberate change to record the new hash.
 *
 * The terms version is also what the funnel sends with a booking, so a card
 * network asking "what did they agree to" gets a date that points at exactly
 * one document.
 */
export const LEGAL = {
  /*
   * The date each document last CHANGED, not the date it was last built.
   *
   * These move independently and only when the wording actually differs,
   * because the terms date is what a consent record points at: bumping it
   * for an unchanged document sends somebody looking for a version that
   * says exactly what the old one said. `legal.test.ts` compares the built
   * page against legal.lock.json and fails the build if the words moved and
   * the date did not.
   *
   * Both are 2026-09-14 because Stripe and Resend came back on together: the
   * terms describe taking a card again, and the privacy policy names two
   * more processors.
   */
  termsEffective: "2026-12-22",
  // 2026-12-22: section 11 names the review request, and offers and rebooking reminders for those who tick the offers box.
  // 2026-12-22: section 7 says what we mean by steam clean or sanitize, and what we don't promise.
  // 2026-12-22: section 5 has no cancellation or late move fee; we may choose not to serve someone who cancels (also section 12).
  // 2026-12-22: section 3 says when a start costs more, with the $20 Friday to Sunday fee.
  // 2026-12-22: early, late and weekend starts and ad prices (section 3), photos under the terms tick on ad pages (section 10), each text box its own (section 11).
  // 2026-11-25: gift cards last 5 years from purchase (the date is printed on the card), not "never expire".
  // 2026-11-23: section 4 has the gift card rules while gift cards are sold online (giftCardSales).
  // 2026-11-14: section 11 describes the text program for the toll-free number verification.
  // 2026-11-09: Google Analytics and Microsoft Clarity behind a consent
  // banner, and the arrival source kept for the visit.
  // 2026-11-10: a question started mid-booking is carried to the question
  // form (now on faq.html) for one page load.
  // 2026-11-10: the booking form checks the National Weather Service forecast
  // at the detail's approximate location (weatherCheck). Same day as the
  // entry above and neither was live yet, so the date stands.
  // 2026-11-10 (round 15): checkout details of a booking left unfinished
  // reach the owner for one follow-up (checkoutFollowUp), and "where you
  // heard about us" is collected. Same day again, nothing live yet, so the
  // date stands.
  // 2026-11-11 (session audit): bookings are written to our private booking
  // calendar (Google Calendar), answers given after booking ("Help us get
  // ready") are collected, Resend's role is stated without reminders that do
  // not exist, and the record of what was agreed names the terms' date.
  // 2026-11-11 (later): A/B tests (config/experiments.json) remember which
  // version a visitor saw and send it with a booking. Same day, nothing live.
  privacyEffective: "2026-12-23",
  // 2026-12-23: the Meta Pixel, for Facebook and Instagram ads, behind the banner (adPixel).
  // 2026-12-22 (with the GoHighLevel feed): the customer management provider also gets bookings, contact details and texting choices (the GoHighLevel feed).
  // 2026-12-22: picks remembered for the visit; what an unfinished booking sends, and that we may call; the text boxes; the ad pages' third row.
  // 2026-12-21: name and email are asked at the start of booking, and an unfinished booking gets one email to the customer (checkoutFollowUp).
  // 2026-11-25: Amazon Pay named while it is offered for gift cards.
  // 2026-11-23: Stripe for gift cards, and what a gift card purchase collects (giftCardSales).
  // 2026-11-14: opt-in data "will not be shared with any third parties or affiliates" (no carve-out), and a text messaging provider in the list.
} as const;

export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
