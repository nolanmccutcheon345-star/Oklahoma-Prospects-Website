import { calculateMembershipValue } from "./membership-value";
import type { PublicCatalog } from "./ops";
import { formatMoney } from "./pricing";

export type PlanNudgeSignal =
  | { kind: "lesson"; productId: string }
  | { kind: "cage"; bookings: number; laneMinutes: number };

export type PlanSuggestion = {
  kind: "cage-plan" | "membership";
  planId: string;
  planName: string;
  headline: string;
  detail: string;
  note: string;
};

const cents = (dollars: number) => Math.round(dollars * 100);
const hours = (minutes: number) => {
  const h = minutes / 60;
  return `${Number.isInteger(h) ? h : h.toFixed(1)} ${h === 1 ? "hour" : "hours"}`;
};

/**
 * Pick the pass or plan that would have covered what the family just booked, using
 * live published catalog prices and the site's shared membership value math.
 * Returns null when no published option is actually cheaper. Display only.
 */
export function planSuggestion(
  catalog: Pick<PublicCatalog, "cages" | "cagePlans" | "lessons" | "memberships">,
  signal: PlanNudgeSignal,
): PlanSuggestion | null {
  if (signal.kind === "cage") {
    const dropIn = catalog.cages.find((c) => c.id === "individual");
    if (!dropIn || !/hour|hr/i.test(dropIn.unit) || !(dropIn.price > 0)) return null;
    const plans = catalog.cagePlans
      .filter((p) => p.hours > 0 && p.price > 0)
      .sort((a, b) => a.price - b.price);
    const plan = plans.find((p) => p.hours * 60 >= signal.laneMinutes) ?? plans.at(-1);
    if (!plan) return null;
    const covered = Math.min(signal.laneMinutes, plan.hours * 60);
    const value = calculateMembershipValue({
      monthlyPriceCents: cents(plan.price),
      monthlyMinutes: covered,
      dropInRateCents: cents(dropIn.price),
    });
    const included = calculateMembershipValue({
      monthlyPriceCents: cents(plan.price),
      monthlyMinutes: plan.hours * 60,
      dropInRateCents: cents(dropIn.price),
    });
    if (!value || !included || included.savingsCents <= 0) return null;
    const base = `You've booked ${hours(signal.laneMinutes)} of cage time in the last 30 days.`;
    return {
      kind: "cage-plan",
      planId: plan.id,
      planName: plan.name,
      headline:
        value.savingsCents > 0
          ? `${plan.name} would have saved you ${formatMoney(value.savingsCents)}`
          : `Booking regularly? Look at ${plan.name}`,
      detail:
        value.savingsCents > 0
          ? `${base} At the drop-in rate that's ${formatMoney(value.dropInEquivalentCents)}; ${plan.name} includes ${hours(plan.hours * 60)} a month for ${formatMoney(cents(plan.price))}.`
          : `${base} ${plan.name} includes ${hours(plan.hours * 60)} a month for ${formatMoney(cents(plan.price))}, ${formatMoney(included.effectiveHourlyRateCents)} per included hour vs ${formatMoney(cents(dropIn.price))} drop-in.`,
      note: "Compared with the current individual cage rate. Household use; subject to availability.",
    };
  }
  const lesson = catalog.lessons.find((l) => l.id === signal.productId);
  if (!lesson || !(lesson.price > 0) || !(lesson.minutes > 0)) return null;
  const options = catalog.memberships
    .filter(
      (m) =>
        m.lessons > 0 &&
        m.minutes === lesson.minutes &&
        m.price > 0 &&
        !/group/i.test(`${m.name} ${m.detail}`),
    )
    .map((m) => ({
      m,
      value: calculateMembershipValue({
        monthlyPriceCents: cents(m.price),
        monthlyMinutes: m.lessons * m.minutes,
        dropInRateCents: cents(lesson.price),
        rateMinutes: lesson.minutes,
      }),
    }))
    .filter((o) => o.value && o.value.savingsCents > 0)
    .sort((a, b) => a.m.price - b.m.price);
  const best = options[0];
  if (!best?.value) return null;
  return {
    kind: "membership",
    planId: best.m.id,
    planName: best.m.name,
    headline: `Training weekly? ${best.m.name} saves ${formatMoney(best.value.savingsCents)} a month`,
    detail: `${best.m.name} includes ${best.m.lessons} coached ${best.m.minutes}-minute sessions a month for ${formatMoney(cents(best.m.price))}. The same ${best.m.lessons} single lessons cost ${formatMoney(best.value.dropInEquivalentCents)} at ${formatMoney(cents(lesson.price))} each.`,
    note: "Compared with the current single-lesson price. Plans renew monthly.",
  };
}
