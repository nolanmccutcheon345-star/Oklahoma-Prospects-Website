import { cageIncludedMinutes, calculateMembershipValue } from "./membership-value";
import {
  readServicePresentation,
  currentCageBenefit,
  type ServicePresentation,
} from "./service-presentation";
import type { PurchaseAvailability } from "./purchase-availability";
import { publishedServices } from "./public-services";
import { formatMoney, eligibility } from "./pricing";
import { validHalfHourPrice } from "./cage-rate";
import { createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { DEVELOPMENT_PLANS, type LessonService } from "@/lib/catalog";
import type { ClubRole } from "@/lib/club-data";
import { getSql, type Sql } from "@/lib/db";
import { isOwnerEmail } from "@/lib/owners";
import { clubIdentity } from "./identity.server";
import { publicLessonDiscipline } from "./public-labels";
import {
  accountInput,
  lessonTermIdInput,
  serviceInput,
  staffInput,
  deactivateAccountInput,
} from "./ops-contracts";

export type ServiceKind =
  "lesson" | "package" | "membership" | "cage" | "cage_plan" | "fee" | "team_plan";

export const SERVICE_KINDS: { id: ServiceKind; label: string }[] = [
  { id: "fee", label: "Fee" },
  { id: "team_plan", label: "Team monthly plan (office invoiced)" },
  { id: "lesson", label: "Lesson" },
  { id: "package", label: "Package" },
  { id: "membership", label: "Lesson membership" },
  { id: "cage", label: "Cage rental" },
  { id: "cage_plan", label: "Cage membership" },
];

export type ClubService = {
  presentation?: ServicePresentation;
  presentationRevision?: number;
  id: string;
  kind: ServiceKind;
  name: string;
  discipline: string;
  price: number;
  minutes: number;
  purpose: string;
  entry: boolean;
  group_session: boolean;
  requires_assessment: boolean;
  credits: number;
  remote: number;
  expires_days: number;
  hours: number;
  featured: boolean;
  detail: string;
  includes: string[];
  unit: string;
  lanes: string;
  period: string;
  hourly: string;
  bestFor: string;
  savings: string;
  perks: string[];
  /** Optional owner-set 30-minute price for a cage row; unset = pro-rated hourly. */
  halfHourPrice?: number;
  active: boolean;
  sort_order: number;
};

export type ServiceInput = {
  presentation?: ServicePresentation;
  presentationRevision?: number;
  operationalDraftRevision?: number;
  operationalDraftConfirmed?: true;
  basisVersion?: number;
  id?: string;
  kind: ServiceKind;
  name: string;
  discipline: string;
  price: number;
  minutes: number;
  purpose: string;
  entry: boolean;
  group_session: boolean;
  requires_assessment: boolean;
  credits: number;
  remote: number;
  expires_days: number;
  hours: number;
  featured: boolean;
  detail: string;
  includes: string[];
  unit: string;
  lanes: string;
  period: string;
  hourly: string;
  bestFor: string;
  savings: string;
  perks: string[];
  /** Cage rows only: 30-minute price in dollars; null/0/absent = pro-rate the hourly price. */
  halfHourPrice?: number | null;
  active: boolean;
  sort_order?: number;
};

export type StaffOffering = {
  service_id: string;
  service_name: string;
  kind: string;
  profit_split: number;
};

export type ClubStaff = {
  id: string;
  user_id: string;
  name: string;
  email: string;
  phone: string;
  role: ClubRole;
  access_notes: string;
  active: boolean;
  offerings: StaffOffering[];
};

export type StaffInput = {
  basisVersion?: number;
  id?: string;
  name: string;
  email: string;
  phone: string;
  role: ClubRole;
  access_notes: string;
  active: boolean;
  createLogin?: boolean;
  password?: string;
  offerings?: { serviceId: string; profitSplit: number }[];
};

export type ClubAccount = {
  instructor?: boolean;
  status?: "active" | "inactive" | "invited";
  assignments?: string;
  expires_at?: string;
  user_id: string;
  name: string;
  email: string;
  role: ClubRole;
  player_name: string;
  assessment_complete: boolean;
  owner: boolean;
};

export type AccountInput = {
  userId?: string;
  name: string;
  email: string;
  role: ClubRole;
  playerName: string;
  password?: string;
};

export type PublicCatalog = {
  purchaseAvailability?: PurchaseAvailability;
  setupFee: number;
  teamPlans: ClubService[];
  lessons: LessonService[];
  packages: {
    id: string;
    name: string;
    credits: number;
    minutes: number;
    price: number;
    expiresDays: number;
  }[];
  memberships: {
    id: string;
    name: string;
    price: number;
    lessons: number;
    minutes: number;
    remote: number;
    detail: string;
    includes: string[];
    tier?: string;
    featured: boolean;
  }[];
  cages: {
    id: string;
    name: string;
    price: number;
    unit: string;
    summary: string;
    lanes: string;
    /** Exact price of a 30-minute booking when the owner set one. */
    halfHourPrice?: number;
  }[];
  cagePlans: {
    presentation?: ServicePresentation;
    comparisonNote?: string;
    id: string;
    name: string;
    price: number;
    period: string;
    hours: number;
    hourly: string;
    bestFor: string;
    savings: string;
    featured: boolean;
    perks: string[];
  }[];
};

type ServiceRow = {
  presentation?: unknown;
  presentation_revision?: number;
  id: string;
  kind: string;
  name: string;
  discipline: string;
  price: number | string;
  minutes: number | string;
  purpose: string;
  entry: boolean | string;
  group_session: boolean | string;
  requires_assessment: boolean | string;
  credits: number | string;
  remote: number | string;
  expires_days: number | string;
  hours: number | string;
  featured: boolean | string;
  detail: string;
  includes_json: string;
  extra_json: string;
  active: boolean | string;
  sort_order: number | string;
};

function asInt(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function asBool(value: unknown) {
  return value === true || value === "t" || value === "true" || value === 1 || value === "1";
}

function asKind(value: string): ServiceKind {
  if (
    value === "lesson" ||
    value === "package" ||
    value === "membership" ||
    value === "cage" ||
    value === "cage_plan" ||
    value === "fee" ||
    value === "team_plan"
  ) {
    return value;
  }
  return "lesson";
}

function asRole(value: string, email: string): ClubRole {
  void email;
  if (value === "player" || value === "parent" || value === "coach" || value === "admin") {
    return value;
  }
  return "parent";
}

function asStaffRole(value: string): ClubRole {
  if (value === "admin" || value === "coach" || value === "parent" || value === "player") {
    return value;
  }
  return "coach";
}

function parseStringList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return parsed.map((item) => String(item)).filter(Boolean);
  } catch {
    /* plain text */
  }
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseExtra(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function extraList(extra: Record<string, unknown>, key: string): string[] {
  const value = extra[key];
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === "string") return parseStringList(value);
  return [];
}

function extraText(extra: Record<string, unknown>, key: string) {
  const value = extra[key];
  return typeof value === "string" ? value : "";
}

function mapService(row: ServiceRow): ClubService {
  const extra = parseExtra(row.extra_json || "{}");
  return {
    id: row.id,
    ...(row.kind === "cage_plan"
      ? {
          presentation: readServicePresentation(row.presentation),
          presentationRevision: Number(row.presentation_revision || 0),
        }
      : {}),
    kind: asKind(row.kind),
    name: row.name,
    discipline: row.discipline || "",
    price: Math.round(Number(row.price) * 100) / 100,
    minutes: asInt(row.minutes),
    purpose: row.purpose || "",
    entry: asBool(row.entry),
    group_session: asBool(row.group_session),
    requires_assessment: asBool(row.requires_assessment),
    credits: asInt(row.credits),
    remote: asInt(row.remote),
    expires_days: asInt(row.expires_days),
    hours: asInt(row.hours),
    featured: asBool(row.featured),
    detail: row.detail || "",
    includes: parseStringList(row.includes_json || "[]"),
    unit: extraText(extra, "unit"),
    lanes: extraText(extra, "lanes"),
    period: extraText(extra, "period"),
    hourly: extraText(extra, "hourly"),
    bestFor: extraText(extra, "bestFor"),
    savings: extraText(extra, "savings"),
    perks: extraList(extra, "perks"),
    ...(row.kind === "cage" && validHalfHourPrice(extra.halfHourPrice) !== undefined
      ? { halfHourPrice: validHalfHourPrice(extra.halfHourPrice) }
      : {}),
    active: asBool(row.active),
    sort_order: asInt(row.sort_order),
  };
}

export function defaultCoachSplit(service: {
  kind: string;
  name: string;
  group_session: boolean;
  entry: boolean;
}) {
  if (service.kind !== "lesson") return 0;
  if (service.group_session || /group/i.test(service.name)) return 50;
  if (/remote/i.test(service.name)) return 65;
  if (service.entry || /assess|lab/i.test(service.name)) return 55;
  return 60;
}

function toLesson(row: ClubService): LessonService {
  const discipline = publicLessonDiscipline(row);
  return {
    id: row.id,
    name: row.name,
    discipline,
    price: row.price,
    minutes: row.minutes,
    purpose: row.purpose,
    entry: row.entry,
    group: row.group_session,
    coachSplit: defaultCoachSplit(row),
    requiresAssessment: eligibility("lesson", row.id, false).locked,
  };
}

export function buildPublicCatalog(rows: ClubService[]): PublicCatalog {
  const active = rows.filter(
    (row) => row.active && readServicePresentation(row.presentation).status === "published",
  );
  const lessons = active.filter((row) => row.kind === "lesson");
  const packages = active.filter((row) => row.kind === "package");
  const memberships = active.filter((row) => row.kind === "membership");
  const cages = active.filter((row) => row.kind === "cage");
  const cagePlans = active.filter((row) => row.kind === "cage_plan");

  return {
    // The first-month assessment setup fee was retired (owner decision 2026-12-10).
    setupFee: 0,
    teamPlans: active.filter((r) => r.kind === "team_plan"),
    lessons: lessons.map(toLesson),
    packages: packages.map((r) => ({
      id: r.id,
      name: r.name,
      credits: r.credits,
      minutes: r.minutes,
      price: r.price,
      expiresDays: r.expires_days,
    })),
    memberships: memberships.map((r) => ({
      id: r.id,
      name: r.name,
      price: r.price,
      lessons: r.credits,
      minutes: r.minutes,
      remote: r.remote,
      detail: r.detail || r.purpose,
      includes: r.includes,
      tier: DEVELOPMENT_PLANS.find((p) => p.id === r.id)?.tier,
      featured: r.featured,
    })),
    cages: cages.map((r) => ({
      id: r.id,
      name: r.name,
      price: r.price,
      unit: r.unit || "/ hour",
      summary: r.purpose || r.detail,
      lanes: r.lanes,
      ...(r.halfHourPrice !== undefined ? { halfHourPrice: r.halfHourPrice } : {}),
    })),
    cagePlans: cagePlans.map((r) => {
      const presentation = readServicePresentation(r.presentation);
      const includedMinutes = cageIncludedMinutes(r.credits);
      const monthlyMinutes =
        presentation.calculationBasis === "assumed"
          ? presentation.assumedMonthlyMinutes
          : includedMinutes;
      // Household cage credits cannot redeem team cages or the combined fielding area.
      const comparison = cages.find(
        (c) =>
          c.id === presentation.comparisonResourceId && c.id === "individual" && c.minutes === 60,
      );
      const validUsage = monthlyMinutes > 0 && monthlyMinutes <= includedMinutes;
      const value =
        validUsage && comparison
          ? calculateMembershipValue({
              monthlyPriceCents: Math.round(r.price * 100),
              monthlyMinutes,
              dropInRateCents: Math.round(comparison.price * 100),
            })
          : null;
      const effective =
        includedMinutes > 0
          ? calculateMembershipValue({
              monthlyPriceCents: Math.round(r.price * 100),
              monthlyMinutes: includedMinutes,
              dropInRateCents: 0,
            })
          : null;
      const perks =
        (r.presentationRevision || 0) > 0 || presentation.benefits.length
          ? presentation.benefits.map((b) => b.text)
          : r.perks.length
            ? r.perks
            : r.includes;
      return {
        id: r.id,
        name: r.name,
        price: r.price,
        period: "/ month",
        hours: includedMinutes / 60,
        presentation,
        hourly:
          presentation.showEffectiveRate && effective
            ? `${formatMoney(effective.effectiveHourlyRateCents)} / included hour`
            : "",
        bestFor: r.purpose || r.bestFor,
        savings:
          presentation.showSavings && value && value.savingsCents > 0
            ? `${presentation.calculationBasis === "assumed" ? "Potential savings" : "Save"} ${formatMoney(value.savingsCents)} / month`
            : "",
        comparisonNote:
          presentation.showSavings && value && value.savingsCents > 0
            ? `Compared with ${monthlyMinutes / 60} hours at the current individual cage rate. ${presentation.calculationBasis === "assumed" ? "Assumes this monthly usage." : "Uses all included hours."} Subject to availability.`
            : "",
        featured: r.featured,
        perks: perks.map(currentCageBenefit),
      };
    }),
  };
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

function newId(prefix: string, name: string) {
  const slug = slugify(name) || "item";
  return `${prefix}-${slug}-${Date.now().toString(36)}`;
}

async function requireAdmin(userId: string) {
  const me = await clubIdentity(userId);
  if (me.role !== "admin") throw new Error("Front office only.");
  return me;
}

export async function loadServices(sql: Sql) {
  const rows = await sql<ServiceRow>`
    select id, kind, name, discipline, price, minutes, purpose, entry, group_session,
           requires_assessment, credits, remote, expires_days, hours, featured, detail,
           includes_json, extra_json, active, sort_order, presentation, presentation_revision
    from club_services
    order by sort_order, name
  `;
  return rows.map(mapService);
}

export const getServices = createServerFn({ method: "GET" }).handler(async () => {
  const sql = await getSql();
  // Signed-out callers must never receive inactive or unpublished catalog items.
  // Office editors use their authenticated mutation/editor paths, not this public API.
  const { availableOperationalServices } =
    await import("./coordinator/organization-services.server");
  return publishedServices(await availableOperationalServices(sql, await loadServices(sql)));
});

export const getAdminServices = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireAdmin(context.userId);
    return loadServices(await getSql());
  });

