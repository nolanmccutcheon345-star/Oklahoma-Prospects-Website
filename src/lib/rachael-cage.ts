/** Facility-only checkout for independently paid instruction with Rachael Blake. */
export const RACHAEL_CAGE_SERVICE = "rachael-cage-60";
export const RACHAEL_COACH_ID = "c-d5ae129775a2e0118a85541172a72fd5";
export const RACHAEL_CAGE_CENTS = 3500;
export const RACHAEL_CAGE_MINUTES = 60;
export const RACHAEL_CAGE_TERMS =
  "$35 pays Prospects for one hour of cage time. Pay Coach Rachael separately for instruction. No evaluation required.";

/** Report a paid order without implying a reservation exists before it is confirmed. */
export function rachaelCagePaidMessage(amount: string, bookingConfirmed: boolean) {
  return bookingConfirmed
    ? `${amount} received for one hour of cage time. Your booking with Coach Rachael is confirmed. View it in your account. Pay Coach Rachael separately for instruction. No evaluation is required.`
    : `${amount} received for cage time, but the booking isn’t confirmed. Don’t pay again. Check your account or contact Front Office for help.`;
}

export function isRachaelCageLesson(kind: string, id: string) {
  return kind === "lesson" && id === RACHAEL_CAGE_SERVICE;
}

/** All allowed resource IDs here are runnable cages, never the fielding area. */
export function hasOneRachaelCage(resources: readonly string[]) {
  const lanes = resources.filter((id) => id.startsWith("lane:"));
  return lanes.length === 1 && /^lane:(1|2|5|6|7)$/.test(lanes[0]);
}

const STAFF_FACILITY_SERVICE = /^facility-(pitching|hitting|catching|fielding)-(30|60)$/;

/** The online amount belongs to PSA. The instructor collects their fee separately. */
export function facilityLessonTerms(kind: string, id: string) {
  if (kind !== "lesson") return null;
  if (id === RACHAEL_CAGE_SERVICE) {
    return { cents: RACHAEL_CAGE_CENTS, minutes: RACHAEL_CAGE_MINUTES, rachaelOnly: true };
  }
  const match = STAFF_FACILITY_SERVICE.exec(id);
  return match ? { cents: 4000, minutes: Number(match[2]), rachaelOnly: false } : null;
}

export function isFacilityLesson(kind: string, id: string) {
  return facilityLessonTerms(kind, id) !== null;
}

export function facilityLessonCoachAllowed(terms: NonNullable<ReturnType<typeof facilityLessonTerms>>, coachId: string | undefined) {
  return Boolean(coachId) && (coachId === RACHAEL_COACH_ID) === terms.rachaelOnly;
}

export function hasFacilityCageForSport(
  resources: readonly string[],
  sport: string | null | undefined,
) {
  if (!hasOneRachaelCage(resources)) return false;
  const cage = resources.find((resource) => resource.startsWith("lane:"));
  return sport === "softball"
    ? cage === "lane:5" || cage === "lane:6" || cage === "lane:7"
    : sport === "baseball" && (cage === "lane:1" || cage === "lane:2");
}
