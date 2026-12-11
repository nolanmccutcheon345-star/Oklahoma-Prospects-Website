/**
 * One-time move of EXISTING household cage-pass subscribers to the owner-approved lower
 * monthly prices (owner decision 2026-12-11). Not imported by the application.
 * Run only through scripts/pass-price-migration.ts, which is a dry run unless explicitly
 * told otherwise. Nothing here raises a price, rewrites historical orders/receipts, or
 * changes included hours (the order snapshot keeps granting the same credits).
 *
 * Consistency rule: Square bills from the plan variation; the webhook accepts a renewal
 * only when the paid amount equals club_subscriptions.amount_cents. So every move does
 * BOTH: Square SwapPlan to the new price-specific variation (takes effect at the next
 * billing date, no proration) and a compare-and-set of the local amount_cents.
 */
import type { Square, SquareClient } from "square";
import type { Sql } from "../db";
import { lockFinancialExecution } from "../finance/execution.server";
import { assertMonthlyPlan } from "./square-plans.server";

export const PASS_TARGET_CENTS = { prospect: 5000, "all-star": 9000, "elite-family": 13000 } as const;
export type PassId = keyof typeof PASS_TARGET_CENTS;
const PASS_IDS = Object.keys(PASS_TARGET_CENTS) as PassId[];
export const MIGRATION_ACTOR = "pass-price-migration-2026-12-11";
/** Do not touch a subscription within this many hours of its renewal. */
export const RENEWAL_GUARD_HOURS = 48;

export type PlanRow = {
  subscriptionId: string;
  productId: PassId;
  currentCents: number;
  targetCents: number;
  periodEnd: string | null;
  decision: "migrate" | "already-migrated" | "hold" | "skip";
  reason: string;
};

type LocalSub = {
  id: string;
  product_id: string;
  status: string;
  amount_cents: number;
  period_end: Date | string | null;
  cancel_at_period_end: boolean;
  scheduled_action: string | null;
  payment_provider: string;
  open_invoices: number;
};

/** Last 4 characters only: reports never print customer, email or full provider IDs. */
export function maskId(id: string) {
  return `…${id.slice(-4)}`;
}

/** Read-only. Decides, per active cage-pass subscription, whether it may move now. */
export async function planPassMigration(
  sql: Sql,
  input: { now?: Date; targetVariation: (productId: PassId) => Promise<string | undefined> },
): Promise<PlanRow[]> {
  const now = input.now ?? new Date();
  const catalog = await sql<{ id: string; price: number | string }>`
    select id,price from club_services where id=any(${PASS_IDS}::text[])`;
  const subs = await sql<LocalSub>`
    select s.id,s.product_id,s.status,s.amount_cents,s.period_end,s.cancel_at_period_end,
      s.scheduled_action,s.payment_provider,
      (select count(*)::int from billing_invoices i where i.subscription_id=s.id
        and i.status not in ('paid','canceled','refunded')) as open_invoices
    from club_subscriptions s where s.product_id=any(${PASS_IDS}::text[]) order by s.id`;
  const rows: PlanRow[] = [];
  for (const s of subs) {
    const productId = s.product_id as PassId;
    const targetCents = PASS_TARGET_CENTS[productId];
    const row = (decision: PlanRow["decision"], reason: string): PlanRow => ({
      subscriptionId: s.id,
      productId,
      currentCents: Number(s.amount_cents),
      targetCents,
      periodEnd: s.period_end ? new Date(s.period_end).toISOString() : null,
      decision,
      reason,
    });
    const price = catalog.find((c) => c.id === productId);
    if (s.payment_provider !== "square") rows.push(row("skip", "historical non-Square membership; front office"));
    else if (s.status !== "active") rows.push(row("skip", `status ${s.status}`));
    else if (s.cancel_at_period_end) rows.push(row("skip", "cancels at period end"));
    else if (Number(s.amount_cents) === targetCents) rows.push(row("already-migrated", "amount already at target"));
    else if (Number(s.amount_cents) < targetCents) rows.push(row("skip", "current amount below target; never raise"));
    else if (!price || Math.round(Number(price.price) * 100) !== targetCents)
      rows.push(row("hold", "catalog price is not the approved target yet (edit Services & Pricing first)"));
    else if (s.scheduled_action) rows.push(row("hold", `pending ${s.scheduled_action} action`));
    else if (Number(s.open_invoices) > 0) rows.push(row("hold", "open or unpaid invoice"));
    else if (
      s.period_end &&
      new Date(s.period_end).getTime() - now.getTime() < RENEWAL_GUARD_HOURS * 3_600_000
    )
      rows.push(row("hold", `inside the ${RENEWAL_GUARD_HOURS}-hour renewal window; retry after renewal settles`));
    else if (!(await input.targetVariation(productId)))
      rows.push(row("hold", "new Square plan not prepared (Office -> Prepare monthly plans)"));
    else rows.push(row("migrate", "eligible"));
  }
  return rows;
}

