/**
 * Generates the parts of terms.html and privacy.html that can go out of date.
 *
 * Every number in the cancellation policy lives in lib/pricing/rules.ts.
 * Every sentence whose truth depends on a feature lives in
 * lib/site/capabilities.ts, and so does the list of everyone who touches a
 * customer's data. This splices them into both pages between marker
 * comments, the same way the services grid works.
 *
 * WHY: the terms drifted ahead of the build once, describing a self-service
 * booking link that did not exist. The privacy policy drifted the other way,
 * still describing a static quote form after the site had grown a booking
 * flow, a map and a payment step. "Remember to update the legal pages" is
 * not a mechanism. This is.
 *
 * Change a rule or flip a capability, run `npm run build`, and both pages
 * rewrite themselves. terms.test.ts and privacy.test.ts fail if a page and
 * the switches ever disagree, and legal.test.ts fails if the wording moved
 * without its version date moving with it.
 *
 * Run by `npm run build`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AD_TERMS_COVER,
  CAPABILITIES,
  DEFAULT_RULES,
  DRAFT_KEEP_DAYS,
  GIFT_CARDS,
  LEGAL,
  SIGNIN,
  cancellationLadder,
  copyFor,
  isLive,
  liveProcessors,
  longDate,
} from "../../netlify/functions/_pricing.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TERMS = path.join(root, "terms.html");
const PRIVACY = path.join(root, "privacy.html");

const R = DEFAULT_RULES;
const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const pct = (bp) => `${bp / 100}%`;

/* ======================================================================
   TERMS
   ====================================================================== */

function ladderTable() {
  const rows = cancellationLadder(R)
    .map(
      (row) => `        <tr>
          <td>${esc(row.when)}</td>
          <td>${esc(row.cancel)}</td>
          <td><strong>${esc(row.reschedule)}</strong></td>
        </tr>`,
    )
    .join("\n");

  return `<table class="policy">
      <thead>
        <tr><th>Notice given</th><th>If you cancel</th><th>If you reschedule</th></tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>`;
}

function changeRules() {
  const rate = pct(R.shortNoticeChangeBp);
  const window = R.refundFullWindowHours;

  return `<p>Just tell us what you want changed. Adding or dropping services is free any time up to <strong>${window} hours</strong> before your slot. Inside ${window} hours it depends on whether the change needs time that was not already yours.</p>
    <ul>
      <li><strong>Keep your slot and add to it.</strong> Say you booked 10am to 2pm and now want the outside done too, so it runs 8am to 2pm. The four hours you had were always yours. Only the new 8am to 10am was time somebody else could have taken, so the ${rate} short notice rate applies to <strong>the added work only</strong>, not to your whole booking.</li>
      <li><strong>Move onto different time.</strong> Say that same 10am to 2pm becomes 8am to 12pm. You have handed back 12pm to 2pm, which we cannot fill at this notice, and taken 8am to 10am, which we could have sold. That is a new booking rather than a bigger one, so the ${rate} applies to <strong>the whole thing</strong>.</li>
      <li><strong>Drop services or finish earlier.</strong> Always free. Handing time back helps us.</li>
    </ul>
    <p>The short version: keep every minute you already have and you only ever pay the rate on what you add. ${copyFor("changeSelfService")}</p>`;
}

function lateMove() {
  const fee = pct(R.lateRescheduleFeeBp);
  const twice = pct(R.lateRescheduleFeeBp * 2);
  return `<p>You can still do it, and your money still follows you. There is one extra charge: <strong>a flat ${fee} late move fee, charged each time you move a booking at that notice.</strong> It stays ${fee} every time. Moving twice means two separate ${fee} charges, not ${fee} and then ${twice}.</p>`;
}

/** Elijah's words, December 22: charging is our choice, and it can wait for the next booking. */
function feeChoice() {
  return `Whether we charge a cancellation fee is up to us, and often we do not. If we do, we may add it to your next booking instead of charging it right away. It is added to that booking's price, and it does not change the reschedule credit or the ${pct(R.lateRescheduleFeeBp)} late move fee above. If you do not book again, we let it go.`;
}

function credit() {
  const days = R.rescheduleCreditDays;
  return `<p>Credit from a reschedule is good for <strong>${days} days</strong> from the appointment you moved, and comes straight off the price of the new booking. If the new detail costs more, you pay the difference. If it costs less, we hold the rest for you for the remainder of the ${days} days.</p>`;
}