export const getPurchaseAvailability = createServerFn({ method: "GET" }).handler(
  async (): Promise<PurchaseAvailability> => {
    const { squarePublicConfig, ensureOwnerLaunchCatalog } =
      await import("./commerce/square.server");
    const config = squarePublicConfig();
    let unavailableProductIds: string[] = [];
    if (config?.environment === "production" && config.checkoutScope === "all") {
      try {
        unavailableProductIds =
          (await ensureOwnerLaunchCatalog())?.filter((p) => !p.ready).map((p) => p.id) || [];
      } catch {
        unavailableProductIds = [
          "prospect",
          "all-star",
          "elite-family",
          "m1",
          "m2",
          "m3",
          "m4",
          "m5",
        ];
      }
    }
    return { ready: true, scope: config?.checkoutScope ?? "disabled", unavailableProductIds };
  },
);

export const loadPublicCatalog = createServerOnlyFn(async () => {
  const sql = await getSql();
  const { availableOperationalServices } =
    await import("./coordinator/organization-services.server");
  return buildPublicCatalog(await availableOperationalServices(sql, await loadServices(sql)));
});

export const getPublicCatalogSnapshot = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { publicRequest } = await import("./public-request");
    return { catalog: await publicRequest(loadPublicCatalog()), failed: false as const };
  } catch {
    return { catalog: null, failed: true as const };
  }
});

