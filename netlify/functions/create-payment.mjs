import Stripe from "stripe";
import { MAX_BOOKING_CENTS, driveTooFar, isLive, priceFromWire, validateWire } from "./_pricing.mjs";
import { blockFeeFor, detailerFor, homeFor, timeFeeWaived } from "./_detailers.mjs";
import { linkedVehicle } from "./_linked.mjs";
import { measuredOneWayMinutes } from "./_routes.mjs";
import { limited } from "./_ratelimit.mjs";
import { verifyTurnstile } from "./_turnstile.mjs";
import { requestKey } from "./_requestkey.mjs";

/**
 * Creates the Stripe intent the funnel's payment step confirms against.
 *
 * The amount is NEVER taken from the request. The browser sends package and
 * add-on ids; validateWire() checks every one of them against the catalog
 * and derives the two things the browser is not allowed to decide (priority
 * and pay in full); priceFromWire() then recomputes the total with the same
 * engine the unit tests cover. A tampered request can only name something
 * that does not exist, which comes back as a rejection.
 *
 * Two modes:
 *   pay_now    PaymentIntent for the full total, discount applied
 *   card_only  SetupIntent, nothing charged. The card is kept ONLY as cover
 *              for a late cancellation or change, which is the narrow thing
 *              the customer authorized; the detail itself they pay for on the
 *              day by whatever suits, or by asking us to use this card.
 *              Requires the mandate to be accepted.
 */