/** The fees that move the price (terms, section 3), from the pricing rules, and what an ad price covers. */
function priceFees() {
  const s = R.surcharge;
  const clock = (min) => `${(min / 60) % 12 || 12}${min < 720 ? "am" : "pm"}`;
  const weekend = s.weekendCents
    ? ` A start from Friday to Sunday adds $${s.weekendCents / 100}. The two never add up: you pay whichever is larger. Paint correction only starts on weekends, so it never pays the weekend fee.`
    : "";
  return `<p><strong>Early${s.weekendCents ? ", late and weekend" : " and late"} starts.</strong> A start before ${clock(s.earlyBeforeMinutes)} or from ${clock(s.lateFromMinutes)} usually adds ${pct(s.timeOfDayBp)} to the price of the detail.${weekend} Any fee is shown beside the time before you pick it, and in the total before you confirm.</p>
    <p><strong>Ad prices.</strong> The price on one of our ad pages is for that service on one standard size vehicle. A vehicle with a third row costs more, and we show how much as soon as you tell us it has one. Tax, travel and any early, ${s.weekendCents ? "late or weekend" : "or late"} fee are added, and you see the total before you confirm. There is no rush fee on an ad price, and it can't be combined with a promo code.</p>`;
}

/**
 * Photos (terms, section 10). Follows termsCoverPhotos in config/ad-offers.json,
 * so the terms and the ad pages' photo box always say the same thing. Booking
 * texts are never covered: they are their own box, unticked, on every page
 * (owner, December 22).
 */
const media = AD_TERMS_COVER
  ? "On our main booking form we ask whether we may photograph and film the detail, and nothing is pre-ticked. On our ad booking pages, agreeing to these terms includes that permission. It is shown already on, and you can turn it off before you book, or tell us any time after. Saying no does not affect your price or your booking in any way."
  : "We ask separately, at the time of booking, whether we may photograph and film the detail, and we honor the answer. The question is not pre-ticked and answering no does not affect your price or your booking in any way.";
const textBoxes =
  "Booking texts and marketing texts each have their own box, on every booking page. Both start unticked, and agreeing to these terms does not turn either one on. You never need them to book.";

/* ======================================================================
   PRIVACY
   ====================================================================== */

function collectList() {
  const items = [
    "Your name and phone number",
    "Your email address, if you give it",
    "Your vehicle, its size, and anything you tell us about its condition",
    "The address where the work will be done",
    "The services you picked, the time you picked, and any notes",
    "Your answers to what we ask when you book: whether you accept the terms, whether we may text you about your booking, whether you want marketing texts, whether we may film the detail, and on our ad pages whether the vehicle has a third row",
    "Where you heard about us, if you choose to tell us",
    "Anything you tell us right after booking, if you choose to: whether there is an outdoor tap or outlet, where to park, the vehicle, and notes for the detailer",
  ];
  if (isLive("checkoutFollowUp")) {
    items.push(
      "If you start a booking and leave without finishing: the name, email and phone number you typed, the city and ZIP, the services and time you had picked, and how you found us. We are sent this when you leave, not before",
    );
  }
  if (isLive("giftCardSales")) {
    items.push(
      "If you buy a gift card: your email address (Stripe asks for it on its payment page), and the name and email of the person it is for, your name, your message and the day to send it, if you give them",
    );
  }
  if (isLive("customerSignIn")) {
    items.push(
      "If you ask for a sign-in link: the email address you type. If it has booked with us, we keep it with the link and with your sign-in until they end",
    );
  }
  if (isLive("cardOnFile")) {
    items.push(
      "Your card details, which go straight to Stripe over an encrypted connection. We never see or store the card number. Stripe gives us a token that lets us charge the card only as the terms describe, and a record of the authorization you gave when you booked.",
    );
  }
  return `<ul>
${items.map((i) => `      <li>${i}</li>`).join("\n")}
    </ul>
    <p>To send us a question, only your name and phone number are required. A booking needs the address as well, because that is where we turn up and what travel is priced from.</p>`;
}

