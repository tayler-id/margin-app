import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import type { Snapshot } from "./currencies";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";
import bundled from "./rates.json";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const asOf = (result: LineResult | undefined) => (result?.kind === "answer" ? (result.asOf ?? "") : "");
const snapshot: Snapshot = { date: "2026-11-06", base: "EUR", rates: { USD: "1.08", JPY: "165", GBP: "0.85" } };
const env: Env = { locale: "en_US", format: { notation: true }, rates: snapshot };
const results = (lines: readonly string[], with_: Env = env) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], with_);

test.each(examplesOf("M14.12").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.12 fixture: %s", (_name, example) => {
  const lines = example.lines.map(([line]) => line);
  expect(results(lines, { ...env, ...(example.rates === undefined ? {} : { rates: example.rates }) }).map(shown)).toEqual(example.lines.map(expected));
});

test("the snapshot comes after the line's rate and the note's, and an answer from it carries its date", () => {
  const lines = ["10 EUR in USD", "100 JPY in GBP", "€5 + $1.08", "EUR = 1.20 USD", "10 EUR in USD", "10 EUR in USD at 1.5 USD/EUR", "€5 + $1.08", "30 EUR to AED"];
  const got = results(lines);
  expect(got.map(shown)).toEqual(["$10.80", "£0.52", "€6.00", "$1.20", "$12.00", "$15.00", "€5.90", "no EUR rate"]);
  expect(got.map(asOf)).toEqual(["2026-11-06", "2026-11-06", "2026-11-06", "", "", "", "", ""]);
});

test("without a snapshot, a conversion with no rate still answers no rate", () => {
  expect(results(["10 EUR in USD"], { locale: "en_US", format: { notation: true } }).map(shown)).toEqual(["no EUR rate"]);
});

test("the bundled snapshot holds the ECB's daily list against EUR", () => {
  expect(bundled.base).toBe("EUR");
  expect(bundled.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(Object.keys(bundled.rates).length).toBeGreaterThanOrEqual(20);
  expect(bundled.rates.USD).toMatch(/^\d+\.\d+$/);
});

test("the bundled snapshot is at most 30 days older than the commit it builds from", () => {
  const committed = execFileSync("git", ["log", "-1", "--format=%cs"], { encoding: "utf8" }).trim();
  const days = (Date.parse(committed) - Date.parse(bundled.date)) / 86_400_000;
  expect(days, `rates.json is from ${bundled.date} and HEAD from ${committed}; run make rates`).toBeLessThanOrEqual(30);
});

const script = fileURLToPath(new URL("../../../tools/rates.mjs", import.meta.url));
const codes = ["USD", "JPY", "BGN", "CZK", "DKK", "GBP", "HUF", "PLN", "RON", "SEK", "CHF", "ISK", "NOK", "TRY", "AUD", "BRL", "CAD", "CNY", "HKD", "IDR"];
const envelope = (cubes: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01"><Cube>${cubes}</Cube></gesmes:Envelope>`;
const convert = (xml: string) => {
  const dir = mkdtempSync(join(tmpdir(), "margin-rates-"));
  writeFileSync(join(dir, "daily.xml"), xml);
  const run = spawnSync(process.execPath, [script, join(dir, "daily.xml"), join(dir, "rates.json")], { encoding: "utf8" });
  return { status: run.status, stderr: run.stderr, read: () => JSON.parse(readFileSync(join(dir, "rates.json"), "utf8")) as unknown };
};

test("tools/rates.mjs turns the ECB's daily XML into the snapshot", () => {
  const run = convert(envelope(`<Cube time='2026-11-06'>${codes.map((code, k) => `<Cube currency='${code}' rate='${k + 1}.5'/>`).join("")}</Cube>`));
  expect(run.status, run.stderr).toBe(0);
  expect(run.read()).toEqual({ source: "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml", date: "2026-11-06", base: "EUR", rates: Object.fromEntries(codes.map((code, k) => [code, `${k + 1}.5`])) });
});

test("tools/rates.mjs refuses a file with no date or a short list", () => {
  expect(convert(envelope(codes.map((code) => `<Cube currency='${code}' rate='1.5'/>`).join(""))).status).not.toBe(0);
  expect(convert(envelope(`<Cube time='2026-11-06'><Cube currency='USD' rate='1.1'/><Cube currency='JPY' rate='170'/></Cube>`)).status).not.toBe(0);
});
