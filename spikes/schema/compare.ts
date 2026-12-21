// Runs both parsers over the fixtures and a generated 300-table note. Pass the folder that holds
// pgsql-ast-parser's node_modules, which stays outside this repository.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { statements, type Statement } from "./parse.ts";

const place = process.argv[2];
if (!place) throw new Error("usage: node spikes/schema/compare.ts <folder with node_modules>");
const { parse } = createRequire(join(place, "x.js"))("pgsql-ast-parser") as { parse(sql: string, options: { locationTracking: boolean }): AST[] };
type AST = { type: string; _location?: { start: number; end: number }; columns?: AST[]; constraints?: AST[]; name?: { _location?: unknown }; [key: string]: unknown };

const folder = join(import.meta.dirname, "../../web/src/schema/fixtures");
const fixtures = readdirSync(folder).sort().map((name) => ({ name, source: readFileSync(join(folder, name), "utf8") }));

const subsetTypes = new Set(["create table", "create index", "alter table", "create enum", "comment", "select", "union", "union all", "with", "with recursive", "values", "insert", "update", "delete"]);

let wholeFile = 0;
let statementsTotal = 0;
let astRead = 0;
let handRead = 0;
let astMissed: string[] = [];
let astElements = 0;
let astElementsWithSpan = 0;
let handElements = 0;
let handElementsWithSpan = 0;
let coverageGaps = 0;

const spanned = (span: { from: number; to: number } | undefined): boolean => span !== undefined && span.to > span.from;

function countHand(one: Statement): void {
  if (one.kind !== "table") return;
  for (const column of one.table.columns) {
    handElements += 3;
    handElementsWithSpan += [column.span, column.nameSpan, column.typeSpan].filter(spanned).length;
  }
  for (const constraint of one.table.constraints) {
    handElements += 1;
    if (spanned(constraint.span)) handElementsWithSpan += 1;
  }
}

function countAST(node: AST): void {
  if (node.type !== "create table") return;
  for (const column of node.columns ?? []) {
    astElements += 3;
    const dataType = column.dataType as { _location?: unknown } | undefined;
    astElementsWithSpan += [column._location, column.name?._location, dataType?._location].filter(Boolean).length;
  }
  for (const constraint of node.constraints ?? []) {
    astElements += 1;
    if (constraint._location) astElementsWithSpan += 1;
  }
}

for (const { name, source } of fixtures) {
  try {
    parse(source, { locationTracking: true });
    wholeFile += 1;
  } catch { /* one statement it cannot read fails the whole file */ }
  const found = statements(source);
  statementsTotal += found.length;
  for (const one of found) {
    if (one.kind !== "unknown") handRead += 1;
    countHand(one);
    const text = source.slice(one.span.from, one.span.to);
    try {
      const nodes = parse(text, { locationTracking: true });
      if (nodes.length > 0 && nodes.every((node) => subsetTypes.has(node.type))) {
        astRead += 1;
        nodes.forEach(countAST);
      } else astMissed.push(`${name}: ${nodes.map((node) => node.type).join(",")}`);
    } catch {
      if (one.kind !== "unknown") astMissed.push(`${name}: ${text.slice(0, 50).replaceAll("\n", " ")}`);
    }
  }
  // Every token must sit inside a statement's span, or text would have no home.
  let covered = 0;
  const spans = found.map(({ span }) => span).sort((a, b) => a.from - b.from);
  for (const span of spans) {
    if (span.from < covered) coverageGaps += 1;
    covered = span.to;
  }
}

function note(tables: number): string {
  const parts: string[] = [];
  for (let at = 0; at < tables; at += 1) {
    parts.push(`CREATE TABLE table_${at} (\n  id bigint PRIMARY KEY,\n  name text NOT NULL,\n  owner_id bigint NOT NULL REFERENCES table_${Math.max(0, at - 1)} (id) ON DELETE CASCADE,\n  total numeric(10, 2) DEFAULT 0,\n  created_at timestamptz NOT NULL DEFAULT now(),\n  updated_at timestamptz,\n  status text NOT NULL DEFAULT 'open',\n  CONSTRAINT table_${at}_total CHECK (total >= 0)\n);\nCREATE INDEX table_${at}_owner ON table_${at} (owner_id);\n`);
  }
  return parts.join("\n");
}

function time(run: () => unknown): { median: number; p95: number } {
  for (let at = 0; at < 5; at += 1) run();
  const samples: number[] = [];
  for (let at = 0; at < 40; at += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return { median: samples[20] ?? 0, p95: samples[37] ?? 0 };
}

const big = note(300);
const hand = time(() => statements(big));
const ast = time(() => parse(big, { locationTracking: true }));

console.log(JSON.stringify({
  fixtures: fixtures.length,
  statements: statementsTotal,
  hand: { read: handRead, elements: handElements, withSpans: handElementsWithSpan, parse300: hand },
  ast: { wholeFilesParsed: wholeFile, readWhenFedOneStatementAtATime: astRead, missed: astMissed, elements: astElements, withSpans: astElementsWithSpan, parse300: ast },
  noteBytes: big.length,
  coverageGaps,
}, null, 2));