const json = (status, body) => ({
  statusCode: status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

/**
 * What a customer is allowed to read out of a Stripe error.
 *
 * Invalid-request errors that name a field ("Invalid email address") are
 * useful to the person typing. Everything else is ours to log, not theirs
 * to read, and must never echo a key.
 */
function safeMessage(err) {
  if (err?.type === "StripeInvalidRequestError" && err.param && !/key|secret/i.test(String(err.message))) {
    return String(err.message).slice(0, 200);
  }
  return "Payment setup failed. Nothing was charged.";
}

/**
 * Only methods that finish on the page (review, November 23, P4 and P5).
 *
 * This was `automatic_payment_methods`, so whatever the dashboard had on was
 * offered: Cash App, Klarna and Affirm send the customer to another site and
 * back to /#book, where nothing finishes the booking (money taken, no
 * booking), and a bank debit comes back "processing", not paid. Card covers
 * Apple Pay and Google Pay; Link pays inside the form. A new method is a
 * code change now, made together with whatever it needs on its return.
 */
const PAYMENT_METHODS = ["card", "link"];

export async function handler(event) {
  if (event?.httpMethod !== "POST") return json(405, { error: "POST only" });
  if (limited(event, "create-payment", 30)) return json(429, { error: "slow_down" });

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    // Explicit, so the funnel can show an honest message instead of a
    // half-broken card form.
    return json(503, { error: "unconfigured", message: "Payments are not switched on yet." });
  }

  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return json(400, { error: "bad_json" });
  }

  const mode = payload?.mode === "pay_now" ? "pay_now" : "card_only";

  /*
   * OFF MEANS OFF, whatever keys are set (review, November 23, P7).
   *
   * The switches in capabilities.ts decide what the booking form offers and
   * what the terms promise, but this function ran whenever STRIPE_SECRET_KEY
   * existed: anyone could create Stripe customers and intents on the
   * business's account while the site said no card is taken. The same test
   * as the form's (wantCard, canPayNow): a card needs cardOnFile, paying in
   * full needs payInFull as well.
   */
  if (!isLive("cardOnFile") || (mode === "pay_now" && !isLive("payInFull"))) {
    return json(503, { error: "off", message: "Payments are not switched on yet." });
  }
  const checked = validateWire(payload, { nowMs: Date.now(), mode });
  if (!checked.ok) return json(400, { error: checked.error, message: checked.message });
  const { cart, contact, consent, kind, payInFull } = checked.booking;

  /*
   * A card is only ever SAVED with the customer's say-so, in words they read.
   *
   * That is what the mandate is for, and for `card_only` it is the entire
   * point: nothing is being charged, a card is being kept against a late
   * cancellation, and without consent there is nothing to do.
   *
   * Paying in full is a different transaction. The money moves now, the
   * customer is present, and the authorization is the payment itself. So
   * pay_now no longer demands the tick, which is what let the payment form
   * load the moment somebody chooses "pay now and save 5%" instead of after
   * a checkbox two paragraphs above it. The card is still only STORED for
   * later if they ticked: see setup_future_usage below.
   */
  if (mode === "card_only" && !consent.mandateAccepted) {
    return json(400, { error: "mandate_required", message: "Please confirm the card authorization to continue." });
  }

  const bot = await verifyTurnstile(payload?.turnstileToken, event);
  if (bot) return json(400, { error: bot, message: "Please complete the check and try again." });

  const who = detailerFor(payload?.detailer, cart);
  const measured = await measuredOneWayMinutes(cart, homeFor(who));
  if (driveTooFar(measured)) {
    return json(400, { error: "too_far", message: "That address is further than we can drive for a mobile detail." });
  }

  // The detailer's fee-free hours, as this deploy knows them, so the charge
  // matches the booking email (both use _detailers.mjs).
  // ...and the fee its OPEN block sets in their calendar (fee standard B).
  const timeOfDayWaived = timeFeeWaived(who, cart.slot);
  const blockFeeBp = await blockFeeFor(who, cart.slot, payload?.timeFeeBp);
  const linked = await linkedVehicle(cart, { event, key: payload?.idempotencyKey, kind: checked.booking.kind });
  const priced = priceFromWire(cart, { measuredOneWayMinutes: measured, nowMs: Date.now(), payInFull, timeOfDayWaived, blockFeeBp, linkedVehicleBp: linked.bp });
  if (priced.rejected.length) {
    return json(400, { error: "unknown_items", rejected: priced.rejected });
  }
  if (priced.totalCents <= 0 || priced.totalCents > MAX_BOOKING_CENTS) {
    return json(400, { error: "amount_out_of_range", totalCents: priced.totalCents });
  }

  const stripe = new Stripe(key);
  // Every create below gets its own key, derived from the booking's (P3).
  const opts = (what, params) => {
    const idempotencyKey = requestKey(payload?.idempotencyKey, what, params);
    return idempotencyKey ? { idempotencyKey } : undefined;
  };

  try {
    /*
     * A NEW CUSTOMER PER BOOKING, never one found by phone (P8).
     *
     * This searched Stripe for a customer with the phone typed into the form
     * and reused the first match. Nobody checks that phone, so a booking
     * could put its card and payment under somebody else's customer. And the
     * create had no idempotency key, so every retry made another customer.
     * Now it is created with the booking's key: a retry of the same booking
     * finds the same customer.
     */
    const customerParams = {
      name: contact.name,
      phone: contact.phone,
      ...(contact.email ? { email: contact.email } : {}),
    };
    const customerId = (await stripe.customers.create(customerParams, opts("customer", customerParams))).id;

    const metadata = {
      total_cents: String(priced.totalCents),
      duration_min: String(priced.serviceDurationMin),
      surcharge_bp: String(priced.surchargeBp),
      priority: String(priced.priority),
      pay_in_full: String(payInFull),
      kind,
      slot: cart.slot ? new Date(cart.slot).toISOString() : "unset",
      vehicles: String(cart.vehicles.length),
      travel_source: priced.travelSource,
      one_way_min: String(priced.oneWayMinutes ?? ""),
      // The record of what was agreed, in case a card network ever asks.
      terms_version: consent.termsVersion ?? "",
      mandate_accepted: "true",
      sms_consent: String(consent.sms ?? ""),
      media_consent: String(consent.media ?? ""),
    };

    if (payInFull) {
      const piParams = {
        amount: priced.totalCents,
        currency: "usd",
        customer: customerId,
        payment_method_types: PAYMENT_METHODS,
        // Only keep the card for later if they actually agreed to that.
        // Paying today and being charged in three weeks are two different
        // permissions and only one of them was given here.
        ...(consent.mandateAccepted ? { setup_future_usage: "off_session" } : {}),
        statement_descriptor_suffix: "513AUTOCLEAN",
        description: `513 Auto Clean, ${contact.name}`.slice(0, 200),
        metadata,
      };
      const pi = await stripe.paymentIntents.create(piParams, opts("payment", piParams));
      return json(200, {
        clientSecret: pi.client_secret,
        kind: "payment",
        totalCents: priced.totalCents,
        lines: priced.lines,
      });
    }

    const siParams = {
      customer: customerId,
      usage: "off_session",
      payment_method_types: PAYMENT_METHODS,
      metadata,
    };
    const si = await stripe.setupIntents.create(siParams, opts("setup", siParams));
    return json(200, {
      clientSecret: si.client_secret,
      kind: "setup",
      totalCents: priced.totalCents,
      lines: priced.lines,
    });
  } catch (err) {
    console.error("create-payment", err?.type, err?.code, err?.message);
    /*
     * The CODE comes back, the message does not.
     *
     * Stripe's error codes name the configuration problem in one word:
     * account_invalid for an account that has not finished verification,
     * api_key_expired for a rotated key, testmode_charges_only for a live
     * key on an account that cannot yet take live money. None of them is a
     * secret, none of them is shown to a customer, and without them a
     * failure here is indistinguishable from any other failure here, which
     * cost an afternoon of guessing.
     */
    return json(502, {
      error: "stripe_error",
      code: err?.code ?? err?.type ?? null,
      message: safeMessage(err),
    });
  }
}
