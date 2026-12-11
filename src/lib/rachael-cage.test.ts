import assert from "node:assert/strict";
import { test } from "node:test";
import { rachaelCagePaidMessage } from "./rachael-cage";

test("a confirmed Rachael cage booking explains the facility-only payment and no evaluation", () => {
  const message = rachaelCagePaidMessage("$35", true);
  assert.match(message, /\$35 received for one hour of cage time/);
  assert.match(message, /booking with Coach Rachael is confirmed/);
  assert.match(message, /Pay Coach Rachael separately for instruction/);
  assert.match(message, /No evaluation is required/);
});

test("a paid order without a confirmed Rachael booking does not ask the parent to pay again", () => {
  const message = rachaelCagePaidMessage("$35", false);
  assert.match(message, /booking isn’t confirmed/);
  assert.match(message, /Don’t pay again/);
  assert.doesNotMatch(message, /is confirmed|evaluation|assessment/);
});