/** Owner catalog changes approve future lesson terms in the same transaction. */
export const saveService = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(serviceInput)
  .handler(async ({ context, data }) => {
    const { saveServiceFor } = await import("./ops-owner.server");
    return saveServiceFor(await getSql(), context.userId, data);
  });

export const deleteService = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(lessonTermIdInput)
  .handler(async ({ context, data }) => {
    const { deleteServiceFor } = await import("./ops-owner.server");
    return deleteServiceFor(await getSql(), context.userId, data);
  });

async function loadStaff(sql: Sql): Promise<ClubStaff[]> {
  const staff = await sql<{
    id: string;
    user_id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    access_notes: string;
    active: boolean | string;
  }>`
    select id, user_id, name, email, phone, role, access_notes, active
    from club_staff
    order by name
  `;
  const offerings = await sql<{
    staff_id: string;
    service_id: string;
    profit_split: number | string;
    service_name: string;
    kind: string;
  }>`
    select s.staff_id, s.service_id, s.profit_split,
           coalesce(c.name, s.service_id) as service_name,
           coalesce(c.kind, '') as kind
    from club_staff_services s
    left join club_services c on c.id = s.service_id
    order by c.sort_order, c.name
  `;
  return staff.map((row) => ({
    id: row.id,
    user_id: row.user_id || "",
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: asStaffRole(row.role),
    access_notes: row.access_notes || "",
    active: asBool(row.active),
    offerings: offerings
      .filter((item) => item.staff_id === row.id)
      .map((item) => ({
        service_id: item.service_id,
        service_name: item.service_name,
        kind: item.kind,
        profit_split: asInt(item.profit_split),
      })),
  }));
}

