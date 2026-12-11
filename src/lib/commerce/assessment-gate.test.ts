import test from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "../db";
import { ASSESSMENT_LOCK_MESSAGE, eligibility } from "../pricing";
import { checkoutInput, type CheckoutInput } from "./contracts";
import { emptyDevelopment } from "../pd/empty";
import {
  assertAthleteMayPurchase,
  assertStoredOrderAllowed,
  householdAssessmentIds,
  loadVerifiedAssessmentIds,
  verifiedAssessmentOnFile,
} from "./assessment-gate.server";

test("no product requires an assessment and no first-month assessment fee is charged", () => {
  // Owner decision 2026-12-10: first lesson doubles as the assessment at the normal price.
  for (const id of ["s1", "s4", "s9"] as const) {
    const rule = eligibility("lesson", id, false);
    assert.equal(rule.locked, false, id);
    assert.equal(rule.assessment, true);
    assert.equal(rule.setupCents, 0);
  }
  for (const [kind, id] of [
    ["lesson", "s2"],
    ["lesson", "s3"],
    ["lesson", "s5"],
    ["lesson", "s6"],
    ["package", "p1"],
    ["membership", "m1"],
    ["membership", "m2"],
    ["membership", "m3"],
    ["membership", "m4"],
    ["membership", "m5"],
    ["cage", "individual"],
    ["cage-plan", "prospect"],
  ] as const) {
    for (const done of [false, true]) {
      const rule = eligibility(kind, id, done, 5000);
      assert.equal(rule.locked, false, `${kind}:${id}`);
      assert.equal(rule.setupCents, 0, `${kind}:${id}`);
    }
  }
  // A client-supplied assessment flag is not part of the checkout contract.
  assert.throws(() => checkoutInput.parse({ assessed: true, hasAssessment: true }));
});

function wrap(query: PGlite["query"], transaction?: Sql["transaction"]): Sql {
  const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
    (
      await query(
        parts.reduce((text, part, index) => text + (index ? `$${index}` : "") + part, ""),
        values,
      )
    ).rows) as Sql;
  sql.query = (async (text: string, values: unknown[] = []) =>
    (await query(text, values)).rows) as Sql["query"];
  sql.transaction =
    transaction ??
    (async () => {
      throw new Error("Nested transactions are not supported.");
    });
  return sql;
}

function failingAssessments(inner: Sql): Sql {
  const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) => {
    if (parts.join("").includes("athlete_assessments")) throw new Error("assessment lookup failed");
    return inner(parts, ...values);
  }) as Sql;
  sql.query = inner.query.bind(inner);
  sql.transaction = inner.transaction.bind(inner);
  return sql;
}

function request(extra: Partial<CheckoutInput>): CheckoutInput {
  return {
    requestId: randomUUID(),
    productId: "p1",
    kind: "package",
    email: "parent@example.invalid",
    name: "Parent Example",
    household: true,
    consent: true,
    athleteCount: 1,
    laneIds: [],
    ...extra,
  };
}

