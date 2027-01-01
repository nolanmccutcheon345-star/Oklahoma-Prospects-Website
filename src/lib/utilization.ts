import { BOOKABLE_LANES } from "./club";
import { CLUB_TIME_ZONE, facilityHoursForDay } from "./scheduling";

/** Every rentable space (lanes 3–4 book together as one fielding area). */
export const UTILIZATION_RESOURCES = BOOKABLE_LANES.map((lane) => `lane:${lane.id}`);
export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type OccupancyCell = { dow: number; hour: number; cells: number };
export type UtilizationSlot = {
  dow: number;
  hour: number;
  bookedHours: number;
  openHours: number;
};
export type UtilizationWindow = {
  days: number;
  /** First and last Central calendar dates included (complete days, ending yesterday). */
  from: string;
  to: string;
  resources: number;
  bookedHours: number;
  openHours: number;
  /** Booked lane-hours that fall outside posted hours (events, staff blocks). */
  outsideHoursBooked: number;
  byWeekday: { dow: number; bookedHours: number; openHours: number }[];
  slots: UtilizationSlot[];
};

function chicagoDateString(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CLUB_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** The `days` complete Central calendar days before today: [from, toExclusive). */
export function utilizationRange(days: number, now = new Date()) {
  const toExclusive = chicagoDateString(now);
  return { from: addDays(toExclusive, -days), toExclusive };
}
/** Minutes of posted facility hours that fall inside clock hour `hour` on weekday `dow`. */
export function openMinutesInHour(dow: number, hour: number) {
  const { open, close } = facilityHoursForDay(dow);
  return Math.max(0, Math.min(close, (hour + 1) * 60) - Math.max(open, hour * 60));
}
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Booked lane-hours ÷ open lane-hours by weekday and hour. `cells` are five-minute
 * occupancy cells (booking_occupancy) grouped by Central weekday and hour.
 */
export function buildUtilization(
  cells: OccupancyCell[],
  days: number,
  now = new Date(),
  resources = UTILIZATION_RESOURCES.length,
): UtilizationWindow {
  const { from, toExclusive } = utilizationRange(days, now);
  const dayCounts = Array.from({ length: 7 }, () => 0);
  for (let d = from; d < toExclusive; d = addDays(d, 1))
    dayCounts[new Date(`${d}T12:00:00Z`).getUTCDay()]++;
  const booked = new Map<string, number>();
  for (const c of cells) booked.set(`${c.dow}:${c.hour}`, (booked.get(`${c.dow}:${c.hour}`) ?? 0) + c.cells);
  const slots: UtilizationSlot[] = [];
  let outside = 0;
  for (let dow = 0; dow < 7; dow++)
    for (let hour = 0; hour < 24; hour++) {
      const openHours = (dayCounts[dow] * openMinutesInHour(dow, hour) * resources) / 60;
      const bookedHours = ((booked.get(`${dow}:${hour}`) ?? 0) * 5) / 60;
      if (openHours > 0) slots.push({ dow, hour, bookedHours: round(bookedHours), openHours: round(openHours) });
      else outside += bookedHours;
    }
  const byWeekday = WEEKDAY_NAMES.map((_, dow) => {
    const day = slots.filter((s) => s.dow === dow);
    return {
      dow,
      bookedHours: round(day.reduce((n, s) => n + s.bookedHours, 0)),
      openHours: round(day.reduce((n, s) => n + s.openHours, 0)),
    };
  });
  return {
    days,
    from,
    to: addDays(toExclusive, -1),
    resources,
    bookedHours: round(slots.reduce((n, s) => n + s.bookedHours, 0)),
    openHours: round(slots.reduce((n, s) => n + s.openHours, 0)),
    outsideHoursBooked: round(outside),
    byWeekday,
    slots,
  };
}
export function utilizationPercent(booked: number, open: number) {
  return open > 0 ? Math.round((booked / open) * 1000) / 10 : null;
}
