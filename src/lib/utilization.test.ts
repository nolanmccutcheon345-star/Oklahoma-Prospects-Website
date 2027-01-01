import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import { buildUtilization, openMinutesInHour, utilizationRange, UTILIZATION_RESOURCES } from "./utilization";
import { operationsHealthFor, utilizationFor } from "./operations-health.server";
import { recordAcquisitionFor } from "./acquisition.server";
import { chicagoInstant } from "./scheduling";

test("open lane-hours follow posted facility hours and the rentable spaces", () => {
  assert.equal(UTILIZATION_RESOURCES.length, 6);
  assert.equal(openMinutesInHour(1, 9), 0); // Monday before 10 AM
  assert.equal(openMinutesInHour(1, 10), 60);
  assert.equal(openMinutesInHour(1, 20), 60); // 8–9 PM open on weekdays
  assert.equal(openMinutesInHour(6, 20), 0); // Saturday closes at 8 PM
  assert.equal(openMinutesInHour(0, 11), 0); // Sunday opens at noon
  // Thursday 2026-12-10 noon Central; 7 complete days = Thu 12/3 through Wed 12/9.
  const now = new Date("2026-12-10T18:00:00Z");
  assert.deepEqual(utilizationRange(7, now), { from: "2026-12-03", toExclusive: "2026-12-10" });
  const w = buildUtilization(
    [
      { dow: 1, hour: 18, cells: 12 }, // one lane-hour Monday 6 PM
      { dow: 1, hour: 18, cells: 6 },
      { dow: 2, hour: 23, cells: 12 }, // outside posted hours
    ],
    7,
    now,
  );
  assert.equal(w.from, "2026-12-03");
  assert.equal(w.to, "2026-12-09");
  // Weekly open lane-hours: (5×11 + 10 + 8) × 6 spaces.
  assert.equal(w.openHours, (5 * 11 + 10 + 8) * 6);
  assert.equal(w.bookedHours, 1.5);
  assert.equal(w.outsideHoursBooked, 1);
  const mon6 = w.slots.find((s) => s.dow === 1 && s.hour === 18);
  assert.deepEqual(mon6, { dow: 1, hour: 18, bookedHours: 1.5, openHours: 6 });
  assert.equal(w.byWeekday[0].openHours, 8 * 6);
  assert.equal(w.slots.some((s) => s.dow === 0 && s.hour === 11), false);
});

function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

test("owner summary reports utilization and account sources; other roles are denied", async () => {
  const db = new PGlite();
  const wrap = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (await query(parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""), values)).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) =>
      (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) => db.transaction((tx) => work(wrap(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  try {
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + name, "utf8"));
    const sql = wrap(db.query.bind(db));
    for (const [id, role] of [
      ["owner", "admin"],
      ["coach", "coach"],
      ["parent", "parent"],
      ["player", "player"],
      ["fake", "admin"],
    ]) {
      await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values(${id},${id + "@example.invalid"},${"QA TEST " + id},true,now(),now())`;
      await sql`insert into profiles(user_id,email,name,role) values(${id},${id + "@example.invalid"},${"QA TEST " + id},${role})`;
    }
    await sql`insert into owner_grants(email,user_id) values('owner@example.invalid','owner')`;
    for (const id of ["coach", "parent", "player", "fake"])
      await assert.rejects(() => operationsHealthFor(sql, id), /Owner access/);

    // Synthetic bookings three days ago, 3–4 PM Central.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
    const day = addDays(today, -3);
    const start = chicagoInstant(day, "15:00");
    const end = chicagoInstant(day, "16:00");
    await sql`insert into commerce_orders(id,request_key,email,product_id,kind,snapshot,total_cents,status,payment_provider,payment_environment) values('prod','prod','fixture@example.invalid','individual','cage','{}',5000,'paid','square','production'),('sandbox','sandbox','fixture@example.invalid','individual','cage','{}',5000,'paid','square','sandbox')`;
    const book = async (id: string, orderId: string | null, lane: string, status = "confirmed") => {
      await sql`insert into booking_records(id,order_id,product_id,starts_at,ends_at,resources,status) values(${id},${orderId},'individual',${start.toISOString()},${end.toISOString()},${JSON.stringify([lane])}::jsonb,${status})`;
      for (let ms = start.getTime(); ms < end.getTime(); ms += 300_000)
        await sql`insert into booking_occupancy(resource_id,slot_at,booking_id) values(${lane},${new Date(ms).toISOString()},${id})`;
    };
    await book("b-prod", "prod", "lane:6");
    await book("b-credit", null, "lane:5");
    await book("b-sandbox", "sandbox", "lane:7");
    await book("b-cancelled", null, "lane:1", "cancelled");
    await book("b-block", null, "lane:2");
    await sql`insert into facility_blocks(id,booking_id,title,created_by) values('00000000-0000-4000-8000-000000000001','b-block','QA TEST closure','owner')`;

    const w = await utilizationFor(sql, 30);
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    const slot = w.slots.find((s) => s.dow === dow && s.hour === 15);
    assert.ok(slot, "3 PM is inside posted hours every day");
    assert.equal(slot.bookedHours, 2, "production + credit booking only");
    assert.equal(w.bookedHours, 2);

    await recordAcquisitionFor(sql, "parent", { heardAbout: "google_maps", utmSource: "gbp" });
    const summary = await operationsHealthFor(sql, "owner");
    assert.equal(summary.utilization.last30.bookedHours, 2);
    assert.equal(summary.utilization.last90.bookedHours, 2);
    assert.equal(summary.acquisition.last30.accounts, 5);
    assert.equal(summary.acquisition.last30.withSource, 1);
    assert.deepEqual(summary.acquisition.last30.heardAbout, [{ value: "google_maps", count: 1 }]);
    assert.deepEqual(summary.acquisition.last30.utmSources, [{ value: "gbp", count: 1 }]);
    assert.doesNotMatch(JSON.stringify(summary), /example\.invalid|QA TEST/);
  } finally {
    await db.close();
  }
});
