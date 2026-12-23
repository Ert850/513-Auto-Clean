/**
 * "Get a quote": one short form, the same on the home page, every service page
 * and every area page (Elijah, December 22, 2026: lower friction for people who
 * aren't ready to book). The words are config/contact-form.json, "quick".
 *
 * Each page says what it is about (`about`), so the email reads "QUOTE REQUEST
 * (Interior Car Detailing)" and nobody has to ask which page they were on.
 * script.js sends it (form.js-w3form), like the Contact form.
 */
import { REPO_PHONE } from "../../netlify/functions/_pricing.mjs";
import { loadContactForm } from "./contact-form.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const fill = (s) => s.replace(/\{phone\}/g, REPO_PHONE.display);

/** The link that jumps to it. Dark tops use the light outline button. */
export const quoteButton = (dark = true, inner = "Get a quote") =>
  `<a class="btn btn-ghost${dark ? " on-dark" : ""} btn-lg" href="#get-quote" data-quote-link>${inner}</a>`;

/**
 * `known`: the page already says which job (a service page), so the box is optional.
 * `words`: a page's own heading, intro, label and placeholder, plain text (the
 * stain page asks for a custom quote, so "Not ready to book?" was wrong there;
 * Elijah, December 22).
 */
export function quoteBlock(about = "", { known = false, words } = {}, cfg = loadContactForm()) {
  const own = Object.fromEntries(["heading", "intro", "label", "placeholder"].filter((k) => words?.[k]).map((k) => [k, k === "placeholder" ? words[k] : esc(words[k])]));
  const w = { ...cfg.quick, ...own }, c = cfg.consent;
  return `<section class="quick" id="get-quote" aria-labelledby="quickH">
  <div class="wrap">
    <div class="form-card quick-card">
      <div class="quick-say">
        <h2 id="quickH">${w.heading}</h2>
        <p>${fill(w.intro)}</p>
      </div>
      <form id="quickQuote" class="js-w3form" action="https://api.web3forms.com/submit" method="POST" novalidate data-success="${esc(w.success)}">
        <input type="hidden" name="access_key" value="8a502fe3-2a53-4904-98e9-b18dabb1f579" />
        <input type="hidden" name="subject" value="QUOTE REQUEST from 513autoclean.com${about ? ` (${esc(about)})` : ""}" />
        <input type="hidden" name="from_name" value="513 Auto Clean Website" />
        <input type="checkbox" name="botcheck" style="display:none" tabindex="-1" autocomplete="off" />
        <div class="field-row">
          <div class="field">
            <label for="qq-name">Your name</label>
            <input type="text" id="qq-name" name="name" required autocomplete="name" maxlength="80" />
          </div>
          <div class="field">
            <label for="qq-reach">Phone or email</label>
            <input type="text" id="qq-reach" name="reach" required maxlength="120" autocapitalize="none" spellcheck="false" />
          </div>
        </div>
        <div class="field">
          <label for="qq-message">${w.label ? w.label : known ? "Anything we should know? (optional)" : "What does your car need?"}</label>
          <textarea id="qq-message" name="message" rows="3" maxlength="1500"${known && !w.label ? "" : " required"} placeholder="${esc(w.placeholder)}"></textarea>
        </div>
        <details class="quick-opts"><summary>Texts and offers (optional)</summary>
        <div class="inq-ticks">
          <label class="inq-tick"><input type="checkbox" name="SMS consent" value="yes" data-yesno /> <span>${fill(c.smsBox)}</span></label>
          <label class="inq-tick"><input type="checkbox" name="Marketing" value="yes" data-yesno /> <span>${fill(c.marketingBox)}</span></label>
        </div></details>
        <p class="inq-terms">${fill(c.termsLine)}</p>
        <button type="submit" class="btn btn-primary btn-lg btn-block">${w.button}</button>
        <p class="fineprint">${fill(w.fineprint)}</p>
        <div class="form-msg" role="status" aria-live="polite"></div>
      </form>
    </div>
  </div>
</section>`;
}
