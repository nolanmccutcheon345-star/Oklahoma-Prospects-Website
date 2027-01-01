import { RACHAEL_CAGE_SERVICE, facilityLessonTerms, facilityLessonCoachAllowed } from "../rachael-cage";
import { availableOperationalServices } from "../coordinator/organization-services.server";
import {
  operationalCoachAvailability,
  operationalPersonSettings,
} from "../operational-person.server";
import type { Product } from "./contracts";
import type { Sql } from "../db";
import type { Availability, Coach } from "../pd/types";
import { coachHasBookingWindow } from "./availability";
import { newCoachId } from "../coach-id.server";

/** Picker eligibility combines admin service assignments with usable recurring availability. */
export async function coachesWithAvailability(
  sql: Sql,
  roster: Coach[],
  availability: Availability[],
  services: Pick<Product, "id" | "minutes" | "discipline">[],
) {
  services = await availableOperationalServices(sql, services);
  const operational = await operationalCoachAvailability(sql, roster, availability);
  return (await bookableCoaches(sql, operational.coaches)).flatMap((coach) => {
    const offered = services.filter(
      (service) =>
        coach.serviceIds.includes(service.id) &&
        coachHasBookingWindow(operational.availability, coach.id, service.minutes),
    );
    return offered.length
      ? [
          {
            ...coach,
            serviceIds: offered.map((service) => service.id),
            specialties: [...new Set(offered.map((service) => service.discipline))],
          },
        ]
      : [];
  });
}

/** Active admin service assignments are instructor authority. Disabling an instructor clears offerings atomically. */
export async function bookableCoaches(
  sql: Sql,
  roster: Coach[],
  options: { operational?: boolean } = {},
) {
  const settings = options.operational === false ? [] : await operationalPersonSettings(sql);
  const rows = await sql<{
    id: string;
    name: string;
    email: string;
    service_ids: string[];
    specialties: string[];
    user_id: string;
  }>`
    select staff.id, staff.name, staff.email,staff.user_id,
      array_agg(service.id order by service.sort_order, service.id) as service_ids,
      array_agg(distinct service.discipline) as specialties
    from club_staff staff
    join club_staff_services offer on offer.staff_id=staff.id
    join club_services service on service.id=offer.service_id
    left join "user" account on account.id=staff.user_id or (staff.user_id='' and lower(trim(account.email))=lower(trim(staff.email)))
    where staff.active=true and staff.email<>''
      and (account.id is null or account."disabledAt" is null)
      and service.active=true and service.kind='lesson'
      and ((service.id<>${RACHAEL_CAGE_SERVICE} and service.id !~ '^facility-(pitching|hitting|catching|fielding)-(30|60)$') or offer.profit_split=0)
    group by staff.id, staff.name, staff.email order by staff.name, staff.id`;
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const email = row.email.trim().toLowerCase();
    const coach = roster.find((c) => c.email.trim().toLowerCase() === email);
    // Same identifier as first-sign-in provisioning; existing schedule IDs stay intact.
    const id = coach?.id || newCoachId(email);
    const setting = settings.find(
      (s) => s.coach_id === id || (row.user_id && s.user_id === row.user_id),
    );
    if (coach?.active === false || seen.has(id) || setting?.directory_active === false) return [];
    const serviceIds = row.service_ids.filter((serviceId) => {
      const facility = facilityLessonTerms("lesson", serviceId);
      return !setting?.unavailable_service_ids.includes(serviceId) &&
        (!facility || facilityLessonCoachAllowed(facility, id));
    });
    if (!serviceIds.length) return [];
    seen.add(id);
    return [{ id, name: row.name, serviceIds, specialties: row.specialties }];
  });
}

export async function requireCoachService(
  sql: Sql,
  roster: Coach[],
  coachId: string | undefined,
  serviceId: string,
  options: { operational?: boolean } = {},
) {
  const coach = (await bookableCoaches(sql, roster, options)).find((c) => c.id === coachId);
  if (!coach?.serviceIds.includes(serviceId))
    throw new Error("This coach is not assigned to this service. Choose an available coach.");
  return coach;
}

/** Run inside the staff-save transaction so invalid assignments cannot erase existing ones. */
export async function replaceCoachServices(
  sql: Sql,
  staffId: string,
  offerings: { serviceId: string; profitSplit: number }[],
) {
  const ids = offerings.map((o) => o.serviceId);
  if (new Set(ids).size !== ids.length) throw new Error("Choose each service once.");
  const services = await sql<{
    id: string;
  }>`select id from club_services where id=any(${ids}::text[]) and kind='lesson'`;
  if (services.length !== ids.length)
    throw new Error("Choose existing lesson services for this coach.");
  if (
    offerings.some(
      (o) => !Number.isInteger(o.profitSplit) || o.profitSplit < 0 || o.profitSplit > 100,
    )
  )
    throw new Error("Coach shares must be whole percentages from 0 to 100.");
  await sql`delete from club_staff_services where staff_id=${staffId}`;
  for (const offer of offerings)
    await sql`insert into club_staff_services(staff_id,service_id,profit_split) values(${staffId},${offer.serviceId},${offer.profitSplit})`;
}