test("server checkout denies siblings and forged ids, and never requires an assessment", async () => {
  const db = new PGlite();
  const previousSql = (globalThis as { __pgSqlPromise__?: Promise<Sql> }).__pgSqlPromise__;
  try {
    for (const name of (await readdir("migrations")).filter((file) => file.endsWith(".sql")).sort())
      await db.exec(await readFile(`migrations/${name}`, "utf8"));
    const sql = wrap(db.query.bind(db), (work) =>
      db.transaction((tx) => work(wrap(tx.query.bind(tx) as PGlite["query"]))),
    );
    await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values
      ('parent','parent@example.invalid','Parent',true,now(),now()),
      ('other','other@example.invalid','Other',true,now(),now())`;
    await sql`insert into profiles(user_id,email,name,role,family_id) values
      ('parent','parent@example.invalid','Parent','parent','family-parent'),
      ('other','other@example.invalid','Other','parent','family-other')`;
    await sql`insert into club_athletes(id,user_id,household_email,name) values
      ('kid-a','parent','parent@example.invalid','Assessed Sibling'),
      ('kid-b','parent','parent@example.invalid','Waiting Sibling'),
      ('kid-c','other','other@example.invalid','Other Household')`;
    await sql`insert into athlete_assessments(id,athlete_id,discipline,coach_user_id,completed_at,notes)
      values('assess-a','kid-a','Pitching','coach-user',now(),'Verified new player assessment')`;
    await sql`insert into club_staff(id,name,email,role,active) values('staff','Gate Coach','coach@example.invalid','coach',true)`;
    await sql`insert into club_staff_services(staff_id,service_id,profit_split) values('staff','s1',60),('staff','s2',60),('staff','s3',60)`;
    await sql`insert into service_resources(service_id,lane_ids) values('s1','["1"]'::jsonb),('s2','["1"]'::jsonb),('s3','["1"]'::jsonb)`;
    const file = emptyDevelopment();
    file.families = [{
      id: "family-parent",
      email: "parent@example.invalid",
      name: "Household",
      parentName: "Parent",
      phone: "",
      athleteIds: ["kid-a", "kid-b"],
    }];
    file.athletes = [{
      id: "kid-b",
      firstName: "Waiting",
      lastName: "Sibling",
      sport: "baseball",
      position: "",
      throws: "R",
      bats: "R",
      birthDate: "2014-01-01",
      graduationYear: 2032,
      familyId: "family-parent",
      coachIds: [],
      opLevel: 0,
      assessmentComplete: true,
      school: "",
      city: "",
      notes: "",
      tags: [],
    }];
    file.coaches = [{
      id: "gate-coach",
      name: "Gate Coach",
      email: "coach@example.invalid",
      specialties: ["Pitching"],
      active: true,
    }];
    await sql`insert into pd_working_file(id,payload,revision) values('club',${JSON.stringify(file)},0)`;

    const parent = { billingHouseholdIds: [] as string[], role: "parent" };
    const { resolveIdentity } = await import("../identity.server");
    const me = await resolveIdentity(sql, "parent");
    const other = await resolveIdentity(sql, "other");
    parent.billingHouseholdIds = me.billingHouseholdIds;
    assert.ok(parent.billingHouseholdIds.length > 0);

    assert.equal(await verifiedAssessmentOnFile(sql, "kid-a"), true);
    assert.equal(await verifiedAssessmentOnFile(sql, "kid-b"), false);
    const ids = await householdAssessmentIds(sql, me.billingHouseholdIds);
    assert.equal(ids.has("kid-a"), true);
    assert.equal(ids.has("kid-b"), false);
    assert.equal(ids.has("kid-c"), false);

    const broken = failingAssessments(sql);
    assert.equal(await verifiedAssessmentOnFile(broken, "kid-a"), false);
    assert.equal((await householdAssessmentIds(broken, me.billingHouseholdIds)).size, 0);
    assert.equal((await loadVerifiedAssessmentIds(broken)).size, 0);
    await assertAthleteMayPurchase(broken, {
      athleteId: "kid-a",
      kind: "lesson",
      productId: "s1",
      billingHouseholdIds: me.billingHouseholdIds,
      role: "parent",
    });
    const unassessedMember = await assertAthleteMayPurchase(broken, {
      athleteId: "kid-a", kind: "membership", productId: "m1",
      billingHouseholdIds: me.billingHouseholdIds, role: "parent",
    });
    assert.equal(unassessedMember.assessed, false);

    await assert.rejects(
      assertAthleteMayPurchase(sql, {
        athleteId: "kid-c",
        kind: "lesson",
        productId: "s1",
        billingHouseholdIds: me.billingHouseholdIds,
        role: "parent",
      }),
      /not in your household/,
    );
    await assert.rejects(
      assertAthleteMayPurchase(sql, {
        athleteId: "forged-athlete",
        kind: "lesson",
        productId: "s1",
        billingHouseholdIds: me.billingHouseholdIds,
        role: "parent",
      }),
      /not in your household/,
    );
    const unassessedPackage = await assertAthleteMayPurchase(sql, {
      athleteId: "kid-b",
      kind: "package",
      productId: "p1",
      billingHouseholdIds: me.billingHouseholdIds,
      role: "parent",
    });
    assert.equal(unassessedPackage.athleteId, "kid-b");
    assert.equal(unassessedPackage.assessed, false);
    const assessedLesson = await assertAthleteMayPurchase(sql, {
      athleteId: "kid-a",
      kind: "lesson",
      productId: "s3",
      billingHouseholdIds: me.billingHouseholdIds,
      role: "parent",
    });
    assert.equal(assessedLesson.assessed, true);
    const siblingAssessment = await assertAthleteMayPurchase(sql, {
      athleteId: "kid-b",
      kind: "lesson",
      productId: "s9",
      billingHouseholdIds: me.billingHouseholdIds,
      role: "parent",
    });
    assert.equal(siblingAssessment.assessed, false);

    const stored = {
      athlete_id: "kid-b",
      kind: "membership",
      product_id: "m1",
      snapshot: { kind: "membership", productId: "m1", assessment: true },
    };
    await assertStoredOrderAllowed(sql, stored, me);
    await assertStoredOrderAllowed(
      sql,
      { ...stored, athlete_id: "kid-a" },
      me,
    );
    const tamperedAssessmentFlag = {
      athlete_id: "kid-b",
      kind: "lesson",
      product_id: "s1",
      snapshot: { kind: "lesson", productId: "s3", assessment: true },
    };
    // Snapshot flags are still not authority, but no product is assessment-locked anymore.
    await assertStoredOrderAllowed(sql, tamperedAssessmentFlag, me);
    await assert.rejects(
      assertStoredOrderAllowed(
        sql,
        { ...stored, athlete_id: "kid-c" },
        me,
      ),
      /not in your household/,
    );
    await assert.rejects(
      assertStoredOrderAllowed(
        sql,
        { ...stored, athlete_id: "kid-a" },
        other,
      ),
      /not in your household/,
    );

    (globalThis as { __pgSqlPromise__?: Promise<Sql> }).__pgSqlPromise__ = Promise.resolve(sql);
    const { quoteForRequest, checkoutContext } = await import("./checkout.server");
    const { H3Event } = await import("h3-v2");
    const requestStorage = (
      globalThis as Record<symbol, AsyncLocalStorage<{ h3Event: InstanceType<typeof H3Event> }>>
    )[Symbol.for("tanstack-start:event-storage")];
    const inRequest = <T>(fn: () => Promise<T>) =>
      requestStorage.run(
        {
          h3Event: new H3Event(
            new Request("https://club.example.invalid/pay", {
              method: "POST",
              headers: { "sec-fetch-site": "same-origin" },
            }),
          ),
        },
        fn,
      );
    const context = await checkoutContext("parent");
    const byId = Object.fromEntries(context.athletes.map((athlete) => [athlete.id, athlete.assessmentComplete]));
    assert.equal(byId["kid-a"], true);
    assert.equal(byId["kid-b"], false);
    assert.equal("kid-c" in byId, false);
    const otherContext = await checkoutContext("other");
    assert.deepEqual(otherContext.athletes.map((athlete) => athlete.id), ["kid-c"]);
    assert.equal(otherContext.athletes[0]?.assessmentComplete, false);

    await inRequest(async () => {
      await assert.rejects(quoteForRequest(request({ productId: "p1", kind: "package" }), true, "parent"), /Add your athlete/);
      // Owner decision 2026-12-10: no assessment gate and no first-month assessment fee.
      const unassessedLesson = await quoteForRequest(request({ athleteId: "kid-b", productId: "s3", kind: "lesson", coachId: "gate-coach" }), true, "parent");
      assert.equal(unassessedLesson.athleteId, "kid-b");
      assert.equal(unassessedLesson.quote.setupCents, 0);
      assert.equal(unassessedLesson.quote.assessment, false);
      const unassessedPack = await quoteForRequest(request({ athleteId: "kid-b", productId: "p1", kind: "package" }), true, "parent");
      assert.equal(unassessedPack.quote.setupCents, 0);
      const firstMember = await quoteForRequest(request({ athleteId: "kid-b", productId: "m1", kind: "membership", coachId: "gate-coach" }), true, "parent");
      assert.equal(firstMember.quote.setupCents, 0);
      assert.equal(firstMember.quote.assessment, false);
      assert.equal(firstMember.quote.totalCents, firstMember.quote.regularCents);
      assert.equal(firstMember.quote.lines.some((line) => /assessment/i.test(line.label)), false);
      const remote = await quoteForRequest(request({ athleteId: "kid-b", productId: "m5", kind: "membership" }), true, "parent");
      assert.equal(remote.quote.setupCents, 0);
      assert.equal(remote.quote.needsSlot, false);
      assert.equal(remote.quote.totalCents, remote.quote.regularCents);
      const openAssessment = await quoteForRequest(request({ athleteId: "kid-b", productId: "s1", kind: "lesson", coachId: "gate-coach" }), true, "parent");
      assert.equal(openAssessment.quote.assessment, true);
      assert.equal(openAssessment.quote.totalCents > 0, true);
      assert.equal(openAssessment.athleteId, "kid-b");
      const siblingLesson = await quoteForRequest(request({ athleteId: "kid-a", productId: "s3", kind: "lesson", coachId: "gate-coach" }), true, "parent");
      assert.equal(siblingLesson.quote.assessment, false);
      assert.equal(siblingLesson.athleteId, "kid-a");
      const siblingMembership = await quoteForRequest(request({ athleteId: "kid-a", productId: "m1", kind: "membership", coachId: "gate-coach" }), true, "parent");
      assert.equal(siblingMembership.quote.setupCents, 0);
      assert.equal(siblingMembership.quote.productId, "m1");
      await assert.rejects(quoteForRequest(request({ athleteId: "kid-c", productId: "s1", kind: "lesson", coachId: "gate-coach" }), true, "parent"), /not in your household/);
      await assert.rejects(quoteForRequest(request({ athleteId: "forged-athlete", productId: "s1", kind: "lesson", coachId: "gate-coach" }), true, "parent"), /not in your household/);
      await assert.rejects(quoteForRequest(request({ athleteId: "kid-a", productId: "not-a-service", kind: "lesson", coachId: "gate-coach" }), true, "parent"), /unavailable/);
      await assert.rejects(quoteForRequest(request({ athleteId: "kid-a", productId: "s3", kind: "lesson", coachId: "forged-coach" }), true, "parent"), /not assigned/);
      await assert.rejects(quoteForRequest(request({ athleteId: "kid-b", productId: "p1", kind: "package" }), true, "other"), /not in your household/);
      // Deactivating the assessment services and the retired setup-fee row breaks nothing.
      await sql`update club_services set active=false where id in ('s1','s4','s9','assessment-setup')`;
      const afterDeactivation = await quoteForRequest(request({ athleteId: "kid-b", productId: "m1", kind: "membership", coachId: "gate-coach" }), true, "parent");
      assert.equal(afterDeactivation.quote.setupCents, 0);
      assert.equal(afterDeactivation.quote.totalCents, afterDeactivation.quote.regularCents);
      const lessonAfterDeactivation = await quoteForRequest(request({ athleteId: "kid-b", productId: "s3", kind: "lesson", coachId: "gate-coach" }), true, "parent");
      assert.equal(lessonAfterDeactivation.quote.setupCents, 0);
      await assert.rejects(quoteForRequest(request({ athleteId: "kid-b", productId: "s1", kind: "lesson", coachId: "gate-coach" }), true, "parent"), /unavailable/);
    });
  } finally {
    (globalThis as { __pgSqlPromise__?: Promise<Sql> }).__pgSqlPromise__ = previousSql;
    await db.close();
  }
});
