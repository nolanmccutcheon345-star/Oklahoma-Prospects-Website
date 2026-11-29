import { hasFacilityCageForSport, hasOneRachaelCage, isFacilityLesson } from "../rachael-cage";
import { operationalCoachAvailability } from "../operational-person.server";
import {
  availableOperationalServices,
  assertOperationalServiceForNewPurchase,
} from "../coordinator/organization-services.server";
import {
  bookableCoaches,
  coachesWithAvailability,
  requireCoachService,
} from "./coach-services.server";
import { lockFinancialExecution } from "../finance/execution.server";
import {
  assertApprovedFinancialLessonInTransaction,
  type FinancialLessonAdmission,
} from "../finance/context.server";
import { checkoutLessonService } from "./coach-services";
import { createHash, randomUUID } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql } from "../db";
import { getSessionUser } from "../auth/verify.server";
import { assertSameSiteRequest } from "../auth/isolation.server";
import { commerceIdentity as clubIdentity } from "./access.server";
import { readWorkingFile, loadDeskForUser } from "../pd/desk-impl.server";
import { calculateQuote, type CheckoutInput, type Product, type Quote } from "./contracts";
import { CAGE_BOOKING_DAYS, chicagoDate, slotsFor, validateWindow, validDate } from "../scheduling";
import { withinBookingHorizon } from "./booking-policy.server";
import { coachAvailable } from "./availability";
import { availableLessonTimes, calendarDay, NEXT_LESSON_DAYS } from "./available-lesson-times";
import { paymentMode, squarePublicConfig, squareConfig, planVariation } from "./square.server";
import { approvedProducts, CATALOG_VERSION } from "./catalog";
import { assertSquareCheckoutScope } from "./square-config";
import { expireHolds } from "./store.server";
import { quoteWithDiscount, assertDiscountCurrent } from "./discounts.server";
import { assertBreakTheBatAvailable } from "./break-the-bat.server";
import { assertAthleteMayPurchase, householdAssessmentIds } from "./assessment-gate.server";

export async function rateLimit(bucket: string, maximum = 30) {
  const request = getRequest();
  const address =
    request?.headers.get("x-nf-client-connection-ip") ||
    request?.headers.get("x-forwarded-for")?.split(",")[0] ||
    "unknown";
  const key = createHash("sha256").update(`${bucket}:${address}`).digest("hex");
  const sql = await getSql();
  const [row] = await sql<{ count: number }>`insert into api_rate_limits (key,count,resets_at)
    values (${key},1,now() + interval '10 minutes') on conflict (key) do update
    set count = case when api_rate_limits.resets_at <= now() then 1 else api_rate_limits.count + 1 end,
    resets_at = case when api_rate_limits.resets_at <= now() then now() + interval '10 minutes' else api_rate_limits.resets_at end returning count`;
  if (row.count > maximum)
    throw new Error("Too many requests. Please wait a few minutes and try again.");
}

export async function checkoutContext(verifiedUserId?: string) {
  const session = verifiedUserId ? { id: verifiedUserId } : await getSessionUser();
  const me = session ? await clubIdentity(session.id) : null;
  const sql = await getSql();
  const file = session ? (await loadDeskForUser(session.id)).data : await readWorkingFile();
  const products =
    await sql<Product>`select id,kind,name,price,minutes,credits,remote,expires_days,hours,discipline,active from club_services where active = true or id = 'assessment-setup'`;
  // A failed status lookup is an empty set: every athlete is not assessed.
  const done = session
    ? await householdAssessmentIds(sql, me!.billingHouseholdIds)
    : new Set<string>();
  // Parent-scoped desk data omits staff schedules; use the full file only on the server.
  const publicProducts = approvedProducts(await availableOperationalServices(sql, products));
  const originalBookingFile = session ? await readWorkingFile() : file;
  const bookingFile = await operationalCoachAvailability(
    sql,
    originalBookingFile.coaches,
    originalBookingFile.availability,
  );
  const availableProductIds = new Set(publicProducts.map((p) => p.id));
  const coaches = (await bookableCoaches(sql, bookingFile.coaches))
    .map((c) => ({ ...c, serviceIds: c.serviceIds.filter((id) => availableProductIds.has(id)) }))
    .filter((c) => c.serviceIds.length);
  // Guest callers receive only coach names/specialties and the public catalog.
  return {
    athleteScopeRole:
      me?.role === "admin"
        ? "admin"
        : me?.canInstruct || me?.canTeamCoach
          ? "coach"
          : me?.role || "parent",
    mode: paymentMode(),
    square: squarePublicConfig(),
    products: publicProducts,
    athletes: session
      ? file.athletes.map((a) => ({
          id: a.id,
          name: `${a.firstName} ${a.lastName}`,
          assessmentComplete: done.has(a.id),
        }))
      : [],
    coaches,
    coachAvailability: await coachesWithAvailability(
      sql,
      bookingFile.coaches,
      bookingFile.availability,
      publicProducts,
    ),
  };
}

