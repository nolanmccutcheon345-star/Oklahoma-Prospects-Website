import { getSql, type Sql } from "./db";
import { resolveIdentity } from "./identity.server";
import { hasPublicRosterConsent } from "./roster-consent";
import type { ClubRecord } from "./teams/types";
import { acquisitionSummaryFor } from "./acquisition.server";
import {
  buildUtilization,
  utilizationRange,
  UTILIZATION_RESOURCES,
  type OccupancyCell,
} from "./utilization";
import { chicagoInstant } from "./scheduling";

/**
 * Lane occupancy (five-minute cells) by Central weekday and hour for complete days
 * in [from, toExclusive). Confirmed or completed bookings only; sandbox orders and
 * active facility blocks (closures) are excluded. Read-only aggregate.
 */
export async function laneOccupancyCells(sql: Sql, from: string, toExclusive: string) {
  return sql<OccupancyCell>`select
      extract(dow from o.slot_at at time zone 'America/Chicago')::int as dow,
      extract(hour from o.slot_at at time zone 'America/Chicago')::int as hour,
      count(*)::int as cells
    from booking_occupancy o
    join booking_records b on b.id=o.booking_id
    left join commerce_orders c on c.id=b.order_id
    where o.resource_id=any(${UTILIZATION_RESOURCES}::text[])
      and b.status in ('confirmed','completed')
      and (b.order_id is null or c.payment_environment='production')
      and not exists (select 1 from facility_blocks f where f.booking_id=b.id and f.cancelled_at is null)
      and o.slot_at>=${chicagoInstant(from, "00:00").toISOString()}
      and o.slot_at<${chicagoInstant(toExclusive, "00:00").toISOString()}
    group by 1,2`;
}
export async function utilizationFor(sql: Sql, days: number, now = new Date()) {
  const { from, toExclusive } = utilizationRange(days, now);
  return buildUtilization(await laneOccupancyCells(sql, from, toExclusive), days, now);
}

export function rosterPublicationCounts(club: ClubRecord | null) {
  const counts = { active: 0, published: 0, withheld: 0, revoked: 0, withdrawn: 0 };
  for (const team of club && !club._demo ? club.teams : []) {
    if (team.closed) continue;
    for (const player of team.roster) {
      if (player.withdrawn) {
        counts.withdrawn++;
        continue;
      }
      counts.active++;
      if (hasPublicRosterConsent(player.rosterConsent)) counts.published++;
      else {
        counts.withheld++;
        if (player.rosterConsent?.revokedAt) counts.revoked++;
      }
    }
  }
  return counts;
}
export async function operationsHealthFor(sql: Sql, userId: string) {
  if ((await resolveIdentity(sql, userId)).role !== "admin")
    throw new Error("Owner access required.");
  const [clubs, outcomes, queues] = await Promise.all([
    sql<{
      payload: ClubRecord | string;
      demo: boolean;
    }>`select payload,demo from club_state where id='oklahoma-prospects'`,
    sql<{ tryouts: number; paidOrders: number; bookings: number }>`select
      (select count(*)::int from club_requests where kind='tryout' and created_at>=now()-interval '30 days') as tryouts,
      (select count(*)::int from commerce_orders where status='paid' and payment_environment='production' and created_at>=now()-interval '30 days') as "paidOrders",
      (select count(*)::int from booking_records b join commerce_orders o on o.id=b.order_id where b.status in ('confirmed','completed') and o.payment_environment='production' and b.created_at>=now()-interval '30 days') as bookings`,
    sql<{ paymentReview: number; pendingEvents: number; pendingRefunds: number }>`select
      (select count(*)::int from commerce_orders where status='payment_review' and payment_environment='production') as "paymentReview",
      (select count(*)::int from square_events where status='pending' and environment='production') as "pendingEvents",
      (select count(*)::int from commerce_refunds r join square_payments p on p.id=r.square_payment_id where r.status in ('pending','unknown') and p.environment='production') as "pendingRefunds"`,
  ]);
  const now = new Date();
  const [utilization30, utilization90, sources30, sources90] = await Promise.all([
    utilizationFor(sql, 30, now),
    utilizationFor(sql, 90, now),
    acquisitionSummaryFor(sql, 30),
    acquisitionSummaryFor(sql, 90),
  ]);
  const row = clubs[0];
  const club =
    row && !row.demo
      ? typeof row.payload === "string"
        ? (JSON.parse(row.payload) as ClubRecord)
        : row.payload
      : null;
  console.info("Owner operational summary viewed", { actorId: userId });
  return {
    checkedAt: new Date().toISOString(),
    roster: rosterPublicationCounts(club),
    outcomes: outcomes[0],
    queues: queues[0],
    utilization: { last30: utilization30, last90: utilization90 },
    acquisition: { last30: sources30, last90: sources90 },
  };
}
export async function operationsHealth(userId: string) {
  return operationsHealthFor(await getSql(), userId);
}