export const listStaff = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    return loadStaff(sql);
  });

async function upsertProfile(input: {
  userId: string;
  name: string;
  email: string;
  role: ClubRole;
  playerName: string;
}) {
  const sql = await getSql();
  const email = input.email.toLowerCase();
  if (input.role === "admin" && !(await isOwnerEmail(email)))
    throw new Error("Only the approved owners may receive admin access.");
  const role = asRole(input.role, email);
  const familyId = `fam-${input.userId}`;
  await sql`
    insert into profiles (user_id, name, email, role, player_name, family_id)
    values (
      ${input.userId},
      ${input.name},
      ${email},
      ${role},
      ${input.playerName},
      ${familyId}
    )
    on conflict (user_id) do update set
      name = excluded.name,
      email = excluded.email,
      role = excluded.role,
      player_name = excluded.player_name
  `;
}

export const saveStaff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(staffInput)
  .handler(async ({ context, data }) => {
    const { saveStaffFor } = await import("./ops-owner.server");
    const result = await saveStaffFor(await getSql(), context.userId, data);
    let invitation: string | undefined;
    if (data.createLogin) {
      if (!data.email) throw new Error("Email is required for an invitation.");
      const { issueInvitation } = await import("./invitations.server");
      invitation = (await issueInvitation(context.userId, data.email, data.role || "coach"))
        .message;
    }
    return { ...result, invitation };
  });

