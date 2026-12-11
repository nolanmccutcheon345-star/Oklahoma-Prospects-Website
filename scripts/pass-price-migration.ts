/**
 * Move existing cage-pass subscribers to the owner-approved lower prices
 * (Prospect $50, All-Star $90, Elite Family $130; owner decision 2026-12-11).
 *
 * DRY RUN BY DEFAULT: prints counts and masked IDs only; changes nothing.
 * Credentials and database come from the operator's environment, never arguments.
 *
 *   node --import tsx scripts/pass-price-migration.ts                        # dry run
 *   node --import tsx scripts/pass-price-migration.ts --apply \
 *     --environment=sandbox --confirm-count=N                                 # rehearsal
 *   ...production additionally requires --snapshot-ref=<pre-change DB snapshot id>
 *   node --import tsx scripts/pass-price-migration.ts --rollback=<results.json> \
 *     --environment=<env> --confirm-count=N
 *
 * Production apply is a P4 owner action: run only after Nolan approves the exact plan
 * output (counts) and a database snapshot exists. See docs/PASS-PRICE-MIGRATION.md.
 */
import { readFile, writeFile } from "node:fs/promises";
import { getSql } from "../src/lib/db";
import { squareClient, squareConfig } from "../src/lib/commerce/square.server";
import { savedPlan } from "../src/lib/commerce/square-plans.server";
import {
  maskId,
  migrateOne,
  planPassMigration,
  rollbackOne,
  summarize,
  type PlanRow,
} from "../src/lib/commerce/pass-price-migration";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const apply = process.argv.includes("--apply");
const rollbackFile = arg("rollback");

async function main() {
  const sql = await getSql();
  const c = squareConfig();
  const targetVariation = (productId: string) => savedPlan(sql, c, productId);
  if ((apply || rollbackFile) && arg("environment") !== c.environment)
    throw new Error("--environment must name the configured Square environment.");
  if ((apply || rollbackFile) && c.environment === "production" && !arg("snapshot-ref"))
    throw new Error("Production requires --snapshot-ref=<pre-change database snapshot>.");

  if (rollbackFile) {
    const done = JSON.parse(await readFile(rollbackFile, "utf8")) as {
      subscriptionId: string;
      previousCents: number;
      targetCents: number;
    }[];
    if (Number(arg("confirm-count")) !== done.length)
      throw new Error(`--confirm-count must equal ${done.length}.`);
    for (const row of done) {
      const r = await rollbackOne({ sql, client: squareClient() }, row);
      console.log(`rollback ${maskId(row.subscriptionId)}: square=${r.squareActionRemoved} local=${r.localRestored}`);
    }
    return;
  }

  const rows = await planPassMigration(sql, { targetVariation });
  const { counts, monthlyReductionCents } = summarize(rows);
  console.log(JSON.stringify({ environment: c.environment, counts, monthlyReductionCents }, null, 2));
  for (const r of rows)
    console.log(`${r.decision.padEnd(16)} ${r.productId.padEnd(12)} ${maskId(r.subscriptionId)} ${r.currentCents}->${r.targetCents} ${r.reason}`);
  const planned = rows.filter((r): r is PlanRow => r.decision === "migrate");
  if (!apply) {
    console.log(`DRY RUN: ${planned.length} would move. Nothing was changed.`);
    return;
  }
  if (Number(arg("confirm-count")) !== planned.length)
    throw new Error(`--confirm-count must equal the ${planned.length} planned moves.`);
  const results: { subscriptionId: string; previousCents: number; targetCents: number; effectiveDate: string }[] = [];
  const out = `pass-price-migration-results-${c.environment}-${Date.now()}.json`;
  for (const row of planned) {
    try {
      const r = await migrateOne({ sql, client: squareClient(), config: c, targetVariation }, row);
      results.push({ subscriptionId: row.subscriptionId, previousCents: row.currentCents, targetCents: row.targetCents, effectiveDate: r.effectiveDate });
      console.log(`moved ${maskId(row.subscriptionId)} effective ${r.effectiveDate}`);
    } catch (e) {
      console.error(`STOPPED at ${maskId(row.subscriptionId)}: ${e instanceof Error ? e.message : "error"}`);
      break;
    } finally {
      // Kept outside the repository; holds Square subscription IDs needed for rollback.
      await writeFile(out, JSON.stringify(results, null, 2));
    }
  }
  console.log(`${results.length}/${planned.length} moved. Rollback file: ${out}`);
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : "Migration failed.");
    process.exit(1);
  },
);
