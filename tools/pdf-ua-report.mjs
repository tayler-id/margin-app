// Reads veraPDF's JSON report of a PDF/UA-1 run (M24.597) and says which rules each PDF failed.
// `make pdf-ua` ends on it. A PDF veraPDF was not given or could not check fails the run as a
// failed rule does, so a report with nothing in it never reads as a pass.
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const profile = "PDF/UA-1 validation profile";
const shown = 2;

/** Where a check failed: the last step of veraPDF's path to the object, or the path when it is short. */
function place(context) {
  const steps = String(context ?? "").split("/");
  return steps.length > 2 ? steps.at(-1) : steps.join("/");
}

function fileLines(job) {
  const name = basename(job.itemDetails?.name ?? "a file with no name");
  const result = job.validationResult?.[0];
  if (!result || result.jobEndStatus !== "normal") {
    const why = job.taskException?.exception ?? result?.jobEndStatus ?? "It gave no result";
    return { lines: [`${name}: veraPDF could not check it. ${why}`], failed: 1 };
  }
  if (result.profileName !== profile) return { lines: [`${name}: checked against ${result.profileName}, not PDF/UA-1`], failed: 1 };
  const { passedRules, failedRules, ruleSummaries } = result.details;
  const total = passedRules + failedRules;
  if (failedRules === 0) {
    if (result.compliant !== true) return { lines: [`${name}: veraPDF says it is not compliant, with no failed rule in its report`], failed: 1 };
    return { lines: [`${name}: ${total} of ${total} rules passed`], failed: 0 };
  }
  const lines = [`${name}: ${failedRules} of ${total} rules failed`];
  for (const rule of ruleSummaries.filter((each) => each.ruleStatus === "FAILED")) {
    lines.push(`  ${rule.clause}-${rule.testNumber}, ${rule.failedChecks} ${rule.failedChecks === 1 ? "check" : "checks"}: ${rule.description}`);
    for (const check of rule.checks.slice(0, shown)) lines.push(`    ${place(check.context)}: ${check.errorMessage}`);
    if (rule.failedChecks > shown) lines.push(`    and ${rule.failedChecks - shown} more`);
  }
  return { lines, failed: failedRules };
}

/**
 * The report's lines, a file at a time in veraPDF's order, and how many rules failed. `given` is
 * each PDF the run handed veraPDF, and one the report leaves out counts as a failure.
 */
export function read(report, given) {
  const jobs = report.report?.jobs ?? [];
  if (given.length === 0) return { lines: ["veraPDF was given no PDF"], failed: 1 };
  const lines = [];
  let failed = 0;
  for (const job of jobs) {
    const file = fileLines(job);
    lines.push(...file.lines);
    failed += file.failed;
  }
  const held = new Set(jobs.map((job) => resolve(job.itemDetails?.name ?? "")));
  for (const path of given.filter((each) => !held.has(resolve(each)))) {
    lines.push(`${basename(path)}: veraPDF's report does not hold it`);
    failed += 1;
  }
  return { lines, failed };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, ...given] = process.argv.slice(2);
  if (!file) {
    console.error("usage: node tools/pdf-ua-report.mjs <veraPDF's report.json> <each PDF it was given>");
    process.exit(2);
  }
  const { lines, failed } = read(JSON.parse(readFileSync(file, "utf8")), given);
  console.log(lines.join("\n"));
  if (failed > 0) {
    console.error(`pdf-ua: ${failed} failed, see above`);
    process.exit(1);
  }
  console.log(`pdf-ua: ${given.length} ${given.length === 1 ? "PDF" : "PDFs"}, no failed rule`);
}