export async function quoteForRequest(
  input: CheckoutInput,
  requireConsent = true,
  verifiedUserId?: string,
) {
  // Retired lesson alias resolves to the authoritative monthly product.
  if (input.productId === "s6") input = { ...input, productId: "m4", kind: "membership" };
  assertSameSiteRequest();
  const session = verifiedUserId ? { id: verifiedUserId } : await getSessionUser();
  if (!session) throw new Error("Sign in to your verified account before checkout.");
  const me = await clubIdentity(session.id);
  const sql = await getSql();
  const products = approvedProducts(
    await availableOperationalServices(
      sql,
      await sql<Product>`select id,kind,name,price,minutes,credits,remote,expires_days,hours,discipline,active from club_services where active = true or id = 'assessment-setup'`,
    ),
  );
  const product = products.find((p) => p.id === input.productId);
  if (!product) throw new Error("This product is unavailable.");
  const originalFile = await readWorkingFile();
  const file = {
    ...originalFile,
    ...(await operationalCoachAvailability(sql, originalFile.coaches, originalFile.availability)),
  };
  let athleteId: string | null = null;
  let completed = false;
  if (
    input.athleteId ||
    input.kind === "lesson" ||
    input.kind === "package" ||
    input.kind === "membership"
  ) {
    const gate = await assertAthleteMayPurchase(sql, {
      athleteId: input.athleteId,
      kind: input.kind,
      productId: input.productId,
      billingHouseholdIds: me.billingHouseholdIds,
      role: me.role,
      date: input.date,
    });
    athleteId = gate.athleteId;
    completed = gate.assessed;
  }
  if (input.kind === "cage" && input.date) {
    const { checkCageBookingWindow } = await import("./booking-policy.server");
    await checkCageBookingWindow(me.billingHouseholdIds, input.date);
  }
  const baseQuote = calculateQuote(input, product, completed, products, requireConsent);
  const quote = await quoteWithDiscount(sql, baseQuote, input.discountCode);
  await assertBreakTheBatAvailable(sql, quote, {
    userId: me.userId,
    email: me.email,
    environment: quote.discount ? squareConfig().environment : "",
  });
  if (quote.kind !== "cage" && quote.kind !== "cage-plan" && !athleteId) {
    throw new Error("Add your athlete in the family portal, then select that athlete to continue.");
  }
  if (quote.productId === "m5" && !completed)
    throw new Error(
      "Complete an assessment before starting remote coaching. Contact the coach to arrange a remote assessment.",
    );
  if (quote.needsSlot && quote.kind !== "cage") {
    const spaceProduct = checkoutLessonService(quote);
    await assertOperationalServiceForNewPurchase(sql, spaceProduct);
    const [savedService] = await sql<
      import("./contracts").Product & { lesson_version: number }
    >`select * from club_services where id=${spaceProduct} and kind='lesson'`;
    const [playerSport] = await sql<{
      profile: { sport?: string; sports?: string[] };
    }>`select profile from club_athletes where id=${athleteId}`;
    const sport =
      input.sport ||
      ((playerSport?.profile?.sports?.length || 0) <= 1 ? playerSport?.profile?.sport : undefined);
    quote.lessonConfig = {
      service: savedService,
      sport: sport === "baseball" || sport === "softball" ? sport : null,
      source: "checkout-quote",
    };
    await requireCoachService(sql, file.coaches, input.coachId, spaceProduct);
    const { lessonResources } = await import("./operations.server");
    const resources = await lessonResources(spaceProduct, sql);
    if (isFacilityLesson(quote.kind, quote.productId)) {
      if (!quote.lessonConfig.sport) throw new Error("Choose the athlete’s lesson sport.");
      if (!hasFacilityCageForSport(resources, quote.lessonConfig.sport))
        throw new Error("This booking needs one assigned cage for the selected sport. Contact Front Office.");
    }
    quote.resources = [`coach:${input.coachId}`, ...resources];
  }
  if (athleteId && quote.needsSlot) quote.resources.push(`athlete:${athleteId}`);
  return { me, quote, athleteId, file };
}

