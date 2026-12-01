import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAudit, evaluateCommand } from "./dependency-audit.mjs";
const withdrawnAdvisory = () => ({
  name: "picomatch",
  dependency: "picomatch",
  source: 1247710,
  url: "https://github.com/advisories/GHSA-fc5q-39xc-vjpf",
  severity: "high",
});
const finding = (name, severity, via) => ({ name, severity, via, nodes: [`node_modules/${name}`] });
function report(vulnerabilities) {
  const counts = {
    info: 0,
    low: 0,
    moderate: 0,
    high: 0,
    critical: 0,
    total: Object.keys(vulnerabilities).length,
  };
  for (const v of Object.values(vulnerabilities)) counts[v.severity]++;
  return { auditReportVersion: 2, vulnerabilities, metadata: { vulnerabilities: counts } };
}
const moderateAdvisory = () => ({
  name: "shared",
  dependency: "shared",
  source: 1,
  url: "https://example.invalid/moderate",
  severity: "moderate",
});
const fixture = () =>
  report({
    shared: finding("shared", "moderate", [moderateAdvisory()]),
    parent: finding("parent", "moderate", ["shared"]),
  });
test("clean and moderate-only audit reports pass", () => {
  assert.equal(evaluateAudit(report({})).findings, 0);
  assert.equal(evaluateAudit(fixture()).findings, 2);
});
test("the former Picomatch exception no longer allows its advisory or parent", () => {
  assert.throws(() => evaluateAudit(report({
    picomatch: finding("picomatch", "high", [withdrawnAdvisory()]),
    parent: finding("parent", "high", ["picomatch"]),
  })), /Unaccepted.*picomatch/);
});
for (const severity of ["high", "critical"])
  test(`blocks ${severity} findings and severities propagated to parents`, () => {
    const r = fixture();
    r.vulnerabilities.parent.severity = severity;
    assert.throws(() => evaluateAudit(report(r.vulnerabilities)), /Unaccepted|Critical/);
    const direct = fixture();
    direct.vulnerabilities.shared.via[0].severity = severity;
    assert.throws(() => evaluateAudit(direct), /Unaccepted/);
  });
for (const [label, mutate] of [
  ["unresolved dependency", (r) => r.vulnerabilities.parent.via.push("missing")],
  ["cycle", (r) => r.vulnerabilities.shared.via.push("parent")],
  ["error response", (r) => (r.error = { message: "offline" })],
  ["missing count", (r) => delete r.metadata.vulnerabilities.high],
  ["wrong version", (r) => (r.auditReportVersion = 3)],
  ["empty via", (r) => (r.vulnerabilities.parent.via = [])],
  ["malformed advisory", (r) => (r.vulnerabilities.shared.via = [{}])],
  ["missing path", (r) => (r.vulnerabilities.shared.nodes = [])],
])
  test(`fails closed: ${label}`, () => {
    const r = fixture();
    mutate(r);
    assert.throws(() => evaluateAudit(r));
  });

test("rejects malformed vulnerability and count containers", () => {
  for (const value of [true, 4, "", [], null]) {
    const r = report({});
    r.vulnerabilities = value;
    assert.throws(() => evaluateAudit(r));
    const q = report({});
    q.metadata.vulnerabilities = value;
    assert.throws(() => evaluateAudit(q));
  }
});
test("command status, malformed output, errors and signals fail closed", () => {
  for (const result of [
    { status: 1, stdout: JSON.stringify(report({})) },
    { status: 1, stdout: JSON.stringify(fixture()) },
    { status: 2, stdout: JSON.stringify(fixture()) },
    { status: 1, stdout: "not JSON" },
    { status: null, signal: "SIGTERM", stdout: "" },
    { status: 1, error: new Error("timeout"), stdout: "" },
    { status: 1, stdout: JSON.stringify({ error: { message: "registry down" } }) },
  ])
    assert.throws(() => evaluateCommand(result));
  assert.equal(
    evaluateCommand({ status: 0, stdout: JSON.stringify(fixture()) }).findings,
    2,
  );
});