export const deleteStaff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(lessonTermIdInput)
  .handler(async ({ context, data }) => {
    const { deleteStaffFor } = await import("./ops-owner.server");
    return deleteStaffFor(await getSql(), context.userId, data);
  });

export const getAdminLessonTerms = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { withFinancialContext } = await import("./finance/context.server");
    return withFinancialContext(await getSql(), context.userId, "owner", async (tx, financial) => ({
      services: await loadServices(tx),
      staff: await loadStaff(tx),
      ...(financial.mode === "basis" ? { basisVersion: financial.version! } : {}),
    }));
  });

export const listAccounts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const rows = await sql<{
      user_id: string;
      name: string;
      email: string;
      role: string;
      player_name: string;
      assessment_complete: boolean | string | null;
      disabled_at: Date | null;
      assignments: string;
      instructor: boolean;
    }>`
      select
        u.id as user_id,
        coalesce(nullif(p.name, ''), u.name) as name,
        lower(u.email) as email,
        coalesce(p.role, 'parent') as role,
        coalesce(p.player_name, '') as player_name,
        p.assessment_complete, u."disabledAt" as disabled_at,
        coalesce((select instructor from person_profiles where user_id=u.id),exists(select 1 from club_staff cs join club_staff_services offers on offers.staff_id=cs.id where cs.active=true and (cs.user_id=u.id or (cs.user_id='' and lower(trim(cs.email))=lower(trim(u.email)))))) as instructor,
        coalesce((select string_agg(s.name,', ') from club_staff_services c join club_staff st on st.id=c.staff_id join club_services s on s.id=c.service_id where st.user_id=u.id),'') as assignments
      from "user" u
      left join profiles p on p.user_id = u.id

      order by u.email
    `;
    const accounts = await Promise.all(
      rows.map(async (row) => {
        const email = row.email.toLowerCase();
        return {
          status: row.disabled_at ? ("inactive" as const) : ("active" as const),
          assignments: row.assignments,
          instructor: row.instructor,
          user_id: row.user_id,
          name: row.name,
          email,
          role: asRole(row.role, email),
          player_name: row.player_name || "",
          assessment_complete: asBool(row.assessment_complete),
          owner: await isOwnerEmail(email),
        } satisfies ClubAccount;
      }),
    );
    const invites = await sql<{
      id: string;
      email: string;
      role: string;
      expires_at: Date;
    }>`select id,email,role,expires_at from club_invites where status='pending' and expires_at>now() order by email`;
    return [
      ...accounts,
      ...invites.map((i) => ({
        user_id: `invite:${i.id}`,
        name: i.email,
        email: i.email,
        role: asRole(i.role, i.email),
        player_name: "",
        assessment_complete: false,
        owner: false,
        status: "invited" as const,
        expires_at: new Date(i.expires_at).toISOString(),
        assignments: "",
      })),
    ] satisfies ClubAccount[];
  });

