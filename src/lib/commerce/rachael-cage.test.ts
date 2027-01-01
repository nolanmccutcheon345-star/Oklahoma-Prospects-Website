import assert from "node:assert/strict";
import test from "node:test";
import { calculateQuote, checkoutInput, type Product } from "./contracts";
import { eligibility } from "../pricing";
import { hasFacilityCageForSport, hasOneRachaelCage, RACHAEL_CAGE_SERVICE, RACHAEL_COACH_ID } from "../rachael-cage";

const product: Product = {
  id: RACHAEL_CAGE_SERVICE, kind: "lesson", name: "Rachael cage", price: 35, minutes: 60,
  credits: 0, remote: 0, expires_days: 0, hours: 0, discipline: "Pitching", active: true,
};
const input = checkoutInput.parse({
  requestId: "a63c3de8-269a-4934-80b9-d900ba1f955a",
  productId: product.id, kind: "lesson", coachId: RACHAEL_COACH_ID,
  name: "Test Parent", email: "test@example.test",
});

test("Rachael's booking is a one-time 60-minute $35 cage charge without assessment", () => {
  const quote = calculateQuote(input, product, false);
  assert.equal(quote.totalCents, 3500);
  assert.equal(quote.regularCents, 3500);
  assert.equal(quote.duration, 60);
  assert.equal(quote.recurring, false);
  assert.equal(quote.assessment, false);
  assert.equal(quote.needsSlot, true);
  assert.equal(eligibility("lesson", "s3", false).locked, false);
  assert.equal(eligibility("package", "p1", false).locked, false);
  assert.equal(eligibility("membership", "m1", false, 5000).setupCents, 0);
});
test("Rejects other coaches, inactive catalog, changed fixed terms and promos", () => {
  assert.throws(() => calculateQuote({ ...input, coachId: "wrong" }, product, false));
  assert.throws(() => calculateQuote({ ...input, coachId: undefined }, product, false));
  assert.throws(() => calculateQuote(input, { ...product, active: false }, false));
  assert.throws(() => calculateQuote(input, { ...product, minutes: 30 }, false));
  assert.throws(() => calculateQuote(input, { ...product, price: 40 }, false));
  assert.throws(() => calculateQuote({ ...input, discountCode: "TEST" }, product, false));
});
test("Requires exactly one configured cage and not the fielding area", () => {
  assert.equal(hasOneRachaelCage([`coach:${RACHAEL_COACH_ID}`, "lane:7", "athlete:a"]), true);
  for (const invalid of [[], ["lane:3-4"], ["lane:8"], ["lane:2", "lane:7"]]) {
    assert.equal(hasOneRachaelCage(invalid), false);
  }
});

test("staff facility pricing charges $40 for the cage without changing assessments", () => {
  for (const minutes of [30, 60]) {
    const id = `facility-hitting-${minutes}`;
    const staffProduct = { ...product, id, price: 40, minutes, discipline: "Hitting" };
    const staffInput = { ...input, productId: id, coachId: "another-qualified-instructor" };
    const quote = calculateQuote(staffInput, staffProduct, true);
    assert.equal(quote.totalCents, 4000);
    assert.equal(quote.assessment, false);
    assert.equal(quote.duration, minutes);
    assert.throws(() => calculateQuote({ ...staffInput, coachId: RACHAEL_COACH_ID }, staffProduct, true));
    assert.throws(() => calculateQuote(staffInput, { ...staffProduct, price: 35 }, true));
    assert.throws(() => calculateQuote({ ...staffInput, discountCode: "TEST" }, staffProduct, true));
  }
});

test("facility fees reserve exactly one cage assigned to the lesson sport", () => {
  for (const lane of ["5", "6", "7"]) {
    assert.ok(hasFacilityCageForSport([`lane:${lane}`], "softball"));
    assert.equal(hasFacilityCageForSport([`lane:${lane}`], "baseball"), false);
  }
  for (const lane of ["1", "2"]) {
    assert.ok(hasFacilityCageForSport([`lane:${lane}`], "baseball"));
    assert.equal(hasFacilityCageForSport([`lane:${lane}`], "softball"), false);
  }
  assert.equal(hasFacilityCageForSport(["lane:3-4"], "softball"), false);
  assert.equal(hasFacilityCageForSport(["lane:5", "lane:7"], "softball"), false);
});
