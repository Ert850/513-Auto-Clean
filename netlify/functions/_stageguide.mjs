/**
 * What a business this size usually needs, for the Growth page (docs/GROWTH.md).
 * Put in our own words from public guides, read December 24, 2026:
 *   acquisition.com/training/context, /monetize, /advertise, /stabilize, /prioritize (Alex Hormozi's scaling roadmap)
 *   sba.gov/business-guide/grow-your-business
 * It's general advice, not a finding about this business, and the page says so.
 * Update it by reading the guides again, never from memory.
 */
const H = "Hormozi's scaling roadmap", S = "SBA";
export const STAGE_FACTS = [
  [H, "The stages go by how many people work there, not by sales. 1 Monetize and 2 Advertise: the owner alone, and freelancers don't count. 3 Stabilize: 1 to 4 people, starting with the first full-time hire. 4 Prioritize: 5 to 9."],
  [H, "Stage 1, Monetize. What holds it back: nobody has paid yet. It's over after the first paid sale. It needs proof from early customers, asking people who said no what stopped them, and easy ways to pay."],
  [H, "Stage 2, Advertise. What holds it back: new customers don't come in steadily. It's over when advertising is steady and more people know what you sell."],
  [H, "Stage 2, getting leads: do a set amount every day, such as 100 people contacted, or about 100 minutes making content, or the same effort on ads. Example ad budgets run from $10 to $100 a day."],
  [H, "Stage 2, selling: use one script for booking every time, a page that collects leads, and a simple list of them."],
  [H, "Stage 2, the work: make it reliable even if that takes extra effort, answer complaints, and collect reviews and stories from happy customers."],
  [H, "Stage 2, people and money: move part-time help to full time only when there's enough work, use accounting software, and look at the bank balance daily."],
  [H, "Stage 3, Stabilize. What holds it back: more work than one person can handle. It's over once the first hires are carrying part of the work."],
  [H, "Stage 3, keeping customers: fix the most common complaint, give every new customer the same start, and keep in touch with people who didn't book, with something useful about once a week."],
  [H, "Stage 3, running it: decide which leads are a good fit, get help with booking, track where each lead is, set up payroll and bookkeeping, and drop tools nobody uses. Hire only for the next 12 to 18 months."],
  [H, "Stage 4, Prioritize, is usually too early for a very small business. It means picking the best fifth of customers and building the offer and price around them."],
  [S, "Before borrowing or adding a second location, have a record of income and costs, a forecast and a marketing plan. Small Business Development Centers give free advice."],
].map(([from, text]) => `${text} (${from})`);
