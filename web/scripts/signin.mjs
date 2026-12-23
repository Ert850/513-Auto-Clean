/**
 * The customer sign-in page (config/signin.json, docs/CUSTOMER-SIGNIN.md).
 * chrome.mjs, stamp-assets.mjs and build-dist.mjs list it through
 * signinPages(), so `enabled: false` leaves out the page and its links.
 */
import { SIGNIN } from "../../netlify/functions/_pricing.mjs";

export const signinPages = (on = SIGNIN.enabled) => (on ? ["my-bookings.html"] : []);
/** At the end of the footer's Explore list, and of the phone menu. */
export const signinFooterLink = (on = SIGNIN.enabled) => (on ? '\n          <a href="my-bookings.html">Your bookings</a>' : "");
export const signinMenuLink = (on = SIGNIN.enabled) => (on ? '\n  <a class="mm-link" href="my-bookings.html">Your bookings</a>' : "");