function automaticPara() {
  const parts = [
    // "No analytics software" stops being true the moment Real User
    // Monitoring is switched on, so the sentence is written twice and the
    // switch picks. What is measured is the page, not the person.
    isLive("siteAnalytics")
      ? "Our website runs no advertising pixels. If you accept analytics in the banner, Google Analytics and Microsoft Clarity load and show us how the site is used: which pages are visited, how people found us, where they click, and where they leave. We use that only to see how the website is working, never for advertising, and neither loads unless you accept. Our host, Netlify, does measure how fast our own pages load too: a small script times the page as it appears and sends those timings back to Netlify, where they are pooled with everyone else's. It sets no cookie and carries nothing that identifies you. Like nearly all websites, our web host also records standard server logs, including IP addresses and browser type, for security and reliability. The typefaces load from Google Fonts, which means Google receives your IP address when a page loads."
      : isLive("performanceMonitoring")
      ? "Our website runs no advertising pixels and no session-tracking tools, and nothing on it follows you to other websites. Our host, Netlify, does measure how fast our own pages load: a small script times the page as it appears and sends those timings back to Netlify, where they are pooled with everyone else's. It sets no cookie and carries nothing that identifies you, and we use it to find the pages that are slow. Like nearly all websites, our web host also records standard server logs, including IP addresses and browser type, for security and reliability. The typefaces load from Google Fonts, which means Google receives your IP address when a page loads."
      : "Our website runs no analytics software, advertising pixels, or session-tracking tools. Like nearly all websites, our web host records standard server logs, including IP addresses and browser type, for security and reliability. The typefaces load from Google Fonts, which means Google receives your IP address when a page loads.",
    "The service area map is drawn with OpenStreetMap tiles and a map library served by cdnjs, so both receive your IP address when the map loads. If you type a place into the map search, that text goes to OpenStreetMap to find it on the map.",
  ];
  if (isLive("placesAutocomplete")) {
    parts.push("Address suggestions in the booking form come from Google Places, so what you type into that box goes to Google as you type.");
  }
  if (isLive("liveCalendar")) {
    parts.push("Our open times come from Google Calendar, which your browser reads directly, so Google sees that request.");
  }
  if (isLive("botCheck")) {
    parts.push("Before payment, Cloudflare Turnstile checks that a person is booking. It may set a cookie to do that.");
  }
  if (isLive("weatherCheck")) {
    parts.push("Some of our work depends on the weather, so before offering times and offers for it, your browser asks the National Weather Service, a United States government service, for the forecast at the approximate location of the detail. That location comes from your address or ZIP code and is rounded to within about a kilometre. It does not include your name, contact details or street address, but like any website the service receives your IP address.");
  }
  return parts.map((p) => `<p>${p}</p>`).join("\n    ");
}

function useList() {
  const items = [
    "Answer your question and give you a price",
    "Schedule your detail and confirm the time and place",
    "Contact you about your appointment, including if we are running late or need to move it",
  ];
  items.push(
    isLive("cardOnFile")
      ? "Take payment, and keep a card on file so we can settle up when the work is done and apply the cancellation terms you agreed to"
      : "Settle up when the work is done",
  );
  if (isLive("checkoutFollowUp")) {
    items.push("Follow up about a booking you started and did not finish: one email from us a few minutes after you leave, with a link to finish it and a link to stop these emails. We may also call you about it");
  }
  items.push("Follow up after service to make sure you are happy with the work");
  items.push("Keep the business and tax records the law requires");
  return `<ul>
${items.map((i) => `      <li>${i}</li>`).join("\n")}
    </ul>`;
}

function shareList() {
  const rows = liveProcessors()
    .map((p) => `      <li><strong>${esc(p.name)}</strong>, ${esc(p.does)}</li>`)
    .join("\n");
  return `<ul>
${rows}
    </ul>`;
}

