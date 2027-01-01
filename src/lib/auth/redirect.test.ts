import test from "node:test";
import assert from "node:assert/strict";
import { emailAuthCallback, safeNext } from "./redirect";

test("safeNext rejects paths that normalize to protocol-relative URLs", () => {
  const values = [
    "/.//evil.com",
    "/..//evil.com",
    "/%2e//evil.com",
    "/%2E//evil.com",
    "/%2e%2e//evil.com",
    "/.%2e//evil",
    "/pay/..//evil",
    "/pay/%2e%2e//evil.com?kind=lesson#pay",
    "/.///evil.com",
    "/.//evil.com?next=/pay#top",
  ];
  for (const value of values) {
    assert.equal(safeNext(value), "/account", value);
    assert.equal(safeNext(value, "/login"), "/login", value);
  }
});

test("safeNext rejects backslashes and other external destinations", () => {
  const values: unknown[] = [
    "//evil.com",
    "https://evil.com/pay",
    "javascript:alert(1)",
    "/\\evil.com",
    "/\\/evil.com",
    "/.%2f/evil.com\\",
    "/pay\\..\\evil",
    "/.%5cevil.com",
    "/pay?next=/a%5cb",
    "/%5c/evil.com",
    "/\t/evil.com",
    "/%00",
    "/%E0%A4%A",
    undefined,
    null,
    ["/pay"],
  ];
  for (const value of values) {
    const result = safeNext(value);
    assert.equal(result, "/account", String(value));
  }
  for (const value of ["/.//evil.com\\", "/pay?next=\\", "/pay#\\"])
    assert.equal(safeNext(value), "/account", value);
});

test("safeNext preserves existing local paths, queries and fragments", () => {
  const values = [
    "/",
    "/account",
    "/book",
    "/events",
    "/pay?id=s1",
    "/pay?kind=lesson&serviceId=s1&athleteId=a1",
    "/pay?kind=cage&slot=2027-02-01T12%3A00%3A00Z",
    "/pay?kind=package&plan=p1",
    "/enrollment?playerId=x",
    "/account?section=billing#history",
    "/account//settings",
    "/pay?return=https%3A%2F%2Fexample.com",
  ];
  for (const value of values) {
    assert.equal(safeNext(value), value, value);
    assert.equal(safeNext(safeNext(value)), value, value);
  }
  assert.equal(safeNext("/account/../pay?kind=lesson"), "/pay?kind=lesson");
});

test("email verification callbacks never forward a protocol-relative destination", () => {
  for (const value of ["/.//evil.com", "/%2e//evil.com", "/pay/..//evil"])
    assert.equal(emailAuthCallback(value), "/account", value);
});