export function summarize(rows: PlanRow[]) {
  const counts: Record<string, number> = {};
  for (const r of rows) {
    const key = `${r.productId}:${r.decision}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const monthlyReductionCents = rows
    .filter((r) => r.decision === "migrate")
    .reduce((sum, r) => sum + (r.currentCents - r.targetCents), 0);
  return { counts, monthlyReductionCents };
}

type Deps = {
  sql: Sql;
  client: SquareClient;
  config: { environment: string; locationId: string };
  targetVariation: (productId: PassId) => Promise<string | undefined>;
};

async function squareState(client: SquareClient, id: string) {
  const { subscription } = await client.subscriptions.get({ subscriptionId: id, include: "actions" });
  return { s: subscription, actions: (subscription?.actions ?? []) as Square.SubscriptionAction[] };
}

/**
 * Executes ONE planned move. Throws (and changes nothing locally) on any mismatch.
 * Safe to re-run: an existing SWAP_PLAN to the target variation is reused.
 */
export async function migrateOne(deps: Deps, row: PlanRow) {
  if (row.decision !== "migrate") throw new Error("Only planned moves can be executed.");
  const { sql, client, config } = deps;
  const target = await deps.targetVariation(row.productId);
  if (!target) throw new Error("New Square plan is not prepared.");
  const [local] = await sql<{ customer_id: string; amount_cents: number; payment_environment: string }>`
    select s.customer_id,s.amount_cents,o.payment_environment from club_subscriptions s
    join commerce_orders o on o.id=s.order_id where s.id=${row.subscriptionId} and s.status='active'`;
  if (!local || Number(local.amount_cents) !== row.currentCents)
    throw new Error("Local subscription changed since planning; re-plan.");
  if (local.payment_environment !== config.environment) throw new Error("Environment mismatch.");
  let { s, actions } = await squareState(client, row.subscriptionId);
  if (!s || s.id !== row.subscriptionId || s.locationId !== config.locationId || s.customerId !== local.customer_id)
    throw new Error("Square subscription identity mismatch.");
  if (s.status !== "ACTIVE") throw new Error("Square subscription is not active.");
  // A fixed price override or order-template phases would keep billing the old amount.
  if (s.priceOverrideMoney) throw new Error("Square price override present; front office review.");
  if ((s.phases ?? []).some((p) => p.orderTemplateId))
    throw new Error("Square order-template phases present; front office review.");
  const existingSwap = actions.find((a) => a.type === "SWAP_PLAN");
  if (actions.some((a) => a.type !== "SWAP_PLAN"))
    throw new Error("Square subscription has a pending cancel/pause/resume action.");
  if (existingSwap && existingSwap.newPlanVariationId !== target)
    throw new Error("A different plan change is already scheduled.");
  const newPlan = await client.catalog.object.get({ objectId: target });
  assertMonthlyPlan(newPlan.object, row.targetCents);
  if (!existingSwap) {
    if (!s.planVariationId) throw new Error("Square subscription plan is missing.");
    const oldPlan = await client.catalog.object.get({ objectId: s.planVariationId });
    assertMonthlyPlan(oldPlan.object, row.currentCents);
    await client.subscriptions.swapPlan({ subscriptionId: row.subscriptionId, newPlanVariationId: target });
    ({ s, actions } = await squareState(client, row.subscriptionId));
  }
  const swap = actions.find((a) => a.type === "SWAP_PLAN" && a.newPlanVariationId === target);
  if (!swap?.effectiveDate) throw new Error("Square did not confirm the scheduled plan change.");
  const updated = await sql.transaction(async (tx) => {
    await lockFinancialExecution(tx);
    await tx`select set_config('app.actor_id',${MIGRATION_ACTOR},true)`;
    return tx<{ id: string }>`update club_subscriptions set amount_cents=${row.targetCents},updated_at=now()
      where id=${row.subscriptionId} and amount_cents=${row.currentCents} and status='active' returning id`;
  });
  if (updated.length !== 1)
    throw new Error(
      `Square change scheduled (action ${maskId(swap.id || "")}) but the local amount was not updated. Roll back this subscription.`,
    );
  return { subscriptionId: row.subscriptionId, effectiveDate: swap.effectiveDate, swapActionId: swap.id ?? "" };
}

/**
 * Before the effective date only: delete the scheduled SWAP_PLAN and restore the previous
 * local amount. After the effective date, swap back to the old variation instead
 * (old variations stay in Square) and handle any charged difference with the owner.
 */
export async function rollbackOne(
  deps: Pick<Deps, "sql" | "client">,
  input: { subscriptionId: string; previousCents: number; targetCents: number },
) {
  const { s, actions } = await squareState(deps.client, input.subscriptionId);
  if (!s) throw new Error("Square subscription not found.");
  const swap = actions.find((a) => a.type === "SWAP_PLAN");
  if (swap?.id) await deps.client.subscriptions.deleteAction({ subscriptionId: input.subscriptionId, actionId: swap.id });
  const restored = await deps.sql.transaction(async (tx) => {
    await lockFinancialExecution(tx);
    await tx`select set_config('app.actor_id',${MIGRATION_ACTOR + ":rollback"},true)`;
    return tx<{ id: string }>`update club_subscriptions set amount_cents=${input.previousCents},updated_at=now()
      where id=${input.subscriptionId} and amount_cents=${input.targetCents} returning id`;
  });
  return { squareActionRemoved: Boolean(swap?.id), localRestored: restored.length === 1 };
}