async function appointmentOccupancy(
  sql: Awaited<ReturnType<typeof getSql>>,
  resources: string[],
  firstDate: string,
  lastDate: string,
) {
  return sql<{ slot_at: Date }>`select b.slot_at
    from booking_occupancy b join booking_records r on r.id=b.booking_id
    where r.status in ('confirmed','completed') and b.resource_id=any(${resources}::text[])
      and b.slot_at >= ${firstDate}::date - interval '1 day'
      and b.slot_at < ${lastDate}::date + interval '2 days'`;
}

export async function publicLessonTimes(input: { productId: string; coachId: string; date: string }) {
  assertSameSiteRequest();
  if (!withinBookingHorizon(input.date, NEXT_LESSON_DAYS))
    return { slots: [], nextAvailable: null };
  const sql = await getSql();
  const [product] = approvedProducts(await availableOperationalServices(sql, await sql<Product>`
    select id,kind,name,price,minutes,credits,remote,expires_days,hours,discipline,active
    from club_services where id=${input.productId} and kind='lesson' and active=true
  `));
  if (!product || product.id === "s6") return { slots: [], nextAvailable: null };
  const file = await readWorkingFile(sql);
  const schedule = await operationalCoachAvailability(sql, file.coaches, file.availability);
  await requireCoachService(sql, schedule.coaches, input.coachId, product.id);
  const { lessonResources } = await import("./operations.server");
  const lanes = await lessonResources(product.id, sql);
  if (isFacilityLesson(product.kind, product.id) && !hasOneRachaelCage(lanes))
    return { slots: [], nextAvailable: null };
  const resources = [`coach:${input.coachId}`, ...lanes];
  const occupied = await appointmentOccupancy(sql, resources, input.date, calendarDay(input.date, NEXT_LESSON_DAYS));
  return availableLessonTimes({
    date: input.date,
    duration: product.minutes,
    coachId: input.coachId,
    availability: schedule.availability,
    occupied,
  });
}

export async function availableSlots(input: CheckoutInput, verifiedUserId?: string) {
  const { quote, file } = await quoteForRequest(input, false, verifiedUserId);
  if (!quote.needsSlot || !input.date || !validDate(input.date))
    return { quote, slots: [], nextAvailable: null };
  const sql = await getSql();
  const firstDate = input.date < chicagoDate() ? chicagoDate() : input.date;
  const lastDate = quote.kind === "cage" ? firstDate : calendarDay(firstDate, NEXT_LESSON_DAYS);
  const occupied = await appointmentOccupancy(sql, quote.resources, firstDate, lastDate);
  if (quote.kind !== "cage")
    return {
      quote,
      ...availableLessonTimes({
        date: input.date,
        duration: quote.duration,
        coachId: input.coachId!,
        availability: file.availability,
        occupied,
      }),
    };
  const slots = slotsFor(input.date, quote.duration).filter((slot) => {
    if (
      quote.kind !== "cage" &&
      !coachAvailable(file.availability, input.coachId!, input.date!, slot.value, quote.duration)
    )
      return false;
    const { start, end } = validateWindow(input.date!, slot.value, quote.duration);
    return !occupied.some((row) => new Date(row.slot_at) >= start && new Date(row.slot_at) < end);
  });
  return { quote, slots, nextAvailable: null };
}

