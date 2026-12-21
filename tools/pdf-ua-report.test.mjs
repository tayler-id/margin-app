// make pdf-ua (M24.597) ends on tools/pdf-ua-report.mjs, which reads veraPDF's JSON report and
// passes only when every PDF it was given was checked against PDF/UA-1 and failed no rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read } from "./pdf-ua-report.mjs";

const job = (name, details, more = {}) => ({
  itemDetails: { name, size: 1 },
  validationResult: [{ details, jobEndStatus: "normal", profileName: "PDF/UA-1 validation profile", compliant: details.failedRules === 0, ...more }],
});
const passed = { passedRules: 106, failedRules: 0, passedChecks: 270, failedChecks: 0, ruleSummaries: [] };
const failed = {
  passedRules: 104,
  failedRules: 2,
  passedChecks: 268,
  failedChecks: 4,
  ruleSummaries: [
    {
      ruleStatus: "FAILED",
      clause: "7.1",
      testNumber: 8,
      failedChecks: 1,
      description: "The Catalog dictionary of a conforming file shall contain the Metadata key",
      checks: [{ status: "failed", context: "root/document[0]", errorMessage: "The document catalog dictionary doesn't contain metadata key" }],
    },
    {
      ruleStatus: "FAILED",
      clause: "7.3",
      testNumber: 1,
      failedChecks: 3,
      description: "Figure tags shall include an alternative representation",
      checks: [
        { status: "failed", context: "root/document[0]/StructTreeRoot[0](9 0 obj PDStructTreeRoot)/K[0](8 0 obj SEDocument)/K[1](12 0 obj SEFigure)", errorMessage: "Figure structure element neither has an alternate description nor a replacement text" },
        { status: "failed", context: "root/document[0]/StructTreeRoot[0](9 0 obj PDStructTreeRoot)/K[0](8 0 obj SEDocument)/K[2](13 0 obj SEFigure)", errorMessage: "Figure structure element neither has an alternate description nor a replacement text" },
        { status: "failed", context: "root/document[0]/StructTreeRoot[0](9 0 obj PDStructTreeRoot)/K[0](8 0 obj SEDocument)/K[3](14 0 obj SEFigure)", errorMessage: "Figure structure element neither has an alternate description nor a replacement text" },
      ],
    },
  ],
};
const report = (...jobs) => ({ report: { jobs } });

test("a PDF that fails no rule reads as its rule count, and the run passes", () => {
  assert.deepEqual(read(report(job("/out/Short.pdf", passed)), ["/out/Short.pdf"]), {
    lines: ["Short.pdf: 106 of 106 rules passed"],
    failed: 0,
  });
});

test("each failed rule is named by its clause and test, with what failed and where, two places at most", () => {
  assert.deepEqual(read(report(job("/out/Short.pdf", passed), job("/out/Harbour plan.pdf", failed)), ["/out/Harbour plan.pdf", "/out/Short.pdf"]), {
    lines: [
      "Short.pdf: 106 of 106 rules passed",
      "Harbour plan.pdf: 2 of 106 rules failed",
      "  7.1-8, 1 check: The Catalog dictionary of a conforming file shall contain the Metadata key",
      "    root/document[0]: The document catalog dictionary doesn't contain metadata key",
      "  7.3-1, 3 checks: Figure tags shall include an alternative representation",
      "    K[1](12 0 obj SEFigure): Figure structure element neither has an alternate description nor a replacement text",
      "    K[2](13 0 obj SEFigure): Figure structure element neither has an alternate description nor a replacement text",
      "    and 1 more",
    ],
    failed: 2,
  });
});

test("a PDF veraPDF was not given, one it could not check and one checked against another profile each fail the run", () => {
  const unread = { itemDetails: { name: "/out/Broken.pdf", size: 1 }, taskException: { exception: "Exception: Couldn't parse stream" } };
  const other = job("/out/Other.pdf", passed, { profileName: "PDF/A-1B validation profile" });
  assert.deepEqual(read(report(job("/out/Short.pdf", passed), unread, other), ["/out/Short.pdf", "/out/Broken.pdf", "/out/Other.pdf", "/out/Missing.pdf"]), {
    lines: [
      "Short.pdf: 106 of 106 rules passed",
      "Broken.pdf: veraPDF could not check it. Exception: Couldn't parse stream",
      "Other.pdf: checked against PDF/A-1B validation profile, not PDF/UA-1",
      "Missing.pdf: veraPDF's report does not hold it",
    ],
    failed: 3,
  });
});

test("a run with no PDFs fails", () => {
  assert.deepEqual(read(report(), []), { lines: ["veraPDF was given no PDF"], failed: 1 });
});

test("a compliant flag that disagrees with the rule count fails the run", () => {
  assert.deepEqual(read(report(job("/out/Short.pdf", passed, { compliant: false })), ["/out/Short.pdf"]), {
    lines: ["Short.pdf: veraPDF says it is not compliant, with no failed rule in its report"],
    failed: 1,
  });
});

test("from the command line it prints the lines and exits 1 when a rule failed, 0 when none did", () => {
  const folder = mkdtempSync(join(tmpdir(), "pdf-ua-report-"));
  const good = join(folder, "good.json");
  const bad = join(folder, "bad.json");
  writeFileSync(good, JSON.stringify(report(job("/out/Short.pdf", passed))));
  writeFileSync(bad, JSON.stringify(report(job("/out/Short.pdf", failed))));
  assert.equal(execFileSync("node", ["tools/pdf-ua-report.mjs", good, "/out/Short.pdf"], { encoding: "utf8" }), "Short.pdf: 106 of 106 rules passed\npdf-ua: 1 PDF, no failed rule\n");
  const run = spawnSync("node", ["tools/pdf-ua-report.mjs", bad, "/out/Short.pdf"], { encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout.split("\n")[0], "Short.pdf: 2 of 106 rules failed");
  assert.equal(run.stderr, "pdf-ua: 2 failed, see above\n");
});
