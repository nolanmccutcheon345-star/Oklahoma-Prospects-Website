import { processingInclusiveCents } from "./processing-prices.js";
/** Historical seed/test fixtures only. Live prices come exclusively from club_services. */
export const NET_PRICES = {
  individual: 5000, team: 6000, field: 7500,
  prospect: 7900, "all-star": 13900, "elite-family": 19900,
  m1: 23900, m2: 38900, m3: 44900, m4: 15900, m5: 17900,
  p1: 22000, p2: 38500, p3: 74000,
  s1: 14900, s2: 6000, s3: 10000, s4: 12900, s5: 4500, s6: 15900,
  s7: 6000, s8: 10000, s9: 15000, s10: 6000, s11: 10000, s12: 10000,
} as const;
/** Posted prices include processing for all methods; no checkout surcharge.
 * Rental rates cover the minimum 30-minute unit; other products round to dollars. */
export const PRICES = Object.fromEntries(Object.entries(NET_PRICES).map(([id, net]) => [
  id, ["individual", "team", "field"].includes(id)
    ? processingInclusiveCents(net / 2, 25) * 2
    : processingInclusiveCents(net, 100),
])) as Record<keyof typeof NET_PRICES, number>;
export const YOUTH_PRODUCTS = new Set(["youth-pitching", "youth-hitting", "youth-catching", "youth-fielding"]);
export const ASSESSMENT_PRODUCTS = new Set<string>(["s1", "s4", "s9"]);
/** Owner-approved customer premium. Processing is already included in the base price. */

/** Owner-approved customer totals, including processing; not a lesson-plus-setup formula. */
export const ASSESSMENT_CUSTOMER_CENTS = { s1: 14900, s9: 14900 } as const;
Object.assign(PRICES, ASSESSMENT_CUSTOMER_CENTS);
export function dollars(id: keyof typeof PRICES) { return PRICES[id] / 100; }
export function formatMoney(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}
/** Catalog/UI amounts use dollars; route them through the shared cents formatter. */
export function formatDollars(dollars: number) {
  return formatMoney(Math.round(dollars * 100));
}
/** Retained for API compatibility; `eligibility` no longer locks any product (owner decision 2026-12-10). */
export const ASSESSMENT_LOCK_MESSAGE =
  "This option is not available for this athlete. Choose another lesson or plan, or contact the front office.";

/**
 * Owner decision 2026-12-10: no lesson, package or membership requires a completed
 * assessment, and there is no first-month assessment setup fee. An athlete's first
 * lesson doubles as the assessment at the normal lesson price. `locked` and
 * `setupCents` stay in the contract so stored orders and callers keep their shape.
 * Youth age eligibility is enforced separately (assertYouthAge).
 */
export function eligibility(kind: string, id: string, _assessmentCompleted: boolean, _firstMonthFeeCents = 0) {
  void _assessmentCompleted;
  void _firstMonthFeeCents;
  return {
    locked: false,
    // Legacy assessment lesson rows (s1/s4/s9) stay bookable while active and still
    // record a completed assessment; nothing else depends on them.
    assessment: kind === "lesson" && ASSESSMENT_PRODUCTS.has(id),
    setupCents: 0,
  };
}
export function refundCents(paidCents: number, startsAt: Date, now = new Date()) {
  if (!Number.isSafeInteger(paidCents) || paidCents < 0 || !Number.isFinite(startsAt.getTime())) throw new Error("Invalid refund.");
  const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
  return hours >= 48 ? paidCents : hours >= 24 ? Math.round(paidCents / 2) : 0;
}
