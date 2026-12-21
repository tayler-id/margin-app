#!/usr/bin/env node
// Judges a `leaks` report from the soak against one from an idle launch of the same build.
// On macOS 26.5.1 every AppKit app leaks three NSXPCConnection cycles to LinkServices
// (protocol LNDaemonApplicationInterface) at launch; a four-line NSApplication app shows them
// too (docs/evidence/M10.1-appkit-leaks.txt). The soak passes when it leaks nothing else and no
// more of those than the idle launch. Usage: leaks-verdict.mjs <soak report> <idle report>.
// Exits 0 on a pass, 1 on a fail, 2 on a report it cannot read.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const systemRoot = /^ROOT CYCLE: <NSXPCConnection 0x[0-9a-f]+> \[\d+\]\s+Protocol: LNDaemonApplicationInterface\b/;

function total(report) {
  const match = report.match(/^Process \d+: (\d+) leaks? for \d+ total leaked bytes\.$/m);
  if (!match) throw new Error("the report has no leak total");
  return Number(match[1]);
}

/** The top-level entries of the leaks tree, each a root with the leaks it holds. */
export function roots(report) {
  return report
    .split("\n")
    .filter((line) => /^ {6}\d/.test(line))
    .map((line) => {
      const text = line.trim();
      const count = Number(text.split(" ")[0]);
      const body = text.replace(/^\d+ \([^)]*\) /, "");
      return { count, text, system: systemRoot.test(body) };
    });
}

function read(report) {
  const leaks = total(report);
  const found = roots(report);
  const counted = found.reduce((sum, root) => sum + root.count, 0);
  if (counted !== leaks) throw new Error(`the roots add up to ${counted} of ${leaks} leaks`);
  return { leaks, found };
}

export function verdict(soakReport, idleReport) {
  const soak = read(soakReport);
  const idleSystem = read(idleReport).found.filter((root) => root.system).length;
  const system = soak.found.filter((root) => root.system).length;
  const others = soak.found.filter((root) => !root.system).map((root) => root.text);
  return { pass: others.length === 0 && system <= idleSystem, total: soak.leaks, system, idleSystem, others };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [soakPath, idlePath] = process.argv.slice(2);
  if (!soakPath || !idlePath) {
    console.error("usage: leaks-verdict.mjs <soak report> <idle report>");
    process.exit(2);
  }
  let result;
  try {
    result = verdict(readFileSync(soakPath, "utf8"), readFileSync(idlePath, "utf8"));
  } catch (error) {
    console.error(`leaks verdict: ${error.message}`);
    process.exit(2);
  }
  const others = result.others.length === 0 ? "0 others" : `${result.others.length} other${result.others.length === 1 ? "" : "s"}: ${result.others.join("; ")}`;
  const where = result.others.length === 0 ? "all in" : "with";
  console.log(`leaks verdict: ${result.total} leaks, ${where} ${result.system} LinkServices connections (an idle launch has ${result.idleSystem}), ${others}`);
  process.exit(result.pass ? 0 : 1);
}
