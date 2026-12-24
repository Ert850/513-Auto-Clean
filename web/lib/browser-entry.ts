/**
 * Browser entry point.
 *
 * Bundled by `npm run build:funnel` into ../js/pricing.bundle.js and loaded by
 * the booking funnel on the static site. Everything it exposes is the SAME
 * code the unit tests cover, the funnel never reimplements pricing in ad-hoc
 * browser JS, which is exactly how the old site ended up with prices in three
 * places that drifted apart.
 */
import {
  findPackage,
  packagesFor,
  SEED_CATALOG,
  VEHICLE_SIZES,
  vehicleSize,
  upgradeLegacy,
} from "./catalog/seed.js";
import { cincinnatiDay, coverage, coverTable, dollarsToCents, GIFT_CARDS as GIFT_ALL, saleEndedNext, saleOn } from "./catalog/giftCards.js";

/** Only what the page needs: not the file's notes (pre-merge pass). */
const GIFT_CARDS = { mode: GIFT_ALL.mode, sale: GIFT_ALL.sale, scheduleDays: GIFT_ALL.scheduleDays };
import { isOffered, offeredAddons, offeredPackages, SHOW_EXTERIOR } from "./catalog/offered.js";
import {
  ADDONS,
  GLASS_BASE_CENTS,
  GLASS_PANE_CENTS,
  addonBlockedReason,
  addonsFor,
  glassOnly,
  findAddon,
  tierPriceFor,
  isSelectable,
  unavailableReason,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  COATING_TERMS,
  CORRECTION_RULES,
  CORRECTION_TIERS,
  findCoatingTerm,
  findCorrectionTier,
} from "./catalog/addons.js";
import {
  isConfigured as calendarConfigured,
  blockFeeAt,
  loadWindow,
  unconfiguredWindow,
} from "./google/publicCalendar.js";
import {
  IGNORE_RETURN_AFTER_MIN,
  IGNORE_OUTBOUND_BEFORE_MIN,
  ARRIVAL_WINDOW_MIN,
  TIME_BANDS,
  bandOf,
  travelBufferMin,
  computeSlots,
  localMinutesOfDay,
} from "./availability/slots.js";
import { addWeeks, buildWeek, daySuggestions, dayOpenShare, lastRowForSlots, stretchStarts, timelineRange, TIME_RECOMMENDATION_RULES, weekStartOf, weekFromToday } from "./availability/week.js";
import { moreTimes, nextOpening, pickerDays, starTimes } from "./availability/dayTimes.js";
import { coldPause, parseGridpoint, WEATHER_RULES, weatherVerdict } from "./availability/weather.js";
import { assignStarts, busyCalendars, canDo, parseDetailers, waivesFeeAt } from "./availability/crew.js";
import { componentsOf } from "./catalog/types.js";
import { mileageFeeCents } from "./pricing/mileage.js";
import { LEGAL } from "./site/legal.js";
import { SIGNIN } from "./booking/myBookings.js";
import { DRAFT_KEEP_DAYS, IN_PERSON, isLive } from "./site/capabilities.js";
import { DEFAULT_RULES } from "./pricing/rules.js";
import { belowMinimum } from "./pricing/minimum.js";
import { STAIN_FEES, STAIN_VISIT, stainNext, stainType, stainAnswers, stainEstimate, stainInterior, stainMinutes } from "./pricing/stainVisit.js";
import {
  computeSurcharge,
  earliestBookableDate,
  isWeekendStart,
  minutesOfDay,
  slotNeedsPriority,
  surchargeCharge,
} from "./pricing/surcharge.js";
import { quote } from "./pricing/quote.js";
import { discountKinds, barLabel, savingSummary } from "./pricing/savings.js";
import { rushWindow } from "./pricing/rush.js";
import { BOOK_LINK_PARAMS, BOOK_INTENTS, arrivalQuery, parseArrival } from "./booking/bookLinks.js";
import {
  QUOTE_TTL_HOURS,
  decodeQuote,
  quoteUrl,
} from "./booking/quoteLink.js";
import {
  LONGEST_DAY,
  LONG_JOB_STARTS,
  describePlan,
  findMultiDayStarts,
  fitsOneDay,
  multiDayStillFits,
  planDays,
} from "./availability/multiDay.js";
import { checkRange, slotStillFree } from "./availability/stillFree.js";
import { localDayStart } from "./time/zone.js";
import { changeForm } from "./booking/changeForm.js";
import { SCHEDULING } from "./availability/scheduling.js";
import { findPromo, normalisePromo, promoDiscountCents, promoMessage } from "./pricing/promos.js";
import { addonIcon } from "./catalog/icons.js";
import { AD_TERMS_COVER, THIRD_ROW_SIZE, findOffer } from "./catalog/offers.js";
import { popularityOf } from "./catalog/popularity.js";
import { recommendAddons } from "./catalog/recommend.js";
import { ZIP_GEO, zipGeo } from "./travel/zipGeo.js";
// How long a "help me decide" visit holds. The funnel fits slots to it and
// the confirmation function ends the calendar event with it. One definition.
import { ADVICE_HOLD_MIN, adviceNext } from "./pricing/wire.js";
import {
  MAX_ONE_WAY_MINUTES,
  estimateOneWayMinutes,
  lookupZip,
} from "./travel/zipRanges.js";