function cookiesParas() {
  const parts = [
    isLive("siteAnalytics")
      ? "This website runs no advertising trackers. The first time you visit, a banner asks whether you accept analytics. Press Accept and Google Analytics and Microsoft Clarity load and set their own cookies, as described in section 2. Press Decline, or ignore the banner, and neither loads and no analytics cookie is set. We remember your choice in your browser so we do not ask on every page, and you can change it at any time from the Analytics choices link at the bottom of the home page."
      : isLive("performanceMonitoring")
      ? "This website sets no cookies of its own and runs no advertising trackers. The one thing we measure is how quickly our pages load, described in section 2, and it needs no cookie to do it."
      : "This website sets no cookies of its own and runs no analytics or advertising trackers.",
    ...(isLive("siteAnalytics")
      ? ["If you arrive through a link we tagged, such as the QR code in a magazine ad, your browser remembers which link it was until you close the tab, and it is sent with a booking or question so we know how you found us. That works whether or not you accept analytics, identifies nobody, and goes to no one else."]
      : []),
    "Now and then we try two versions of a page to see which one helps people more. If you are shown one, your browser remembers which version you saw, so it stays the same when you come back, and that is sent with a booking so we can count which version led to it. We also keep a plain count of how many people saw each version and tapped a button, with nothing about who they are. It identifies nobody and goes to no one else" + (isLive("siteAnalytics") ? ", except that Google Analytics and Microsoft Clarity are told which version you saw if you accept analytics." : "."),
    "While you look around, your browser remembers the vehicle size, services, extras and promo code you picked, so they are already set when you open booking. That list never holds your name, address or contact details, and it is gone when you book or close the tab.",
    ...(isLive("checkoutFollowUp")
      ? ["If you type your name and contact details and leave without booking, your browser remembers what we received: your name, phone number, email, what you had picked, and your town and ZIP code if you entered them. That way we don't receive the same thing twice, and our email to you waits while you are back in the form. It is gone when you book or close the tab."]
      : []),
    "Apart from those, there is one more thing we can keep in your browser, and only if you ask for it. If you start a booking and leave before finishing, we offer to keep your answers so they are still there next time. Say yes and they are stored in your own browser for " + DRAFT_KEEP_DAYS + " days, so that the next time you tap Book Now you carry on where you stopped. " + (isLive("checkoutFollowUp")
      ? "That saved copy stays on your device, and you can throw it away from the same screen that offered to keep it. Say no, or say nothing, and there is nothing to throw away. This is separate from your contact details: if you type your name and email and leave without booking, we receive them and what you had picked, so we can follow up once, as described above."
      : "That information stays on your device, never reaches us until you actually book, and you can throw it away from the same screen that offered to keep it. Say no, or say nothing, and there is nothing to throw away."),
    "If you are part way through booking and choose to ask us a question instead, what you had entered is carried to the question form in your browser for that one step, then deleted.",
  ];
  if (isLive("customerSignIn")) {
    parts.push(
      `After you book, you can tick a box to have your browser remember your name, phone number, email and address for next time. They stay on your device for ${SIGNIN.rememberDays} days after your last booking and fill in the booking form when you open it. You can clear them with "Forget my details" in the booking form.`,
      `If you sign in to see your bookings, we set one cookie that keeps you signed in for ${SIGNIN.sessionDays} days or until you sign out. It is used for nothing else.`,
      "If you choose to book the same detail again, what you had booked and your email are carried to the booking form in your browser for that one step, then deleted.",
    );
  }
  const setters = [];
  if (isLive("cardOnFile")) setters.push("Stripe's payment form");
  if (isLive("digitalWallets")) setters.push("PayPal's buttons");
  if (isLive("botCheck")) setters.push("Cloudflare's Turnstile check");
  if (setters.length) {
    const list = setters.length === 1 ? setters[0] : setters.slice(0, -1).join(", ") + " and " + setters[setters.length - 1];
    parts.push(
      `When you reach the payment step, ${list} may set cookies of their own for fraud prevention and to make the form work. They load only on that step, not when you are reading the site.`,
    );
  }
  // Promising to ask before adding analytics, on a page that already has
  // page-speed measurement running, is the kind of sentence that makes a
  // reader stop believing the rest of the document.
  if (!isLive("siteAnalytics")) parts.push(
    isLive("performanceMonitoring")
      ? "If we ever add analytics that identify you or follow you between websites, we will update this policy and ask for your consent before any of it loads."
      : "If we ever add analytics, we will update this policy and ask for your consent before any non-essential tracking is loaded.",
  );
  return parts.map((p) => `<p>${p}</p>`).join("\n    ");
}

function retainPara() {
  const base =
    "We keep questions, booking requests and customer records for as long as needed to serve you and to keep reasonable business and tax records, generally up to seven years for records tied to a completed, paid job. If you asked for a quote but never booked, you can ask us to delete your information at any time and we will.";
  const stored = isLive("bookingLink")
    ? " Bookings are stored in our database, hosted by Neon" +
      (isLive("cardOnFile") ? ", and the payment itself in the records of the payment processor." : ".")
    : " Bookings arrive in our email inbox" +
      (isLive("cardOnFile") ? ", and the payment itself sits in the records of the payment processor." : ".");
  return `<p>${base}${stored}</p>`;
}

