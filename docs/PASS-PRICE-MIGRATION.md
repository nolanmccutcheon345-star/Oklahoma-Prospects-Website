# Existing cage-pass subscribers → new lower prices (runbook)

Owner decision (Nolan, 2026-12-11 1:02 PM CT): Prospect $65 → $50, All-Star $125 → $90,
Elite Family $185 → $130, and **move existing pass holders** to the new prices. Included hours
are unchanged (2 / 4 / 6). Status: PREPARED, dry-run tooling only. Nothing has been run against
production.

## How a pass subscription's price is stored and renewed (OBSERVED in code)
- Checkout stores the quote in `commerce_orders.snapshot` (`regularCents`, `credits`, `productId`,
  optional `squarePlanVariationId`).
- `provisionSubscription` (square-payments.server.ts) creates the Square subscription on the plan
  variation whose STATIC monthly price must equal `snapshot.regularCents` (`assertMonthlyPlan`).
  It then inserts `club_subscriptions` with `amount_cents = snapshot.regularCents`.
- Renewal (`syncSquareInvoice`, square-webhook.server.ts) accepts a PAID invoice only if the sum
  of its payments **equals `club_subscriptions.amount_cents`**. It records `billing_invoices` at
  that amount and grants credits from the **order snapshot** (hours, not price).
- Plan variations are price-specific. The Office "Prepare monthly plans" action
  (`setupMonthlyPlans` → `prepareMonthlyPlans`) creates a new variation when the catalog price
  changes and stores it in `commerce_policy` (`square-plan:<env>:<merchant>:<location>:<product>`).
  Old variations stay in Square, so existing subscribers keep billing the old amount.
- Existing owner tools: cancel / pause / resume (`changeRenewal`) and card update. **There is
  no plan-change or price-change tool.** Square Dashboard plan edits would desync
  `amount_cents`, and the next renewal webhook would then fail ("Invoice payment amount or
  identity mismatch").

## Mechanism
Per subscription, done by `scripts/pass-price-migration.ts`
(logic: `src/lib/commerce/pass-price-migration.ts`):
1. Square **SwapPlan** to the new variation. Square applies it at the next billing date with
   no proration, so the current paid month is untouched.
2. Compare-and-set `club_subscriptions.amount_cents` old → new in a financial-lock transaction.
   The audit trigger records it with actor `pass-price-migration-2026-12-11`.
3. Order snapshots and receipts are not rewritten. Hours stay the same.

Guards (a subscription is held or skipped instead of moved):
- Not Square, not active, cancelling, or a pending action.
- An open or unpaid invoice.
- Within 48 h of renewal.
- The catalog price is not yet the target, or the new plan isn't prepared.
- The amount is already at or below the target (prices are never raised).
- At execution: Square identity/location/customer mismatch, a `price_override_money` or
  order-template phases (either would keep billing the old amount), or an old/new variation
  price mismatch.

## Steps
1. Ship the 30-minute cage price PR. In Office → Services & Pricing set prospect 50, all-star 90,
   elite-family 130 (plus the cage rates). Then click **Prepare monthly plans** and confirm
   three "ready" results at 5000 / 9000 / 13000 cents.
2. **Snapshot:** take a Neon branch/snapshot of production. Record its ID (`--snapshot-ref`).
   Also export the active cage-pass subscription list (counts only in chat).
3. **Rehearse:**
   - `node --test src/lib/commerce/pass-price-migration.test.ts` runs a synthetic migrated DB
     with QA TEST subscribers and a fake Square client.
   - Optional: a sandbox run with `--apply --environment=sandbox`. Square's sandbox does not run
     real billing cycles, so it proves the API calls, not the renewal.
4. **Dry run on production:** run from a checkout at the exact production commit
   (`/release.json`), because `getSql()` applies pending migrations. Send Nolan the printed
   counts: per pass, how many will move / held / skipped, and the monthly reduction.
5. **Nolan approves the exact counts** (P4: production financial data change).
6. **Apply:** run with `--apply --environment=production --confirm-count=<N>
   --snapshot-ref=<id>`. It stops at the first error. Keep the results file outside the repo,
   because it holds the subscription IDs needed for rollback.
7. **Families:** an owner-sent note that the price drops from the next billing date (draft to
   be provided; customer contact is owner-only).

## Verification
- Right after: re-run the dry run. Moved rows show `already-migrated`, and held rows are
  listed with reasons. In the Square Dashboard, each moved subscription shows a scheduled plan
  change on its next billing date.
- After each effective date: `billing_invoices` shows a paid row at the new amount, the credit
  grant has the same hours, and there are no `renewal-failed` notices for moved subscriptions.
- Held rows (renewal window or open invoice): re-run after the renewal settles.

## Rollback
- **Before the effective date:** `--rollback=<results.json>` deletes the scheduled SWAP_PLAN
  action and restores the old `amount_cents` (compare-and-set).
- **After the effective date:** swap back to the old variation. The old variations still exist,
  but this needs a one-off and owner review of any charged difference. Restoring the DB snapshot
  alone does NOT revert Square.

## Needs from Nolan / owners
- Active subscriber counts per pass (the production dry run prints these; or Office/Square
  Dashboard → Subscriptions).
- Confirmation that the Square account has Subscriptions write access for the app token (the
  same token that already creates subscriptions).
- Who runs the production command. It needs the production environment on a trusted terminal,
  and no credentials go into chat or the repo.
- Approval of the exact counts before apply, and approval of the family notice.
- Optional, Nolan's call (real charge): one production test subscription to watch a real
  renewal, then refund it.