/** Format integer cents as $1,234.50, or $1,234 when it lands on the dollar. */
export function formatCents(cents: number): string {
  const whole = Math.abs(cents) % 100 === 0;
  const s = (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return (cents < 0 ? "-$" : "$") + s;
}

const api = {
  RULES: DEFAULT_RULES,
  DRAFT_KEEP_DAYS,
  CATALOG: SEED_CATALOG,
  ADDONS,
  GLASS_BASE_CENTS,
  GLASS_PANE_CENTS,
  VEHICLE_SIZES,
  vehicleSize,
  packagesFor,
  offeredPackages,
  offeredAddons,
  isOffered,
  SHOW_EXTERIOR,
  belowMinimum,
  STAIN_VISIT,
  stainNext,
  stainType,
  STAIN_FEES,
  stainAnswers,
  stainEstimate,
  stainInterior,
  stainMinutes,
  glassOnly,
  findPackage,
  findOffer,
  AD_TERMS_COVER,
  THIRD_ROW_SIZE,
  upgradeLegacy,
  addonsFor,
  findAddon,
  tierPriceFor,
  isSelectable,
  unavailableReason,
  addonBlockedReason,
  CORRECTION_TIERS,
  COATING_COVERAGE,
  COATING_EXPLAINER,
  COATING_TERMS,
  CORRECTION_RULES,
  findCorrectionTier,
  findCoatingTerm,
  calendarConfigured,
  loadWindow,
  unconfiguredWindow,
  IGNORE_RETURN_AFTER_MIN,
  IGNORE_OUTBOUND_BEFORE_MIN,
  ARRIVAL_WINDOW_MIN,
  TIME_BANDS,
  bandOf,
  travelBufferMin,
  computeSlots,
  LONGEST_DAY,
  LONG_JOB_STARTS,
  describePlan,
  findMultiDayStarts,
  fitsOneDay,
  multiDayStillFits,
  planDays,
  checkRange,
  slotStillFree,
  changeForm,
  localDayStart,
  SCHEDULING,
  localMinutesOfDay,
  weekStartOf,
  weekFromToday,
  addWeeks,
  buildWeek,
  dayOpenShare,
  stretchStarts,
  timelineRange,
  daySuggestions,
  TIME_RECOMMENDATION_RULES,
  lastRowForSlots,
  parseGridpoint,
  WEATHER_RULES,
  weatherVerdict,
  coldPause,
  parseDetailers,
  canDo,
  busyCalendars,
  assignStarts,
  waivesFeeAt,
  blockFeeAt,
  recommendAddons,
  quote,
  discountKinds,
  barLabel,
  savingSummary,
  QUOTE_TTL_HOURS,
  decodeQuote,
  quoteUrl,
  findPromo,
  normalisePromo,
  promoDiscountCents,
  promoMessage,
  ZIP_GEO,
  MAX_ONE_WAY_MINUTES,
  ADVICE_HOLD_MIN,
  adviceNext,
  zipGeo,
  estimateOneWayMinutes,
  lookupZip,
  popularityOf,
  addonIcon,
  mileageFeeCents,
  computeSurcharge,
  minutesOfDay,
  earliestBookableDate,
  slotNeedsPriority,
  isWeekendStart,
  surchargeCharge,
  nextOpening,
  moreTimes,
  pickerDays,
  starTimes,
  rushWindow,
  BOOK_LINK_PARAMS,
  BOOK_INTENTS,
  arrivalQuery,
  parseArrival,
  LEGAL,
  SIGNIN,
  IN_PERSON,
  isLive,
  componentsOf,
  formatCents,
  coverage,
  coverTable,
  GIFT_CARDS,
  saleOn,
  saleEndedNext,
  dollarsToCents,
  cincinnatiDay,
};

declare global {
  interface Window {
    ACPricing: typeof api;
  }
}

if (typeof window !== "undefined") window.ACPricing = api;

export default api;
