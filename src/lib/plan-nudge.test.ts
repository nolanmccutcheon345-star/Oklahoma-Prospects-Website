import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import { planSuggestion } from "./plan-nudge";
import { planNudgeFor } from "./plan-nudge.server";

// Synthetic catalog values (not published prices): the math must follow whatever is live.
const catalog = (dropIn: number) => ({
  cages: [
    { id: "individual", name: "Cage", price: dropIn, unit: "/ hour", summary: "", lanes: "" },
    { id: "team", name: "Team cage", price: 99, unit: "/ hour", summary: "", lanes: "" },
  ],
  cagePlans: [
    { id: "big", name: "Big Pass", price: 150, hours: 8, period: "/ month" },
    { id: "small", name: "Small Pass", price: 60, hours: 2, period: "/ month" },
    { id: "mid", name: "Mid Pass", price: 100, hours: 4, period: "/ month" },
  ],
  lessons: [{ id: "L60", name: "Hitting 60", discipline: "Hitting", price: 70, minutes: 60 }],
  memberships: [
    { id: "g", name: "Group Plan", price: 100, lessons: 4, minutes: 60, remote: 0, detail: "Small-group sessions", includes: [], featured: false },
    { id: "p60", name: "Plan Sixty", price: 250, lessons: 4, minutes: 60, remote: 0, detail: "Private", includes: [], featured: false },
    { id: "p30", name: "Plan Thirty", price: 120, lessons: 4, minutes: 30, remote: 0, detail: "Private", includes: [], featured: false },
  ],
}) as unknown as Parameters<typeof planSuggestion>[0];

test("cage suggestion picks the smallest pass that covers the booked hours, with live math", () => {
  const s = planSuggestion(catalog(40), { kind: "cage", bookings: 2, laneMinutes: 180 });
  assert.equal(s?.planId, "mid"); // 3 hours booked → 4-hour pass
  assert.match(s!.headline, /Mid Pass would have saved you \$20\.00/); // 3 × $40 − $100
  assert.match(s!.detail, /3 hours/);
  assert.match(s!.detail, /\$120\.00/);
  // Repricing the drop-in changes the result without code changes.
  const cheaper = planSuggestion(catalog(30), { kind: "cage", bookings: 2, laneMinutes: 180 });
  assert.equal(cheaper?.planId, "mid");
  assert.match(cheaper!.headline, /Booking regularly\? Look at Mid Pass/); // $90 < $100: no fake savings
  assert.match(cheaper!.detail, /\$25\.00 per included hour vs \$30\.00 drop-in/);
  // No pass beats drop-in → no prompt.
  assert.equal(planSuggestion(catalog(10), { kind: "cage", bookings: 2, laneMinutes: 120 }), null);
});

test("lesson suggestion uses matching-length private plans only and requires real savings", () => {
  const s = planSuggestion(catalog(40), { kind: "lesson", productId: "L60" });
  assert.equal(s?.planId, "p60");
  assert.match(s!.headline, /saves \$30\.00 a month/); // 4 × $70 − $250
  assert.match(s!.detail, /\$280\.00 at \$70\.00 each/);
  const pricey = catalog(40);
  (pricey.lessons[0] as { price: number }).price = 60; // 4 × $60 < $250
  assert.equal(planSuggestion(pricey, { kind: "lesson", productId: "L60" }), null);
  assert.equal(planSuggestion(catalog(40), { kind: "lesson", productId: "missing" }), null);
});

test("signals are household-scoped, environment-scoped and fire only at the moments of value", async () => {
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
    await sql`insert into club_households(id,primary_email) values('fam-a','a@example.invalid'),('fam-b','b@example.invalid')`;
    let n = 0;
    const order = async (household: string, kind: string, product: string, env = "production", status = "paid") => {
      const id = `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
      await sql`insert into commerce_orders(id,request_key,email,product_id,kind,snapshot,total_cents,status,payment_provider,payment_environment,household_id) values(${id},${id},'fixture@example.invalid',${product},${kind},'{}',1000,${status},'square',${env},${household})`;
      if (kind === "cage" || kind === "lesson") {
        const start = new Date(Date.now() + n * 86_400_000);
        start.setUTCMinutes(0, 0, 0);
        const end = new Date(start.getTime() + 3_600_000);
        await sql`insert into booking_records(id,order_id,product_id,starts_at,ends_at,resources,status) values(${"b" + id},${id},${product},${start.toISOString()},${end.toISOString()},${JSON.stringify(kind === "cage" ? ["lane:6"] : ["coach:qa"])}::jsonb,'confirmed')`;
      }
      return id;
    };
    const lesson1 = await order("fam-a", "lesson", "L60");
    assert.deepEqual(await planNudgeFor(sql, ["fam-a"], lesson1), { kind: "lesson", productId: "L60" });
    assert.equal(await planNudgeFor(sql, ["fam-b"], lesson1), null, "other households see nothing");
    const sandboxLesson = await order("fam-a", "lesson", "L60", "sandbox");
    assert.deepEqual(await planNudgeFor(sql, ["fam-a"], sandboxLesson), { kind: "lesson", productId: "L60" });
    const lesson2 = await order("fam-a", "lesson", "L60");
    assert.equal(await planNudgeFor(sql, ["fam-a"], lesson2), null, "second lesson: no repeat prompt");

    const cage1 = await order("fam-b", "cage", "individual");
    assert.equal(await planNudgeFor(sql, ["fam-b"], cage1), null, "first cage booking: no prompt");
    await order("fam-b", "cage", "team");
    const cage2 = await order("fam-b", "cage", "individual");
    assert.deepEqual(await planNudgeFor(sql, ["fam-b"], cage2), { kind: "cage", bookings: 2, laneMinutes: 120 });
    const pending = await order("fam-b", "cage", "individual", "production", "pending");
    assert.equal(await planNudgeFor(sql, ["fam-b"], pending), null, "unpaid orders never prompt");
    await order("fam-b", "cage-plan", "small");
    assert.equal(await planNudgeFor(sql, ["fam-b"], cage2), null, "recent pass buyers are not prompted");
    assert.equal(await planNudgeFor(sql, [], cage2), null);
  } finally {
    await db.close();
  }
});
