import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const page = readFileSync("src/components/training-catalog.tsx", "utf8");
test("Train has no inquiry-first CTAs, obsolete first-month fee or exposed OP-1–OP-7 ladder", () => {
  assert.doesNotMatch(
    page,
    /Ask about|Lesson enrollment by inquiry|FIRST_MONTH_SETUP_CENTS|OP_LEVELS|Pitching ladder/i,
  );
  assert.doesNotMatch(page, /navigate\(\{ to: "\/contact"/);
  assert.match(page, /Online lesson checkout temporarily unavailable/);
});
test("Train opens lessons, plans and packages without an assessment or setup fee", () => {
  // Owner decision 2026-12-10: no assessment gate and no first-month assessment fee.
  assert.doesNotMatch(page, /hasAssessment|setupFee|data-first-month-assessment|ASSESSMENT_PRODUCTS/);
  assert.doesNotMatch(page, /Assessment required|Book an Assessment|assessment fee\. Your first/i);
  assert.match(page, /first lesson doubles as your assessment, at the\s+normal lesson price/);
  assert.match(page, /<section[^>]*id="memberships"/);
  assert.match(page, /\{view === "lessons" \? \(\s*<>/);
  assert.match(page, /getCheckoutContext\(\)/);
  assert.match(page, /canPurchase\(catalog\.purchaseAvailability/);
});