export async function beginCheckout(input: CheckoutInput, verifiedUserId?: string) {
  const { assertPaymentRequest } = await import("./square-payments.server");
  assertPaymentRequest();
  await rateLimit("checkout", 20);
  const config = squareConfig();
  if (input.productId === "m4" || input.productId === "s6")
    throw new Error("Small-group enrollment opens when the office publishes the group schedule.");
  const { me, quote, athleteId } = await quoteForRequest(input, true, verifiedUserId);
  if (quote.discount && input.discountVersion !== quote.discount.version)
    throw new Error("Apply the current discount code and review your total before continuing.");
  assertSquareCheckoutScope(config, quote);
  if (quote.recurring) {
    const { validateSquarePlan } = await import("./square-payments.server");
    quote.squarePlanVariationId = await planVariation(quote.productId);
    await validateSquarePlan(quote.squarePlanVariationId, quote.regularCents);
  }
  const sql = await getSql();
  const fingerprint = JSON.stringify({
    quote,
    athleteId,
    userId: me.userId,
    date: input.date,
    time: input.time,
    coachId: input.coachId,
    household: input.household,
    athleteCount: input.athleteCount,
    consent: input.consent,
  });
  return sql.transaction(async (tx) => {
    await lockFinancialExecution(tx);
    await expireHolds(tx);
    await assertDiscountCurrent(tx, quote);
    const [existing] = await tx<{
      id: string;
      snapshot: { fingerprint: string };
      status: string;
      hold_until: Date;
      total_cents: number;
      user_id: string;
    }>`select * from commerce_orders where request_key=${input.requestId} for update`;
    if (existing) {
      if (existing.user_id !== me.userId || existing.snapshot.fingerprint !== fingerprint)
        throw new Error("Your order changed. Start a new checkout.");
      if (existing.status !== "pending" || new Date(existing.hold_until).getTime() <= Date.now())
        throw new Error("This checkout has ended. Check billing history before starting another.");
      return {
        orderId: existing.id,
        totalCents: existing.total_cents,
        chargeCents: quote.regularCents,
        holdUntil: new Date(existing.hold_until).toISOString(),
        recurring: quote.recurring,
      };
    }
    await assertOperationalServiceForNewPurchase(tx, quote.productId);
    if (quote.needsSlot && quote.kind !== "cage")
      await assertOperationalServiceForNewPurchase(tx, checkoutLessonService(quote));
    const id = randomUUID(),
      holdUntil = new Date(Date.now() + 10 * 60_000);
    const snapshot = {
      ...quote,
      fingerprint,
      catalogVersion: CATALOG_VERSION,
      input: {
        date: input.date,
        time: input.time,
        coachId: input.coachId,
        athleteCount: input.athleteCount,
      },
      consentAt: input.consent ? new Date().toISOString() : null,
      financialLessonAdmission: undefined as FinancialLessonAdmission | undefined,
      bookingWindow: null as null | {
        start: string;
        end: string;
        coachId?: string;
        participantCount: number;
      },
    };
    if (quote.needsSlot) {
      if (!input.date || !input.time) throw new Error("Choose a date and available start time.");
      const originalFile = await readWorkingFile(tx);
      const file = await operationalCoachAvailability(
        tx,
        originalFile.coaches,
        originalFile.availability,
      );
      if (quote.kind !== "cage")
        await requireCoachService(tx, file.coaches, input.coachId, checkoutLessonService(quote));
      if (isFacilityLesson(quote.kind, quote.productId)) {
        const { lessonResources } = await import("./operations.server");
        const lanes = await lessonResources(quote.productId, tx);
        if (!hasFacilityCageForSport(lanes, quote.lessonConfig?.sport) || !quote.resources.includes(lanes[0]))
          throw new Error("The cage assignment changed. Choose a time again.");
      }
      const window = validateWindow(input.date, input.time, quote.duration);
      if (
        quote.kind !== "cage" &&
        !coachAvailable(file.availability, input.coachId!, input.date, input.time, quote.duration)
      )
        throw new Error("Your coach is unavailable for the full session.");
      snapshot.bookingWindow = {
        start: window.start.toISOString(),
        end: window.end.toISOString(),
        coachId: input.coachId,
        participantCount: quote.kind === "cage" ? input.athleteCount : 1,
      };
      if (quote.kind !== "cage")
        snapshot.financialLessonAdmission =
          (await assertApprovedFinancialLessonInTransaction(tx, {
            coachId: input.coachId || null,
            productId:
              (quote.assessment && quote.recurring) || quote.setupCents > 0
                ? quote.discipline === "Hitting"
                  ? "s9"
                  : "s1"
                : quote.productId,
            startsAt: window.start,
            endsAt: window.end,
          })) || undefined;
      const occupied =
        await tx`select b.booking_id from booking_occupancy b join booking_records r on r.id=b.booking_id where r.status in ('confirmed','completed') and b.resource_id=any(${quote.resources}::text[]) and b.slot_at>=${window.start.toISOString()} and b.slot_at<${window.end.toISOString()} limit 1`;
      if (occupied.length)
        throw new Error("That time is already booked. Choose another available time.");
    }
    // Save only a payment session. No booking record or occupancy exists before payment.
    await tx`insert into commerce_orders(id,request_key,user_id,email,athlete_id,product_id,kind,snapshot,total_cents,hold_until,payment_provider,payment_environment)
      values(${id},${input.requestId},${me.userId},${me.email},${athleteId},${quote.productId},${quote.kind},${JSON.stringify(snapshot)}::jsonb,${quote.totalCents},${holdUntil.toISOString()},'square',${config.environment})`;

    return {
      orderId: id,
      totalCents: quote.totalCents,
      chargeCents: quote.regularCents,
      holdUntil: holdUntil.toISOString(),
      recurring: quote.recurring,
    };
  });
}