export const saveAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(accountInput)
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const sql = await getSql();
    const email = data.email.trim().toLowerCase();
    if (!email) throw new Error("Email is required.");
    const name = data.name.trim() || email;
    const userId = data.userId?.trim() || "";
    if (userId) {
      const current = await sql<{ email: string }>`
        select email from "user" where id = ${userId}
      `;
      const currentEmail = (current[0]?.email ?? "").toLowerCase();
      if (!current[0]) throw new Error("Account not found.");
      if (current[0] && (await isOwnerEmail(currentEmail)) && email !== currentEmail) {
        throw new Error("Owner emails stay locked.");
      }
      await sql.transaction(async (tx) => {
        await tx`update "user" set name = ${name}, email = ${email},
          "emailVerified" = case when lower(email) = ${email} then "emailVerified" else false end,
          "updatedAt" = now() where id = ${userId}`;
        if (email !== currentEmail) await tx`delete from "session" where "userId" = ${userId}`;
      });
    } else {
      const { issueInvitation } = await import("./invitations.server");
      const invitation = await issueInvitation(context.userId, email, data.role);
      return { id: invitation.id, invitation: invitation.message };
    }
    const savedEmail = email;
    await upsertProfile({
      userId,
      name,
      email: savedEmail,
      role: asRole(data.role, savedEmail),
      playerName: data.playerName.trim(),
    });
    if (data.role === "coach" || data.role === "admin") {
      const staff = await sql<{ id: string }>`
        select id from club_staff where lower(email) = ${savedEmail}
      `;
      if (!staff[0] && data.role === "coach") {
        await sql`
          insert into club_staff (id, user_id, name, email, phone, role, access_notes, active)
          values (
            ${newId("staff", name)},
            ${userId},
            ${name},
            ${savedEmail},
            ${""},
            ${"coach"},
            ${""},
            true
          )
        `;
      } else if (staff[0]) {
        await sql`
          update club_staff
          set user_id = ${userId}, name = ${name}, role = ${asStaffRole(data.role)}
          where id = ${staff[0].id}
        `;
      }
    }
    return { id: userId, invitation: undefined as string | undefined };
  });

// Compatibility name: this action only deactivates; it never deletes an account.
export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(deactivateAccountInput)
  .handler(async ({ context, data }) => {
    const { deactivateAccountFor } = await import("./account-deactivation.server");
    return deactivateAccountFor(await getSql(), context.userId, data);
  });
