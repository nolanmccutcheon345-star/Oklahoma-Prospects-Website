/**
 * Shared cage rental math used by the browser preview (pay.ts quoteCages) and the
 * server-authoritative quote (commerce/contracts.ts calculateQuote), so both agree.
 *
 * Per lane: the hourly rate is pro-rated by minutes. When the owner sets an optional
 * 30-minute price on the cage row (stored in the row's existing extra data as
 * `halfHourPrice`), a 30-minute booking costs exactly that amount; 60+ minute bookings
 * stay pro-rated at the hourly rate. With no 30-minute price set, the result is the
 * previous pro-rated amount, unchanged.
 */
export function validHalfHourPrice(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > 100000) return undefined;
  const cents = Math.round(n * 100);
  return Math.abs(cents - n * 100) < 1e-6 ? cents / 100 : undefined;
}

/** Reads the 30-minute price from a cage row's extra_json text; malformed data is ignored. */
export function halfHourPriceFromExtraJson(raw: unknown): number | undefined {
  if (typeof raw !== "string" || !raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? validHalfHourPrice((parsed as Record<string, unknown>).halfHourPrice)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Integer cents for one lane. Returns NaN for an invalid rate or duration. */
export function cageLineCents(
  hourlyPrice: number,
  minutes: number,
  halfHourPrice?: number | null,
): number {
  if (!Number.isFinite(hourlyPrice) || hourlyPrice < 0) return NaN;
  if (!Number.isInteger(minutes) || minutes <= 0) return NaN;
  const half = validHalfHourPrice(halfHourPrice);
  if (minutes === 30 && half !== undefined) return Math.round(half * 100);
  return Math.round((hourlyPrice * 100 * minutes) / 60);
}
