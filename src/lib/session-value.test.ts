import test from "node:test";
import assert from "node:assert/strict";
import { perSessionPrice, plansCostLessPerSession } from "./session-value";

const packages = [
  { price: 150, credits: 4, minutes: 30 },
  { price: 300, credits: 4, minutes: 60 },
  { price: 575, credits: 8, minutes: 60 },
];
const plans = [
  { price: 139, lessons: 4, minutes: 30 },
  { price: 279, lessons: 4, minutes: 60 },
  { price: 319, lessons: 4, minutes: 60 },
  { price: 165, lessons: 4, minutes: 75 },
  { price: 159, lessons: 0, minutes: 0 },
];

test("per-session price is display math only", () => {
  assert.equal(perSessionPrice(150, 4), 37.5);
  assert.equal(perSessionPrice(575, 8), 71.88);
  assert.equal(perSessionPrice(279, 4), 69.75);
  assert.equal(perSessionPrice(159, 4), 39.75);
  for (const [price, n] of [[100, 0], [0, 4], [Number.NaN, 4], [100, 1.5]])
    assert.equal(perSessionPrice(price, n), undefined);
});

test("'plans cost less per session' is claimed only when the live catalog supports it", () => {
  assert.equal(plansCostLessPerSession(packages, plans), true);
  assert.equal(plansCostLessPerSession(packages, [{ price: 400, lessons: 4, minutes: 60 }, plans[0]]), false);
  assert.equal(plansCostLessPerSession([], plans), false);
  assert.equal(plansCostLessPerSession(packages, [plans[3]]), false);
});
