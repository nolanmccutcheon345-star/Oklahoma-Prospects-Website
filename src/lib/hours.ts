import { useEffect, useState } from "react";
import { clockLabel, facilityHoursForDay } from "./scheduling";

const TZ = "America/Chicago";

export type ClubStatus = {
  open: boolean;
  label: string;
  detail: string;
};

function zonedParts(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return {
    weekday: get("weekday"),
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

export function chicagoDateISO(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function chicagoMinutes(now = new Date()) {
  const { hour, minute } = zonedParts(now);
  return hour * 60 + minute;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function nextOpenLabel(day: number, open: boolean, mins: number) {
  const today = facilityHoursForDay(day);
  if (open) return `Booking hours · until ${clockLabel(today.close)}`;
  if (mins < today.open) return `Opens today at ${clockLabel(today.open)}`;
  const next = (day + 1) % 7;
  const label = next === 1 || next === 0 || next === 6 ? DAY_NAMES[next] : "tomorrow";
  return `Opens ${label} at ${clockLabel(facilityHoursForDay(next).open)}`;
}

export function getClubStatus(now = new Date()): ClubStatus {
  const { weekday, hour, minute } = zonedParts(now);
  const mins = hour * 60 + minute;
  const day = WEEKDAY_INDEX[weekday] ?? 1;
  const { open: openMins, close: closeMins } = facilityHoursForDay(day);
  const open = mins >= openMins && mins < closeMins;

  return {
    open,
    label: open ? "Booking hours" : "Closed",
    detail: nextOpenLabel(day, open, mins),
  };
}

export function useClubStatus() {
  const [status, setStatus] = useState(() => getClubStatus());

  useEffect(() => {
    const tick = () => setStatus(getClubStatus());
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, []);

  return status;
}

export { timeMinutes as minsFromHHMM, overlaps as rangesOverlap, slotsFor as reservationSlots } from "./scheduling";
