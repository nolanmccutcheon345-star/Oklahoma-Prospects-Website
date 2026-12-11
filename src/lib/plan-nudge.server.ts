import { clubIdentity } from "./identity.server";
import { getSql, type Sql } from "./db";
import type { PlanNudgeSignal } from "./plan-nudge";

/**
 * Display-only signal for the payment confirmation page: after a household's first
 * paid lesson, or its second paid individual cage booking in 30 days, report what is
 * needed to show the plan or pass that would have covered it. Never changes an order,
 * quote, credit or price. Counts only orders in the same payment environment, so
 * sandbox tests never prompt production families (and vice versa).
 */
export async function planNudgeFor(
  sql: Sql,
  billingHouseholdIds: string[],
  orderId: string,
): Promise<PlanNudgeSignal | null> {
  if (!billingHouseholdIds.length) return null;
  const [order] = await sql<{
    kind: string;
    product_id: string;
    status: string;
    payment_environment: string | null;
    household_id: string;
  }>`select kind,product_id,status,payment_environment,household_id from commerce_orders
    where id=${orderId} and household_id=any(${billingHouseholdIds}::text[])`;
  if (!order || order.status !== "paid") return null;
  const env = order.payment_environment;
  // A household that already bought a pass or plan recently does not need the prompt.
  const [plan] = await sql<{ found: boolean }>`select exists(select 1 from commerce_orders
      where household_id=${order.household_id} and status='paid'
        and kind=${order.kind === "lesson" ? "membership" : "cage-plan"}
        and payment_environment is not distinct from ${env}
        and created_at>=now()-interval '35 days') as found`;
  if (plan?.found) return null;
  if (order.kind === "lesson") {
    const [count] = await sql<{ n: number }>`select count(*)::int as n from commerce_orders
      where household_id=${order.household_id} and status='paid' and kind='lesson'
        and payment_environment is not distinct from ${env}`;
    return count?.n === 1 ? { kind: "lesson", productId: order.product_id } : null;
  }
  if (order.kind === "cage" && order.product_id === "individual") {
    // Household cage passes cover individual cages only (not team cages or the fielding area).
    const [usage] = await sql<{ bookings: number; lane_minutes: number }>`select
        count(distinct o.id)::int as bookings,
        coalesce(sum(extract(epoch from (b.ends_at-b.starts_at))/60 *
          (select count(*) from jsonb_array_elements_text(b.resources) r where r like 'lane:%')),0)::int as lane_minutes
      from commerce_orders o join booking_records b on b.order_id=o.id
      where o.household_id=${order.household_id} and o.status='paid' and o.kind='cage'
        and o.product_id='individual' and b.status in ('confirmed','completed')
        and o.payment_environment is not distinct from ${env}
        and o.created_at>=now()-interval '30 days'`;
    return usage && usage.bookings >= 2 && usage.lane_minutes > 0
      ? { kind: "cage", bookings: usage.bookings, laneMinutes: usage.lane_minutes }
      : null;
  }
  return null;
}

export async function planNudge(userId: string, orderId: string) {
  const me = await clubIdentity(userId);
  return planNudgeFor(await getSql(), me.billingHouseholdIds, orderId);
}
