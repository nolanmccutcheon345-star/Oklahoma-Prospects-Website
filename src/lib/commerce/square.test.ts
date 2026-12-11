import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { WebhooksHelper, type Square } from "square";
import type { Sql } from "../db";
import { calculateQuote, type CheckoutInput, type Product, type Quote } from "./contracts";
import { withinBookingHorizon } from "./booking-policy.server";
import {
  resolveSquareConfig,
  assertSquareCheckoutScope,
  checkoutScopeCustomerNotice,
  CAGES_CHECKOUT_NOTICE,
  CAGES_LESSONS_CHECKOUT_NOTICE,
} from "./square-config";
import { approvedProducts, addCalendarMonth } from "./catalog";
import { PRICES } from "../pricing";
import { canPurchase } from "../purchase-availability";
import { fulfillSquarePayment, verifiedPayment, type SquareOrder } from "./square-payments.server";
import {
  expireHolds,
  holdWindow,
  createPaidBooking,
  queueExpiredCheckoutRefunds,
  carryOneSession,
} from "./store.server";
function wrap(db: PGlite): Sql {
  const client = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (
        await query(
          parts.reduce((out, p, i) => out + (i ? `$${i}` : "") + p, ""),
          values,
        )
      ).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) =>
      (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) =>
      db.transaction((tx) => work(client(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  return client(db.query.bind(db));
}
const env = {
  SQUARE_ENVIRONMENT: "sandbox",
  CONTEXT: "deploy-preview",
  APP_BASE_URL: "https://preview.example.invalid",
  SQUARE_SANDBOX_APPLICATION_ID: "sandbox-sq0idp-fixture",
  SQUARE_SANDBOX_LOCATION_ID: "location",
  SQUARE_SANDBOX_MERCHANT_ID: "merchant",
  SQUARE_SANDBOX_ACCESS_TOKEN: "offline-fixture",
  SQUARE_SANDBOX_WEBHOOK_SIGNATURE_KEY: "offline-signature",
  SQUARE_SANDBOX_WEBHOOK_URL: "https://preview.example.invalid/api/square/webhook",
};
test("Square credentials are isolated by context and production requires explicit acceptance", () => {
  assert.equal(resolveSquareConfig({}), null);
  assert.equal(resolveSquareConfig(env)?.environment, "sandbox");
  assert.equal(resolveSquareConfig({ ...env, SQUARE_ENVIRONMENT: "production" }), null);
  assert.equal(
    resolveSquareConfig({ ...env, SQUARE_SANDBOX_APPLICATION_ID: "production-id" }),
    null,
  );
  assert.equal(
    resolveSquareConfig({
      ...env,
      SQUARE_SANDBOX_WEBHOOK_URL: "https://other.example.invalid/api/square/webhook",
    }),
    null,
  );
  assert.equal(resolveSquareConfig({ ...env, SQUARE_SANDBOX_WEBHOOK_SIGNATURE_KEY: "" }), null);
  const production = {
    ...env,
    SQUARE_ENVIRONMENT: "production",
    CONTEXT: "production",
    SQUARE_LIVE_ENABLED: "true",
    SQUARE_SANDBOX_VERIFIED: "true",
    SQUARE_PRODUCTION_APPLICATION_ID: "sq0idp-production",
    SQUARE_PRODUCTION_LOCATION_ID: "prod-location",
    SQUARE_PRODUCTION_MERCHANT_ID: "prod-merchant",
    SQUARE_PRODUCTION_ACCESS_TOKEN: "offline-prod-fixture",
    SQUARE_PRODUCTION_WEBHOOK_SIGNATURE_KEY: "offline-prod-signature",
    SQUARE_PRODUCTION_WEBHOOK_URL: env.SQUARE_SANDBOX_WEBHOOK_URL,
  };
  assert.equal(resolveSquareConfig(production)?.locationId, "prod-location");
  for (const key of ["SQUARE_LIVE_ENABLED", "SQUARE_SANDBOX_VERIFIED"])
    assert.equal(resolveSquareConfig({ ...production, [key]: "false" }), null);
  assert.equal(resolveSquareConfig({ ...production, CONTEXT: "deploy-preview" }), null);
  const cageRelease = {
    ...production,
    SQUARE_SANDBOX_VERIFIED: "false",
    SQUARE_CHECKOUT_SCOPE: "cages",
    SQUARE_CAGE_SANDBOX_VERIFIED: "true",
  };
  const cageConfig = resolveSquareConfig(cageRelease)!;
  assert.equal(cageConfig.checkoutScope, "cages");
  assert.doesNotThrow(() =>
    assertSquareCheckoutScope(cageConfig, { kind: "cage", recurring: false }),
  );
  for (const kind of ["lesson", "package", "membership", "cage-plan"])
    assert.throws(() => assertSquareCheckoutScope(cageConfig, { kind, recurring: false }));
  assert.throws(() => assertSquareCheckoutScope(cageConfig, { kind: "cage", recurring: true }));
  assert.equal(
    resolveSquareConfig({ ...cageRelease, SQUARE_CAGE_SANDBOX_VERIFIED: "false" }),
    null,
  );
  assert.equal(resolveSquareConfig({ ...cageRelease, SQUARE_CHECKOUT_SCOPE: "all" }), null);
  assert.equal(resolveSquareConfig({ ...cageRelease, SQUARE_CHECKOUT_SCOPE: "typo" }), null);
  assert.equal(resolveSquareConfig({ ...cageRelease, SQUARE_CHECKOUT_SCOPE: "cages-lessons" }), null);
});

test("cages-lessons scope sells one-time cages and lessons without opening the full catalog", () => {
  const production = {
    ...env,
    SQUARE_ENVIRONMENT: "production",
    CONTEXT: "production",
    SQUARE_LIVE_ENABLED: "true",
    SQUARE_SANDBOX_VERIFIED: "false",
    SQUARE_CAGE_SANDBOX_VERIFIED: "true",
    SQUARE_CHECKOUT_SCOPE: "cages-lessons",
    SQUARE_CAGES_LESSONS_SANDBOX_VERIFIED: "true",
    SQUARE_PRODUCTION_APPLICATION_ID: "sq0idp-production",
    SQUARE_PRODUCTION_LOCATION_ID: "prod-location",
    SQUARE_PRODUCTION_MERCHANT_ID: "prod-merchant",
    SQUARE_PRODUCTION_ACCESS_TOKEN: "offline-prod-fixture",
    SQUARE_PRODUCTION_WEBHOOK_SIGNATURE_KEY: "offline-prod-signature",
    SQUARE_PRODUCTION_WEBHOOK_URL: env.SQUARE_SANDBOX_WEBHOOK_URL,
  };
  const lessonConfig = resolveSquareConfig(production)!;
  assert.equal(lessonConfig.checkoutScope, "cages-lessons");
  for (const quote of [
    { kind: "cage", recurring: false },
    { kind: "lesson", recurring: false },
    { kind: "lesson", recurring: false, assessment: true },
  ])
    assert.doesNotThrow(() => assertSquareCheckoutScope(lessonConfig, quote));
  for (const quote of [
    { kind: "package", recurring: false },
    { kind: "membership", recurring: false },
    { kind: "membership", recurring: true },
    { kind: "cage-plan", recurring: false },
    { kind: "cage_plan", recurring: true },
    { kind: "cage", recurring: true },
    { kind: "lesson", recurring: true },
  ])
    assert.throws(
      () => assertSquareCheckoutScope(lessonConfig, quote),
      /lessons, and assessments/,
    );
  const withoutLessonFlag = { ...production, SQUARE_CAGES_LESSONS_SANDBOX_VERIFIED: "false" };
  assert.equal(resolveSquareConfig(withoutLessonFlag), null);
  assert.equal(
    resolveSquareConfig({ ...withoutLessonFlag, SQUARE_SANDBOX_VERIFIED: "true" }),
    null,
  );
  assert.equal(
    resolveSquareConfig({
      ...withoutLessonFlag,
      SQUARE_CHECKOUT_SCOPE: "cages",
      SQUARE_CAGE_SANDBOX_VERIFIED: "false",
      SQUARE_CAGES_LESSONS_SANDBOX_VERIFIED: "true",
    }),
    null,
  );
  assert.equal(
    resolveSquareConfig({ ...production, SQUARE_CHECKOUT_SCOPE: "all" }),
    null,
  );
  assert.equal(
    resolveSquareConfig({ ...env, SQUARE_CHECKOUT_SCOPE: "cages-lessons" })?.checkoutScope,
    "cages-lessons",
  );

  const cages = { ready: true, scope: "cages" as const };
  const lessons = { ready: true, scope: "cages-lessons" as const };
  assert.equal(canPurchase(cages, "cage", "individual"), true);
  assert.equal(canPurchase(cages, "lesson", "s1"), false);
  assert.equal(canPurchase(lessons, "cage", "individual"), true);
  assert.equal(canPurchase(lessons, "lesson", "s1"), true);
  assert.equal(canPurchase(lessons, "lesson", "s9"), true);
  assert.equal(canPurchase(lessons, "lesson", "s3"), true);
  assert.equal(canPurchase(lessons, "lesson", "s6"), false);
  assert.equal(canPurchase(lessons, "package", "p1"), false);
  assert.equal(canPurchase(lessons, "membership", "m1"), false);
  assert.equal(canPurchase(lessons, "cage-plan", "prospect"), false);
  assert.equal(canPurchase(lessons, "cage_plan", "all-star"), false);
  assert.equal(canPurchase({ ready: true, scope: "all" }, "membership", "m1"), true);
  assert.equal(canPurchase({ ready: false, scope: "cages-lessons" }, "lesson", "s1"), false);
  assert.equal(checkoutScopeCustomerNotice("cages", "lesson"), CAGES_CHECKOUT_NOTICE);
  assert.equal(checkoutScopeCustomerNotice("cages", "cage"), null);
  assert.equal(checkoutScopeCustomerNotice("cages-lessons", "lesson"), null);
  assert.equal(checkoutScopeCustomerNotice("cages-lessons", "cage"), null);
  assert.equal(checkoutScopeCustomerNotice("cages-lessons", "package"), CAGES_LESSONS_CHECKOUT_NOTICE);
  assert.equal(checkoutScopeCustomerNotice("cages-lessons", "membership"), CAGES_LESSONS_CHECKOUT_NOTICE);
  assert.equal(checkoutScopeCustomerNotice("cages-lessons", "cage_plan"), CAGES_LESSONS_CHECKOUT_NOTICE);
  assert.equal(checkoutScopeCustomerNotice("all", "membership"), null);

  const checkout = (productId: string, completed: boolean) => {
    const item: Product = {
      id: productId,
      kind: "lesson",
      name: productId,
      price: PRICES[productId as keyof typeof PRICES] / 100,
      minutes: 60,
      credits: 0,
      remote: 0,
      expires_days: 0,
      hours: 0,
      discipline: "Hitting",
      active: true,
    };
    const input: CheckoutInput = {
      requestId: "00000000-0000-4000-8000-000000000001",
      productId,
      kind: "lesson",
      email: "test@example.com",
      name: "Test Parent",
      household: false,
      consent: false,
      athleteCount: 1,
      laneIds: [],
    };
    return calculateQuote(input, item, completed);
  };
  for (const id of ["s1", "s4", "s9"] as const) {
    const quote = checkout(id, false);
    assert.equal(quote.kind, "lesson");
    assert.equal(quote.assessment, true);
    assert.equal(quote.recurring, false);
    assert.equal(quote.totalCents, PRICES[id]);
    assert.doesNotThrow(() => assertSquareCheckoutScope(lessonConfig, quote));
    assert.throws(() =>
      assertSquareCheckoutScope(
        { checkoutScope: "cages" },
        quote,
      ),
    );
  }
  const unassessed = checkout("s3", false);
  assert.equal(unassessed.setupCents, 0);
  assert.equal(unassessed.totalCents, PRICES.s3);
  const ordinary = checkout("s3", true);
  assert.equal(ordinary.assessment, false);
  assert.equal(ordinary.recurring, false);
  assert.equal(ordinary.totalCents, PRICES.s3);
  assert.doesNotThrow(() => assertSquareCheckoutScope(lessonConfig, ordinary));
});
test("Square verifies exact raw bytes and registered URL", async () => {
  const body = '{"event_id":"fixture","type":"payment.updated"}',
    url = "https://preview.example.invalid/api/square/webhook",
    key = "offline-fixture-only";
  const signatureHeader = createHmac("sha256", key)
    .update(url + body)
    .digest("base64");
  const input = { requestBody: body, notificationUrl: url, signatureKey: key, signatureHeader };
  assert.equal(await WebhooksHelper.verifySignature(input), true);
  assert.equal(await WebhooksHelper.verifySignature({ ...input, requestBody: body + " " }), false);
  assert.equal(
    await WebhooksHelper.verifySignature({ ...input, notificationUrl: url + "/" }),
    false,
  );
  assert.equal(
    await WebhooksHelper.verifySignature({ ...input, signatureHeader: "forged" }),
    false,
  );
});
test("stored catalog amounts remain authoritative; month end is calendar based", () => {
  const row = {
    id: "s9",
    kind: "lesson",
    name: "Hitting Assessment",
    price: 1,
    minutes: 60,
    credits: 0,
    remote: 0,
    expires_days: 0,
    hours: 0,
    discipline: "Hitting",
    active: true,
  };
  assert.equal(approvedProducts([row])[0].price, 1);
  assert.equal(approvedProducts([{ ...row, id: "custom-service" }]).length, 1);
  assert.equal(
    addCalendarMonth(new Date("2028-01-31T12:00:00Z")).toISOString(),
    "2028-02-29T12:00:00.000Z",
  );
});
test("standard and priority booking horizons enforce Chicago calendar days", () => {
  const now = new Date("2026-09-17T05:30:00Z");
  assert.equal(withinBookingHorizon("2026-09-24", 7, now), true);
  assert.equal(withinBookingHorizon("2026-09-25", 7, now), false);
  assert.equal(withinBookingHorizon("2026-10-01", 14, now), true);
  assert.equal(withinBookingHorizon("2026-10-02", 14, now), false);
  assert.equal(withinBookingHorizon("2026-09-16", 14, now), false);
});
const quote: Quote = {
  productId: "p1",
  kind: "package",
  title: "Four 30-minute sessions",
  totalCents: 22000,
  regularCents: 22000,
  setupCents: 0,
  recurring: false,
  assessment: false,
  duration: 30,
  sessionMinutes: 30,
  credits: 4,
  remote: 0,
  expiresDays: 120,
  discipline: "Pitching",
  resources: [],
  lines: [{ label: "Package", cents: 22000 }],
  teamRate: false,
  needsSlot: false,
};
const payment = (id: string, cents = 22000): Square.Payment => ({
  id: "pay-" + id,
  referenceId: id,
  status: "COMPLETED",
  locationId: "location",
  customerId: "customer",
  amountMoney: { amount: BigInt(cents), currency: "USD" },
  totalMoney: { amount: BigInt(cents), currency: "USD" },
  sourceType: "CARD",
  createdAt: new Date().toISOString(),
  receiptUrl: "https://squareup.com/receipt/fixture",
});
test("Square payment fulfillment commits once and never turns unpaid holds into reservations", async (t) => {
  const db = new PGlite();
  try {
    for (const file of (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + file, "utf8"));
    const sql = wrap(db);
    await sql`insert into club_athletes(id,user_id,household_email,name) values('athlete','parent','fixture@example.invalid','Synthetic Athlete')`;
    async function order(id: string, patch: Partial<SquareOrder["snapshot"]> = {}) {
      const q = { ...quote, ...patch };
      await sql`insert into commerce_orders(id,request_key,user_id,email,athlete_id,product_id,kind,snapshot,total_cents,hold_until,payment_provider,payment_environment,square_customer_id)
        values(${id},${id},'parent','fixture@example.invalid','athlete',${q.productId},${q.kind},${JSON.stringify(q)}::jsonb,${q.totalCents},now()+interval '10 minutes','square','sandbox','customer')`;
    }
    const config = { environment: "sandbox", locationId: "location" };
    await t.test(
      "declines and wrong amounts, currency, customer, location or environment grant nothing",
      async () => {
        await order("unpaid");
        await sql.transaction((tx) =>
          fulfillSquarePayment(tx, { ...payment("unpaid"), status: "FAILED" }, config),
        );
        for (const patch of [
          { amountMoney: { amount: 1n, currency: "USD" } },
          { amountMoney: { amount: 22000n, currency: "CAD" } },
          { customerId: "other" },
          { locationId: "other" },
          { sourceType: "CASH" },
        ] as Partial<Square.Payment>[])
          await assert.rejects(
            sql.transaction((tx) =>
              fulfillSquarePayment(tx, { ...payment("unpaid"), ...patch }, config),
            ),
          );
        await assert.rejects(
          sql.transaction((tx) =>
            fulfillSquarePayment(tx, payment("unpaid"), { ...config, environment: "production" }),
          ),
        );
        assert.equal((await sql`select id from credit_grants`).length, 0);
        assert.equal(
          (await sql<{ status: string }>`select status from commerce_orders where id='unpaid'`)[0]
            .status,
          "pending",
        );
      },
    );
    await t.test(
      "unpaid selections create no booking; only one paid customer can take the time",
      async () => {
        const bookingWindow = {
          start: "2027-04-20T22:00:00Z",
          end: "2027-04-20T23:00:00Z",
          participantCount: 1,
        };
        const cage = {
          productId: "individual",
          kind: "cage",
          needsSlot: true,
          resources: ["lane:6"],
          credits: 0,
          bookingWindow,
        };
        await order("cage-first", cage);
        await order("cage-second", cage);
        assert.equal(
          (await sql`select id from booking_records where order_id in ('cage-first','cage-second')`)
            .length,
          0,
        );
        await assert.rejects(
          sql.transaction((tx) =>
            createPaidBooking(tx, {
              orderId: "cage-first",
              userId: "parent",
              athleteId: null,
              productId: "individual",
              start: new Date(bookingWindow.start),
              end: new Date(bookingWindow.end),
              resources: ["lane:6"],
            }),
          ),
          /Successful payment/,
        );
        await sql.transaction((tx) =>
          fulfillSquarePayment(tx, { ...payment("cage-first"), status: "FAILED" }, config),
        );
        assert.equal(
          (await sql`select id from booking_records where order_id='cage-first'`).length,
          0,
        );
        await sql.transaction((tx) => fulfillSquarePayment(tx, payment("cage-first"), config));
        await sql.transaction((tx) => fulfillSquarePayment(tx, payment("cage-first"), config));
        assert.equal(
          (
            await sql`select id from payment_notifications where order_id='cage-first' and kind='owner-booking'`
          ).length,
          1,
          "duplicate payment events queue only one owner alert",
        );
        assert.equal(
          (
            await sql`select id from booking_records where order_id='cage-first' and status='confirmed'`
          ).length,
          1,
        );
        await sql.transaction((tx) => fulfillSquarePayment(tx, payment("cage-second"), config));
        assert.equal(
          (
            await sql`select id from payment_notifications where order_id='cage-second' and kind='owner-payment-review'`
          ).length,
          1,
          "paid conflicts alert the owner instead of silently failing",
        );
        assert.equal(
          (
            await sql`select id from payment_notifications where order_id='cage-second' and kind='owner-booking'`
          ).length,
          0,
          "a paid conflict never sends booking confirmation",
        );
        assert.equal(
          (
            await sql<{ status: string }>`select status from commerce_orders where id='cage-second'`
          )[0].status,
          "payment_review",
        );
        assert.equal(
          (await sql`select id from booking_records where order_id='cage-second'`).length,
          0,
        );
        assert.equal(
          (
            await sql`select id from commerce_refunds where order_id='cage-second' and status='pending' and amount_cents=22000`
          ).length,
          1,
        );
        assert.equal(
          (
            await sql`select id from booking_records where order_id in ('cage-first','cage-second') and status='held'`
          ).length,
          0,
        );
      },
    );
    await t.test("a partial membership payment does not block its selected time", async () => {
      const bookingWindow = {
        start: "2027-04-21T22:00:00Z",
        end: "2027-04-21T23:00:00Z",
        participantCount: 1,
      };
      await order("no-hold-partial", {
        productId: "m1",
        kind: "membership",
        recurring: true,
        needsSlot: true,
        resources: ["lane:7"],
        totalCents: 27900,
        regularCents: 22900,
        setupCents: 5000,
        assessment: true,
        bookingWindow,
      });
      await sql.transaction((tx) =>
        fulfillSquarePayment(tx, payment("no-hold-partial", 22900), config),
      );
      assert.equal(
        (await sql`select id from booking_records where order_id='no-hold-partial'`).length,
        0,
      );
      await sql.transaction((tx) =>
        fulfillSquarePayment(
          tx,
          { ...payment("no-hold-partial", 5000), id: "fee-no-hold" },
          config,
        ),
      );
      assert.equal(
        (
          await sql`select id from booking_records where order_id='no-hold-partial' and status='confirmed'`
        ).length,
        1,
      );
    });
    await t.test(
      "duplicate confirmation grants one package with exact expiry and leaves assessment incomplete",
      async () => {
        await order("package");
        const p = payment("package");
        await sql.transaction((tx) => fulfillSquarePayment(tx, p, config));
        await sql.transaction((tx) => fulfillSquarePayment(tx, p, config));
        const [g] = await sql<{
          quantity: number;
          remaining: number;
          starts_at: Date;
          expires_at: Date;
        }>`select * from credit_grants where order_id='package'`;
        assert.equal(g.quantity, 4);
        assert.equal(g.remaining, 4);
        assert.equal(+new Date(g.expires_at) - +new Date(g.starts_at), 120 * 86400000);
        assert.equal((await sql`select * from athlete_assessments`).length, 0);
        assert.equal((await sql`select * from square_payments where order_id='package'`).length, 1);
        await assert.rejects(
          sql.transaction((tx) => fulfillSquarePayment(tx, { ...p, id: "second-charge" }, config)),
        );
      },
    );
    await t.test(
      "expired slot payment enters review and cannot displace a new holder",
      async () => {
        await order("late", { needsSlot: true });
        const start = new Date("2027-01-19T22:00:00Z"),
          end = new Date("2027-01-19T23:00:00Z");
        const old = await sql.transaction((tx) =>
          holdWindow(tx, {
            orderId: "late",
            userId: "parent",
            athleteId: "athlete",
            productId: "s3",
            start,
            end,
            resources: ["lane:1", "coach:one"],
          }),
        );
        await sql`update commerce_orders set hold_until=now()-interval '1 minute' where id='late'`;
        await sql.transaction((tx) => expireHolds(tx));
        const replacement = await sql.transaction((tx) =>
          holdWindow(tx, {
            orderId: null,
            userId: null,
            athleteId: null,
            productId: "individual",
            start,
            end,
            resources: ["lane:1"],
          }),
        );
        await sql.transaction((tx) => fulfillSquarePayment(tx, payment("late"), config));
        assert.equal(
          (await sql<{ status: string }>`select status from commerce_orders where id='late'`)[0]
            .status,
          "payment_review",
        );
        assert.equal(
          (await sql`select * from booking_occupancy where booking_id=${old}`).length,
          0,
        );
        assert.equal(
          (await sql`select * from booking_occupancy where booking_id=${replacement}`).length,
          12,
        );
        assert.equal((await sql`select * from credit_grants where order_id='late'`).length, 0);
      },
    );
    await t.test("admin fee may equal the monthly price without misclassifying the base payment",async()=>{
      await order("equal-fee",{kind:"membership",productId:"m1",recurring:true,regularCents:5000,setupCents:5000,totalCents:10000,needsSlot:false});
      await sql.transaction(tx=>fulfillSquarePayment(tx,{...payment("equal-fee",5000),note:"Prospects Sports Academy Membership"},config));
      assert.equal((await sql`select status from commerce_orders where id='equal-fee'`)[0].status,"pending_fee");
      await sql.transaction(tx=>fulfillSquarePayment(tx,{...payment("equal-fee",5000),id:"fee-equal-fee",note:"Prospects setup fee · Membership"},config));
      assert.equal((await sql`select status from commerce_orders where id='equal-fee'`)[0].status,"paid");
      assert.deepEqual((await sql<{purpose:string}>`select purpose from square_payments where order_id='equal-fee' order by purpose`).map(r=>r.purpose),["base","setup-fee"]);
    });
    await t.test(
      "legacy membership terms are preserved; new assessment appointments use one included session",
      async () => {
        for (const [assessed, currentTerms] of [[false, false], [true, false], [false, true]]) {
          const id = currentTerms ? "current-assessment" : assessed ? "assessed" : "assessment";
          const cents = assessed ? 22900 : 27900;
          await order(id, {
            productId: "m1",
            kind: "membership",
            totalCents: cents,
            regularCents: 22900,
            setupCents: assessed ? 0 : 5000,
            assessment: !assessed,
            initialBookingUsesCredit: currentTerms,
            recurring: true,
            needsSlot: true,
          });
          const start = new Date(currentTerms ? "2027-01-22T22:00:00Z" : assessed ? "2027-01-20T22:00:00Z" : "2027-01-21T22:00:00Z"),
            end = new Date(+start + 3600000);
          const b = await sql.transaction((tx) =>
            holdWindow(tx, {
              orderId: id,
              userId: "parent",
              athleteId: "athlete",
              productId: assessed ? "s2" : "s1",
              start,
              end,
              resources: ["coach:" + id],
            }),
          );
          await sql.transaction((tx) => fulfillSquarePayment(tx, payment(id, 22900), config));
          if (!assessed) {
            assert.equal(
              (await sql<{ status: string }>`select status from booking_records where id=${b}`)[0]
                .status,
              "held",
            );
            assert.equal(
              (await sql<{ status: string }>`select status from commerce_orders where id=${id}`)[0]
                .status,
              "pending_fee",
            );
            assert.equal((await sql`select * from credit_grants where order_id=${id}`).length, 0);
            await sql.transaction((tx) =>
              fulfillSquarePayment(tx, { ...payment(id, 5000), id: "fee-" + id }, config),
            );
          }
          assert.equal(
            (
              await sql<{
                remaining: number;
              }>`select remaining from credit_grants where order_id=${id} and kind='lesson'`
            )[0].remaining,
            assessed || currentTerms ? 3 : 4,
          );
          assert.equal(
            (await sql`select * from credit_uses where booking_id=${b}`).length,
            assessed || currentTerms ? 1 : 0,
          );
          assert.equal(
            (await sql<{ status: string }>`select status from booking_records where id=${b}`)[0]
              .status,
            "confirmed",
          );
        }
      },
    );
    await t.test(
      "a partially paid membership expires without booking and queues one exact refund",
      async () => {
        await order("partial", {
          productId: "m1",
          kind: "membership",
          totalCents: 27900,
          regularCents: 22900,
          setupCents: 5000,
          assessment: true,
          recurring: true,
          needsSlot: true,
        });
        const start = new Date("2027-02-01T22:00:00Z"),
          end = new Date("2027-02-01T23:15:00Z");
        const b = await sql.transaction((tx) =>
          holdWindow(tx, {
            orderId: "partial",
            userId: "parent",
            athleteId: "athlete",
            productId: "s1",
            start,
            end,
            resources: ["coach:partial"],
          }),
        );
        await assert.rejects(
          sql.transaction((tx) =>
            fulfillSquarePayment(tx, { ...payment("partial", 5000), id: "premature-fee" }, config),
          ),
        );
        await sql.transaction((tx) => fulfillSquarePayment(tx, payment("partial", 22900), config));
        await sql`update commerce_orders set hold_until=now()-interval '1 minute' where id='partial'`;
        await sql.transaction((tx) => expireHolds(tx));
        await queueExpiredCheckoutRefunds(sql, "sandbox");
        await queueExpiredCheckoutRefunds(sql, "sandbox");
        const refunds = await sql<{
          amount_cents: number;
          status: string;
        }>`select amount_cents,status from commerce_refunds where order_id='partial'`;
        assert.deepEqual(refunds, [{ amount_cents: 22900, status: "pending" }]);
        assert.equal(
          (await sql<{ status: string }>`select status from booking_records where id=${b}`)[0]
            .status,
          "expired",
        );
        assert.equal((await sql`select * from credit_grants where order_id='partial'`).length, 0);
      },
    );
    await t.test(
      "one unused review rolls once and cannot duplicate across repeated renewal delivery",
      async () => {
        await order("rollover", { productId: "m5", kind: "membership", recurring: true });
        await sql`insert into club_subscriptions(id,order_id,user_id,athlete_id,product_id,customer_id,status,amount_cents) values('sub-roll','rollover','parent','athlete','m5','customer','active',17900)`;
        await sql`insert into credit_grants(id,user_id,athlete_id,order_id,subscription_id,source_key,kind,minutes,quantity,remaining,starts_at,expires_at) values('old-review','parent','athlete','rollover','sub-roll','old-review','remote-review',20,4,2,'2027-01-01T06:00:00Z','2027-02-01T06:00:00Z')`;
        const start = new Date("2027-02-01T06:00:00Z"),
          end = new Date("2027-03-01T06:00:00Z");
        await sql.transaction((tx) => carryOneSession(tx, "sub-roll", start, end, "remote-review"));
        await sql.transaction((tx) => carryOneSession(tx, "sub-roll", start, end, "remote-review"));
        assert.equal(
          (
            await sql<{
              remaining: number;
            }>`select remaining from credit_grants where id='old-review'`
          )[0].remaining,
          1,
        );
        assert.equal(
          (
            await sql`select id from credit_grants where subscription_id='sub-roll' and rollover=true`
          ).length,
          1,
        );
        await sql.transaction((tx) =>
          carryOneSession(tx, "sub-roll", end, new Date("2027-04-01T05:00:00Z"), "remote-review"),
        );
        assert.equal(
          (
            await sql`select id from credit_grants where subscription_id='sub-roll' and rollover=true`
          ).length,
          1,
        );
      },
    );
    await t.test("payment verification requires COMPLETED and a matching immutable order", () => {
      const o = { id: "x", square_customer_id: "customer", total_cents: 22000 } as SquareOrder;
      assert.equal(verifiedPayment({ ...payment("x"), status: "APPROVED" }, o, "location"), false);
      assert.throws(() =>
        verifiedPayment({ ...payment("x"), referenceId: "other" }, o, "location"),
      );
    });
  } finally {
    await db.close();
  }
});

test("Queued receipts isolate environments, retry safely, and restrict Sandbox tests to the owner", async () => {
  const { deliverPaymentNotifications } = await import("./square-notifications.server");
  const db = new PGlite();
  try {
    for (const file of (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + file, "utf8"));
    const sql = wrap(db);
    async function notice(
      id: string,
      environment: string,
      user = "owner",
      email = "owner@example.test",
    ) {
      await sql`insert into commerce_orders(id,request_key,user_id,email,product_id,kind,snapshot,total_cents,payment_provider,payment_environment,receipt_url)
        values(${id},${id},${user},${email},'individual','cage','{"title":"Cage booking"}'::jsonb,2500,'square',${environment},${"https://squareupsandbox.com/receipt/" + id})`;
      await sql`insert into payment_notifications(id,order_id,kind) values(${id},${id},'receipt')`;
    }
    await notice("sandbox-owner", "sandbox");
    await notice("sandbox-other", "sandbox", "other", "other@example.test");
    await notice("sandbox-wrong-email", "sandbox", "owner", "other@example.test");
    await notice("production", "production");
    const calls: { body: { to: string[]; text: string; subject: string }; key: string }[] = [];
    let fail = false;
    const send: typeof fetch = async (_url, options) => {
      calls.push({
        body: JSON.parse(String(options?.body)),
        key: new Headers(options?.headers).get("Idempotency-Key")!,
      });
      return new Response(
        JSON.stringify(fail ? { error: "temporary failure" } : { id: "email-accepted" }),
        { status: fail ? 503 : 200 },
      );
    };
    const email = { key: "offline-fixture", from: "sender@example.test" };
    const sandbox = { environment: "sandbox" as const, origin: "https://preview.example.test" };
    const production = {
      environment: "production" as const,
      origin: "https://production.example.test",
    };
    await deliverPaymentNotifications(sql, sandbox, email, undefined, send);
    assert.equal(calls.length, 0, "ordinary Sandbox worker sends no customer email");
    await deliverPaymentNotifications(sql, production, email, undefined, send);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].key, "production");
    assert.match(calls[0].body.text, /production.example.test\/family/);
    const owner = { userId: "owner", email: "owner@example.test" };
    await assert.rejects(
      deliverPaymentNotifications(sql, production, email, owner, send),
      /Sandbox-only/,
    );
    fail = true;
    await deliverPaymentNotifications(sql, sandbox, email, owner, send);
    assert.equal(
      (
        await sql<{
          status: string;
        }>`select status from payment_notifications where id='sandbox-owner'`
      )[0].status,
      "pending",
    );
    fail = false;
    const ids = await deliverPaymentNotifications(sql, sandbox, email, owner, send);
    assert.deepEqual(ids, ["email-accepted"]);
    assert.equal(calls[1].key, calls[2].key, "retries retain provider idempotency key");
    assert.deepEqual(calls[2].body.to, ["owner@example.test"]);
    assert.match(calls[2].body.subject, /Sandbox booking receipt test/);
    assert.match(calls[2].body.text, /receipt\/sandbox-owner/);
    assert.match(calls[2].body.text, /No real money/);
    await deliverPaymentNotifications(sql, sandbox, email, owner, send);
    assert.equal(calls.length, 3, "sent receipt cannot be sent again");
    const remaining = await sql<{
      id: string;
    }>`select id from payment_notifications where status='pending' order by id`;
    assert.deepEqual(
      remaining.map((r) => r.id),
      ["sandbox-other", "sandbox-wrong-email"],
    );
    // A real owner recipient is independently verified; customers never receive the owner alert.
    await sql`insert into "user"(id,name,email,"emailVerified","createdAt","updatedAt") values('alert-owner','Synthetic owner','alerts@example.test',true,now(),now())`;
    await sql`insert into owner_grants(email,user_id) values('alerts@example.test','alert-owner')`;
    await sql`insert into owner_grants(email,user_id,revoked_at) values('revoked@example.test','revoked-owner',now())`;
    await notice("paid-cages", "production", "customer", "customer@example.test");
    await sql`update commerce_orders set total_cents=12000,status='paid',snapshot='{"title":"Team cage"}'::jsonb where id='paid-cages'`;
    await sql`insert into booking_records(id,order_id,product_id,starts_at,ends_at,resources,status) values('two-cages','paid-cages','team','2027-04-17T20:00:00Z','2027-04-17T21:00:00Z','["lane:5","lane:6"]'::jsonb,'confirmed')`;
    await sql`insert into payment_notifications(id,order_id,kind) values('owner-booking:paid-cages','paid-cages','owner-booking')`;
    fail = true;
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages", true);
    assert.equal(
      (await sql`select status from payment_notifications where id='owner-booking:paid-cages'`)[0]
        .status,
      "pending",
    );
    fail = false;
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages", true);
    const alert = calls.at(-1)!;
    assert.deepEqual(alert.body.to, ["alerts@example.test"]);
    assert.match(alert.body.text, /customer@example.test/);
    assert.match(alert.body.text, /Saturday, April 17, 2027/);
    assert.match(alert.body.text, /3:00 PM CDT–4:00 PM CDT/);
    assert.match(alert.body.text, /Lane 5/);
    assert.match(alert.body.text, /Lane 6/);
    assert.match(alert.body.subject, /\$120\.00/);
    assert.match(alert.body.text, /Booking status: confirmed/);
    assert.equal(alert.key, calls.at(-2)!.key, "owner retries preserve provider idempotency");
    const count = calls.length;
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages", true);
    assert.equal(calls.length, count, "owner alert is not sent twice");
    assert.equal(
      (await sql`select status from payment_notifications where id='paid-cages'`)[0].status,
      "pending",
      "owner recovery does not resend customer receipts",
    );
    await sql`insert into payment_notifications(id,order_id,kind) values('owner-review:paid-cages','paid-cages','owner-payment-review')`;
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages", true);
    assert.match(calls.at(-1)!.body.text, /no booking was confirmed/);
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages");
    const thanks = calls.at(-1)!;
    assert.deepEqual(thanks.body.to, ["customer@example.test"]);
    assert.match(thanks.body.subject, /Thank you for booking/);
    assert.match(thanks.body.text, /look forward to seeing you at your reserved time/);
    assert.match(thanks.body.text, /Saturday, April 17, 2027/);
    assert.match(thanks.body.text, /3:00 PM CDT–4:00 PM CDT/);
    assert.match(thanks.body.text, /Lane 5/);
    assert.match(thanks.body.text, /Lane 6/);
    assert.match(thanks.body.text, /3804 S\. Elm Pl\./);
    const thankedCount = calls.length;
    await deliverPaymentNotifications(sql, production, email, undefined, send, "paid-cages");
    assert.equal(calls.length, thankedCount, "thank-you is the existing receipt, sent once");
  } finally {
    await db.close();
  }
});