export async function orderStatus(orderId: string, verifiedUserId?: string) {
  const session = verifiedUserId ? { id: verifiedUserId } : await getSessionUser();
  if (!session) throw new Error("Sign in to see payment status.");
  const me = await clubIdentity(session.id),
    sql = await getSql();
  const [row] = await sql<{
    status: string;
    total_cents: number;
    product_id: string;
    receipt_url: string | null;
    subscription_setup_status: string | null;
    hold_until: Date;
    snapshot: Quote;
    square_payment_id: string | null;
    square_fee_payment_id: string | null;
  }>`
    select status,total_cents,product_id,receipt_url,subscription_setup_status,hold_until,snapshot,square_payment_id,square_fee_payment_id from commerce_orders where id=${orderId} and household_id=any(${me.billingHouseholdIds}::text[])`;
  if (!row) throw new Error("Order not found.");
  const teamFee = row.snapshot.kind === "team-fee" ? (row.snapshot as Quote & { teamFee?: { teamId: string; playerId: string } }).teamFee : null;
  return {
    enrollment: teamFee ? { teamId: teamFee.teamId, playerId: teamFee.playerId } : null,
    merchandise: row.snapshot.kind === "merchandise",
    eventRegistration:
      (
        row.snapshot as Quote & {
          eventRegistration?: import("../training-events.server").EventSnapshot;
        }
      ).eventRegistration || null,
    status: row.status,
    total_cents: row.total_cents,
    product_id: row.product_id,
    receipt_url: row.receipt_url,
    subscription_setup_status: row.subscription_setup_status,
    bookingConfirmed:
      row.status === "paid" &&
      Boolean(
        (
          await sql`select id from booking_records where order_id=${orderId} and status='confirmed' limit 1`
        ).length,
      ),
    holdUntil: new Date(row.hold_until).toISOString(),
    feeDue: row.status === "pending_fee" ? row.snapshot.setupCents : 0,
    square: squarePublicConfig(),
  };
}
export type { Quote };
export async function cageAvailability(input: {
  date: string;
  duration: number;
  laneIds: string[];
}) {
  assertSameSiteRequest();
  // Match the checkout guard so families cannot select unavailable future dates.
  if (!withinBookingHorizon(input.date, CAGE_BOOKING_DAYS)) return [];
  const sql = await getSql();
  const resources = [...new Set(input.laneIds)].map((id) => `lane:${id}`);
  const occupied = await sql<{
    slot_at: Date;
  }>`select b.slot_at from booking_occupancy b join booking_records r on r.id=b.booking_id left join commerce_orders o on o.id=r.order_id
   where b.resource_id=any(${resources}::text[]) and r.status in ('confirmed','completed')`;
  return slotsFor(input.date, input.duration).filter((slot) => {
    const { start, end } = validateWindow(input.date, slot.value, input.duration);
    return !occupied.some((row) => new Date(row.slot_at) >= start && new Date(row.slot_at) < end);
  });
}
