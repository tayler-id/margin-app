// `make calc` bundles this file and runs it with Node, so the math can be tried before the editor shows answers.
import { readFileSync } from "node:fs";
import { evaluate, type LineResult } from "./evaluate";
import rates from "./rates.json";

const [locale = "en_US", file = ""] = process.argv.slice(2);
if (file === "" && process.stdin.isTTY) {
  console.log("Type lines, then press Control-D on an empty line. Or run make calc FILE=<path>.");
}
const text = readFileSync(file === "" ? 0 : file, "utf8");
const lines = text.replace(/\n$/, "").split("\n");
const results = evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], { locale, format: { notation: true }, rates });

const answer = (result: LineResult | undefined): string => {
  if (result === undefined) return "";
  if (result.kind === "none") return result.reason ?? "";
  return result.kind !== "assign" && result.asOf !== undefined ? `${result.shown}  (rates of ${result.asOf})` : result.shown;
};
const wide = Math.max(...lines.map((line) => line.length));
for (const [k, line] of lines.entries()) {
  const shown = answer(results[k]);
  console.log(shown === "" ? line : `${line.padEnd(wide)} | ${shown}`);
}
