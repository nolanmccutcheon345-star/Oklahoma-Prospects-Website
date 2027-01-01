import type { Product } from "./contracts";
import { halfHourPriceFromExtraJson, validHalfHourPrice } from "../cage-rate";
export const CATALOG_VERSION = "2026-09-29-exact-assessment-premium";
/** Only server-loaded, active catalog amounts are authoritative. */
export function approvedProducts(rows: (Product & { extra_json?: string | null })[]): Product[] {
  return rows.filter(p => (p.active || p.id === "assessment-setup") && Number.isFinite(Number(p.price)) && Number(p.price) >= 0)
    .map(({ extra_json, ...p }) => {
      // Only cage rows carry an optional 30-minute price; other extra data stays server-side.
      const { half_hour_price: previous, ...rest } = p;
      const halfHour =
        p.kind !== "cage"
          ? undefined
          : extra_json !== undefined
            ? halfHourPriceFromExtraJson(extra_json)
            : validHalfHourPrice(previous);
      return { ...rest, price: Number(p.price), ...(halfHour !== undefined ? { half_hour_price: halfHour } : {}) };
    });
}
export function addCalendarMonth(value: Date) {
  const next = new Date(value);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, last));
  return next;
}