/** The gift card rules (terms, section 4), from config/gift-cards.json; nothing while gift cards aren't sold. */
function giftCardTerms() {
  if (!isLive("giftCardSales")) return "";
  const days = GIFT_CARDS.refundDays;
  const refund = days > 0
    ? `If a card hasn't been used, you can have what you paid for it refunded within ${days} days of buying it. After that, or once any of it has been used, it can't be refunded.`
    : "Gift cards can't be refunded.";
  return `<h3 id="gift-cards">Gift cards</h3>
    <p>A gift card is worth its full face value, including a card bought at a sale price, and it can be used for ${GIFT_CARDS.expiryYears} years from the day it was bought: the last day is printed on the card. There are no fees. It can be used on any service, add-on, travel and sales tax, over as many bookings as you like, and whatever is left stays on the card. There is no sales tax when you buy a card: tax is added to the detail when the card is used, at the rate for where the work is done.</p>
    <p>A card can't be exchanged for cash, except where the law requires it. ${refund} If the payment for a card is refunded in full, the card is cancelled. While the payment is disputed the card is on hold, and it is cancelled if the dispute goes against us. If a card is lost, contact us and we will resend it to the email address it was bought with.</p>`;
}

function changesPara() {
  return `<p>If we change how we handle your information, we will update this page and change the version date at the top. The date of the terms you accepted is recorded with your booking. Significant changes will be made clear on the website.</p>`;
}

/* ======================================================================
   splice
   ====================================================================== */

function splice(html, prefix, name, body, { inline = false } = {}) {
  const start = `<!-- ${prefix}:${name}:START -->`;
  const end = `<!-- ${prefix}:${name}:END -->`;
  const i = html.indexOf(start);
  const j = html.indexOf(end);
  if (i < 0 || j < 0) throw new Error(`Markers for ${prefix}:${name} not found`);
  return html.slice(0, i + start.length) + (inline ? body : `\n    ${body}\n    `) + html.slice(j);
}

const inline = { inline: true };

/* ---- terms ---- */
{
  let html = fs.readFileSync(TERMS, "utf8");
  const s = (name, body, o) => (html = splice(html, "TERMS", name, body, o));
  s("EFFECTIVE", `Effective ${longDate(LEGAL.termsEffective)} &middot; Version ${LEGAL.termsEffective}`, inline);
  s("CONFIRMATION", copyFor("confirmation"), inline);
  s("TRAVEL_BASIS", copyFor("travelBasis"), inline);
  s("PRICE_FEES", priceFees());
  s("PAYMENT_METHODS", copyFor("paymentMethods"), inline);
  s("WHO_CAN_BOOK", copyFor("whoCanBook"), inline);
  s("CARD_AT_BOOKING", copyFor("cardAtBooking"), inline);
  s("PREPAY", copyFor("prepay"));
  s("AUTHORIZATION", copyFor("authorization"));
  s("WHY_A_CARD", copyFor("whyACard"), inline);
  s("REFUNDS", copyFor("refunds"), inline);
  s("GIFTCARDS", giftCardTerms());
  s("MESSAGES", copyFor("messages"), inline);
  s("PRICE_FEES", priceFees());
  s("MEDIA", media, inline);
  s("MEDIA_YES", AD_TERMS_COVER ? "yes, or leave it on," : "yes,", inline);
  s("TEXT_BOXES", textBoxes, inline);
  s("LADDER", ladderTable());
  s("CHANGES", changeRules());
  s("LATE_MOVE", lateMove(), inline);
  s("CREDIT", credit(), inline);
  s("FEE_CHOICE", feeChoice(), inline);
  s("HOWTOCHANGE", `<p>${copyFor("howToChange")}</p>
    <p>If you want to move it rather than cancel, say so, because moving is nearly always cheaper for you. Tell us roughly when suits and we will find you something.</p>`);
  fs.writeFileSync(TERMS, html);
}

/* ---- privacy ---- */
{
  let html = fs.readFileSync(PRIVACY, "utf8");
  const s = (name, body, o) => (html = splice(html, "PRIVACY", name, body, o));
  s("EFFECTIVE", `Effective ${longDate(LEGAL.privacyEffective)} &middot; Version ${LEGAL.privacyEffective}`, inline);
  s("COLLECT", collectList());
  s("AUTO", automaticPara());
  s("USE", useList());
  s("TEXT_BOXES", textBoxes.replace("these terms", "our terms"), inline);
  s("SHARE", shareList());
  s("COOKIES", cookiesParas());
  s("RETAIN", retainPara());
  s("CHANGES", changesPara());
  fs.writeFileSync(PRIVACY, html);
}

const live = CAPABILITIES.filter((c) => c.live).length;
console.log(
  `rendered terms.html and privacy.html: ${live}/${CAPABILITIES.length} capabilities live, ` +
    `${liveProcessors().length} processors named, ` +
    `cancellation at ${R.refundFullWindowHours}h/${R.refundMidWindowHours}h, late move ${pct(R.lateRescheduleFeeBp)}, ` +
    `terms v${LEGAL.termsEffective}, privacy v${LEGAL.privacyEffective}`,
);
