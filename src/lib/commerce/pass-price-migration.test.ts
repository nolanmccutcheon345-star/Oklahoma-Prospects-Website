import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Square, SquareClient } from "square";
import type { Sql } from "../db";
import { migrateOne, planPassMigration, rollbackOne, summarize } from "./pass-price-migration";
import { syncSquareInvoice } from "./square-webhook.server";

function wrap(db: PGlite): Sql {
  const client = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (await query(parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""), values)).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) => (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) => db.transaction((tx) => work(client(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  return client(db.query.bind(db));
}

const NOW = new Date("2027-01-05T18:00:00Z");
const plan = (cents: number) =>
  ({
    type: "SUBSCRIPTION_PLAN_VARIATION",
    presentAtAllLocations: true,
    subscriptionPlanVariationData: {
      phases: [{ cadence: "MONTHLY", pricing: { type: "STATIC", priceMoney: { amount: BigInt(cents), currency: "USD" } } }],
    },
  }) as unknown as Square.CatalogObject;

/** Synthetic Square double: records calls; never touches a real account. */
function fakeSquare(subs: Record<string, Partial<Square.Subscription>>) {
  const calls: string[] = [];
  const variations: Record<string, number> = { "old-prospect": 6500, "new-prospect": 5000, "old-allstar": 12500, "new-allstar": 9000 };
  const client = {
    subscriptions: {
      get: async ({ subscriptionId }: { subscriptionId: string }) => ({ subscription: { id: subscriptionId, ...subs[subscriptionId] } }),
      swapPlan: async ({ subscriptionId, newPlanVariationId }: { subscriptionId: string; newPlanVariationId: string }) => {
        calls.push(`swap:${subscriptionId}:${newPlanVariationId}`);
        subs[subscriptionId].actions = [{ id: `act-${subscriptionId}`, type: "SWAP_PLAN", effectiveDate: "2027-01-20", newPlanVariationId }];
        return {};
      },
      deleteAction: async ({ subscriptionId, actionId }: { subscriptionId: string; actionId: string }) => {
        calls.push(`delete:${subscriptionId}:${actionId}`);
        subs[subscriptionId].actions = [];
        return {};
      },
    },
    catalog: { object: { get: async ({ objectId }: { objectId: string }) => ({ object: plan(variations[objectId] ?? 1) }) } },
  } as unknown as SquareClient;
  return { client, calls };
}

test("synthetic rehearsal: plan, move, verify next renewal, rollback", async (t) => {
  const db = new PGlite();
  try {
    for (const file of (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + file, "utf8"));
    const sql = wrap(db);
    // Synthetic catalog edit + synthetic QA TEST subscribers (test database only).
    await sql`update club_services set price=50 where id='prospect'`;
    await sql`update club_services set price=90 where id='all-star'`;
    await sql`update club_services set price=185 where id='elite-family'`;
    const subs: [string, string, number, string, string][] = [
      ["sub-ok-1", "prospect", 6500, "2027-01-20T06:00:00Z", "active"],
      ["sub-ok-2", "all-star", 12500, "2027-01-25T06:00:00Z", "active"],
      ["sub-soon", "prospect", 6500, "2027-01-06T06:00:00Z", "active"],
      ["sub-open-invoice", "prospect", 6500, "2027-01-20T06:00:00Z", "active"],
      ["sub-done", "prospect", 5000, "2027-01-20T06:00:00Z", "active"],
      ["sub-cancelled", "all-star", 12500, "2027-01-20T06:00:00Z", "canceled"],
      ["sub-elite", "elite-family", 18500, "2027-01-20T06:00:00Z", "active"],
    ];
    for (const [id, product, cents, end, status] of subs) {
      const quote = { productId: product, kind: "cage-plan", recurring: true, credits: product === "prospect" ? 2 : 4, remote: 0, regularCents: cents, totalCents: cents, setupCents: 0 };
      await sql`insert into commerce_orders(id,request_key,user_id,email,product_id,kind,snapshot,total_cents,status,payment_provider,payment_environment,square_customer_id)
        values(${"order-" + id},${"order-" + id},'qa-test-parent','qa-test@example.invalid',${product},'cage-plan',${JSON.stringify(quote)}::jsonb,${cents},'paid','square','sandbox','customer')`;
      await sql`insert into club_subscriptions(id,order_id,user_id,product_id,customer_id,status,amount_cents,payment_provider,period_end)
        values(${id},${"order-" + id},'qa-test-parent',${product},'customer',${status},${cents},'square',${end})`;
    }
    await sql`insert into billing_invoices(id,user_id,subscription_id,amount_cents,status) values('inv-open','qa-test-parent','sub-open-invoice',6500,'unpaid')`;
    const targetVariation = async (p: string) => ({ prospect: "new-prospect", "all-star": "new-allstar" })[p];
    const rows = await planPassMigration(sql, { now: NOW, targetVariation });
    const by = Object.fromEntries(rows.map((r) => [r.subscriptionId, r]));

    await t.test("plan is read-only and conservative", async () => {
      assert.equal(by["sub-ok-1"].decision, "migrate");
      assert.equal(by["sub-ok-2"].decision, "migrate");
      assert.equal(by["sub-soon"].decision, "hold");
      assert.equal(by["sub-open-invoice"].decision, "hold");
      assert.equal(by["sub-done"].decision, "already-migrated");
      assert.equal(by["sub-cancelled"].decision, "skip");
      assert.match(by["sub-elite"].reason, /catalog price/);
      assert.equal(summarize(rows).monthlyReductionCents, 1500 + 3500);
      assert.equal(Number((await sql<{ n: number }>`select sum(amount_cents)::int n from club_subscriptions`)[0].n), 6500 * 3 + 12500 * 2 + 5000 + 18500);
    });

    const square = fakeSquare({
      "sub-ok-1": { status: "ACTIVE", locationId: "location", customerId: "customer", planVariationId: "old-prospect", actions: [] },
      "sub-ok-2": { status: "ACTIVE", locationId: "location", customerId: "customer", planVariationId: "old-allstar", actions: [], priceOverrideMoney: { amount: 12500n, currency: "USD" } },
    });
    const deps = { sql, client: square.client, config: { environment: "sandbox", locationId: "location" }, targetVariation };

    await t.test("move keeps Square and local amount consistent; re-run is idempotent", async () => {
      const r = await migrateOne(deps, by["sub-ok-1"]);
      assert.equal(r.effectiveDate, "2027-01-20");
      assert.deepEqual(square.calls, ["swap:sub-ok-1:new-prospect"]);
      assert.equal((await sql<{ amount_cents: number }>`select amount_cents from club_subscriptions where id='sub-ok-1'`)[0].amount_cents, 5000);
      // Stored order snapshot (credits granted each renewal) is not rewritten.
      assert.equal((await sql<{ snapshot: { credits: number; regularCents: number } }>`select snapshot from commerce_orders where id='order-sub-ok-1'`)[0].snapshot.regularCents, 6500);
      const again = await planPassMigration(sql, { now: NOW, targetVariation });
      assert.equal(again.find((x) => x.subscriptionId === "sub-ok-1")?.decision, "already-migrated");
    });

    await t.test("price override blocks the move with no local change", async () => {
      await assert.rejects(migrateOne(deps, by["sub-ok-2"]), /price override/);
      assert.equal(square.calls.length, 1);
      assert.equal((await sql<{ amount_cents: number }>`select amount_cents from club_subscriptions where id='sub-ok-2'`)[0].amount_cents, 12500);
    });

    await t.test("next renewal at the new price is accepted and grants the same hours; old price is rejected", async () => {
      const invoice = { id: "renew-1", subscriptionId: "sub-ok-1", locationId: "location", orderId: "po-1", primaryRecipient: { customerId: "customer" }, status: "PAID", paymentRequests: [{ dueDate: "2027-01-20" }] } as Square.Invoice;
      let cents = 6500n;
      const client = {
        invoices: { get: async () => ({ invoice }) },
        orders: { get: async () => ({ order: { id: "po-1", tenders: [{ paymentId: "pay-1" }] } }) },
        payments: { get: async () => ({ payment: { id: "pay-1", orderId: "po-1", status: "COMPLETED", locationId: "location", customerId: "customer", amountMoney: { amount: cents, currency: "USD" }, totalMoney: { amount: cents, currency: "USD" } } }) },
      } as unknown as SquareClient;
      const d = { sql, client, config: { environment: "sandbox", locationId: "location" } };
      await assert.rejects(syncSquareInvoice("renew-1", d), /mismatch/);
      cents = 5000n;
      await syncSquareInvoice("renew-1", d);
      const grants = await sql<{ quantity: number }>`select quantity from credit_grants where subscription_id='sub-ok-1'`;
      assert.equal(grants.length, 1);
      assert.equal(grants[0].quantity, 120);
    });

    await t.test("rollback before the effective date removes the Square action and restores the amount", async () => {
      const fresh = fakeSquare({ "sub-ok-1": { status: "ACTIVE", locationId: "location", customerId: "customer", actions: [{ id: "act-1", type: "SWAP_PLAN", effectiveDate: "2027-02-20", newPlanVariationId: "new-prospect" }] } });
      const r = await rollbackOne({ sql, client: fresh.client }, { subscriptionId: "sub-ok-1", previousCents: 6500, targetCents: 5000 });
      assert.deepEqual(r, { squareActionRemoved: true, localRestored: true });
      assert.deepEqual(fresh.calls, ["delete:sub-ok-1:act-1"]);
    });
  } finally {
    await db.close();
  }
});
