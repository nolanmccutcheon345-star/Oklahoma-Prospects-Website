import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// The temporary Picomatch exception expired. No advisory is exempt from this gate.
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function evaluateAudit(report) {
  const fail = (message) => {
    throw new Error(message);
  };
  if (
    !report ||
    report.error ||
    report.auditReportVersion !== 2 ||
    !isRecord(report.vulnerabilities) ||
    Array.isArray(report.vulnerabilities) ||
    !isRecord(report.metadata?.vulnerabilities)
  )
    fail("Invalid or failed npm audit report");
  const entries = Object.entries(report.vulnerabilities);
  const levels = ["info", "low", "moderate", "high", "critical"];
  const counts = Object.fromEntries(levels.map((level) => [level, 0]));
  for (const [name, item] of entries) {
    if (
      !item ||
      item.name !== name ||
      !levels.includes(item.severity) ||
      !Array.isArray(item.via) ||
      !item.via.length ||
      !Array.isArray(item.nodes) ||
      !item.nodes.length
    )
      fail(`Malformed finding: ${name}`);
    if (item.severity === "critical") fail(`Critical finding: ${name}`);
    counts[item.severity]++;
  }
  if (
    report.metadata.vulnerabilities.total !== entries.length ||
    levels.some((level) => report.metadata.vulnerabilities[level] !== counts[level])
  )
    fail("Inconsistent audit counts");
  const roots = (name, seen = new Set()) => {
    if (seen.has(name)) fail(`Cyclic audit graph: ${name}`);
    const item = report.vulnerabilities[name];
    if (!item) fail(`Unresolved audit dependency: ${name}`);
    const next = new Set(seen).add(name);
    return item.via.flatMap((via) => {
      if (typeof via === "string") return roots(via, next);
      if (
        !via ||
        typeof via.url !== "string" ||
        !Number.isInteger(via.source) ||
        !levels.includes(via.severity) ||
        via.name !== name ||
        via.dependency !== name
      )
        fail(`Malformed advisory: ${name}`);
      return [{ advisory: via }];
    });
  };
  for (const [name, item] of entries) {
    for (const { advisory } of roots(name)) {
      if (["high", "critical"].includes(item.severity) ||
          ["high", "critical"].includes(advisory.severity)) {
        fail(`Unaccepted high/critical finding: ${name} ${advisory.url}`);
      }
    }
  }
  return { findings: entries.length };
}

export function evaluateCommand(result) {
  if (result.error || result.signal || ![0, 1].includes(result.status))
    throw new Error("npm audit did not complete successfully");
  const report = JSON.parse(result.stdout);
  const verdict = evaluateAudit(report);
  const blocking = report.metadata.vulnerabilities.high + report.metadata.vulnerabilities.critical;
  if (result.status !== (blocking > 0 ? 1 : 0))
    throw new Error("Audit exit status does not match report");
  return verdict;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = spawnSync("npm", ["audit", "--json", "--audit-level=high"], {
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
    });
    process.stdout.write(result.stdout || "");
    process.stderr.write(result.stderr || "");
    evaluateCommand(result);
    console.log("Dependency audit passed without exception.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
