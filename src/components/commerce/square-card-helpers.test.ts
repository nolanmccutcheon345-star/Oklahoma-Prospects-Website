import test from "node:test";
import assert from "node:assert/strict";
import { buildSquareTokenizeDetails, formatSquareTokenizeError } from "./square-card-helpers";

test("buildSquareTokenizeDetails omits blank name/email and sets proper Square intent", () => {
  const charge = buildSquareTokenizeDetails({
    intent: "CHARGE",
    recurring: false,
    amountCents: 4000,
    name: "  ",
    email: "",
  });
  assert.equal(charge.amount, "40.00");
  assert.equal(charge.currencyCode, "USD");
  assert.equal(charge.intent, "CHARGE");
  assert.deepEqual(charge.billingContact, { countryCode: "US" });

  const sub = buildSquareTokenizeDetails({
    intent: "CHARGE",
    recurring: true,
    amountCents: 6500,
    name: "Parent Name",
    email: "parent@example.com",
  });
  assert.equal(sub.intent, "CHARGE_AND_STORE");
  assert.deepEqual(sub.billingContact, {
    countryCode: "US",
    givenName: "Parent Name",
    email: "parent@example.com",
  });

  const store = buildSquareTokenizeDetails({
    intent: "STORE",
    recurring: false,
    amountCents: 0,
    name: "",
    email: "parent@example.com",
  });
  assert.equal("amount" in store, false);
  assert.equal(store.intent, "STORE");
  assert.deepEqual(store.billingContact, { countryCode: "US", email: "parent@example.com" });
});

test("formatSquareTokenizeError surfaces safe Square field errors and falls back cleanly", () => {
  assert.equal(
    formatSquareTokenizeError([{ type: "VALIDATION_ERROR", field: "postalCode", message: "Invalid postal code" }]),
    "Invalid postal code. Check your card details and try again.",
  );
  assert.equal(
    formatSquareTokenizeError([]),
    "Check your card details and complete any bank verification before continuing.",
  );
});
