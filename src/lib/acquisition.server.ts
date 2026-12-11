import type { Sql } from "./db";
import { acquisitionInput, type AcquisitionInput } from "./acquisition";

/** Only accounts created within this window are attributed (first-touch for new accounts). */
export const ATTRIBUTION_WINDOW_DAYS = 30;

/**
 * Save the caller's own acquisition answer once. The user id comes from the verified
 * session, never from the request body. Existing rows are never overwritten.
 */
export async function recordAcquisitionFor(sql: Sql, userId: string, raw: AcquisitionInput) {
  const input = acquisitionInput.parse(raw);
  const firstSeen = input.firstSeenAt ? new Date(input.firstSeenAt) : null;
  const firstSeenAt =
    firstSeen &&
    firstSeen.getTime() <= Date.now() + 60_000 &&
    firstSeen.getTime() >= Date.now() - 180 * 86_400_000
      ? firstSeen.toISOString()
      : null;
  const rows = await sql<{ user_id: string }>`insert into account_acquisition
      (user_id,heard_about,utm_source,utm_medium,utm_campaign,landing_path,first_seen_at)
    select u.id,${input.heardAbout ?? null},${input.utmSource ?? null},${input.utmMedium ?? null},
      ${input.utmCampaign ?? null},${input.landingPath ?? null},${firstSeenAt}::timestamptz
    from "user" u
    where u.id=${userId} and u."disabledAt" is null
      and u."createdAt">=now()-make_interval(days=>${ATTRIBUTION_WINDOW_DAYS})
    on conflict (user_id) do nothing
    returning user_id`;
  return { recorded: rows.length === 1 };
}

/** Owner-only aggregate: new accounts and recorded sources. Counts only. */
export async function acquisitionSummaryFor(sql: Sql, days: number) {
  const [totals] = await sql<{ accounts: number; withSource: number }>`select
      count(*)::int as accounts,
      count(a.user_id)::int as "withSource"
    from "user" u left join account_acquisition a on a.user_id=u.id
    where u."createdAt">=now()-make_interval(days=>${days})`;
  const heard = await sql<{ value: string; count: number }>`select a.heard_about as value,count(*)::int as count
    from account_acquisition a join "user" u on u.id=a.user_id
    where u."createdAt">=now()-make_interval(days=>${days}) and a.heard_about is not null
    group by 1 order by 2 desc,1`;
  const sources = await sql<{ value: string; count: number }>`select a.utm_source as value,count(*)::int as count
    from account_acquisition a join "user" u on u.id=a.user_id
    where u."createdAt">=now()-make_interval(days=>${days}) and a.utm_source is not null
    group by 1 order by 2 desc,1 limit 20`;
  return {
    days,
    accounts: totals?.accounts ?? 0,
    withSource: totals?.withSource ?? 0,
    heardAbout: heard,
    utmSources: sources,
  };
}
