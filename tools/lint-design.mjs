#!/usr/bin/env node
// Enforces the visual rules in docs/SPEC.md that a machine can check. An accent color never
// reaches a border, outline, box-shadow or stroke, and no em dash appears in Swift or web
// sources. Test files may spell an em dash as an escape, because renderer tests assert one.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const neutral = "borders, outlines, rings and strokes stay neutral";
const edgeProperty = /^(?:border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|box-shadow|stroke|-webkit-text-stroke(?:-[a-z-]+)?)$/;
const accentKeyword =
  /\b(?:AccentColor|AccentColorText|Highlight|SelectedItem|SelectedItemText)\b|-apple-system-control-accent|-apple-system-selected-content-background|-apple-system-selected-text-background/i;
const quoted = String.raw`(["'\x60])((?:\\.|(?!\2)[^\\])*)\2`;
const swiftEdge = /\b(borderColor|shadowColor)\b|(\.(?:border|stroke|strokeBorder|shadow))\s*\(/;
const swiftAccent =
  /\b(controlAccentColor|accentColor|keyboardFocusIndicatorColor|selectedContentBackgroundColor|selectedControlColor|alternateSelectedControlColor)\b|\.tint\b/;
const escapedDash = /\\u2014|\\u\{2014\}|&mdash;|&#8212;|&#x2014;/i;

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (text[i] === "\n") line += 1;
  return line;
}

function kebab(name) {
  const dashed = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return dashed.startsWith("webkit-") ? `-${dashed}` : dashed.toLowerCase();
}

function declarations({ path, text }) {
  const found = [];
  if (/\.(css|html)$/.test(path)) {
    const css = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
    for (const m of css.matchAll(/([-\w]+)\s*:\s*([^;{}]+)/g)) found.push({ index: m.index, prop: m[1].toLowerCase(), value: m[2] });
  } else if (/\.(ts|tsx|js|mjs)$/.test(path)) {
    for (const m of text.matchAll(new RegExp(String.raw`["']?([A-Za-z-][\w-]*)["']?\s*:\s*${quoted}`, "g"))) {
      found.push({ index: m.index, prop: kebab(m[1]), value: m[3] });
    }
    for (const m of text.matchAll(new RegExp(String.raw`\.style\.([A-Za-z]+)\s*=\s*${quoted}`, "g"))) {
      found.push({ index: m.index, prop: kebab(m[1]), value: m[3] });
    }
    for (const m of text.matchAll(new RegExp(String.raw`setProperty\(\s*["']([-\w]+)["']\s*,\s*${quoted}`, "g"))) {
      found.push({ index: m.index, prop: m[1].toLowerCase(), value: m[3] });
    }
    // CSS inside string and template literals: style sheets, cssText and style="..." attributes.
    for (const literal of text.matchAll(/(["'\x60])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g)) {
      const start = literal.index + 1;
      for (const m of literal[2].matchAll(/([-\w]+)\s*:\s*([^;{}"'\x60]+)/g)) {
        found.push({ index: start + m.index, prop: m[1].toLowerCase(), value: m[2] });
      }
    }
  }
  return found;
}

function accentIn(value, accentVariables) {
  for (const m of value.matchAll(/var\(\s*(--[\w-]+)/g)) {
    if (m[1].includes("accent") || accentVariables.has(m[1])) return `var(${m[1]})`;
  }
  return value.replace(/var\(\s*--[\w-]+/g, "var(").match(accentKeyword)?.[0];
}

function accentVariablesIn(files) {
  const definitions = files.flatMap(declarations).filter((d) => d.prop.startsWith("--"));
  const accent = new Set();
  for (let changed = true; changed; ) {
    changed = false;
    for (const { prop, value } of definitions) {
      if (!accent.has(prop) && accentIn(value, accent)) {
        accent.add(prop);
        changed = true;
      }
    }
  }
  return accent;
}

/** Joins a statement wrapped over several lines, keeping the line it starts on. */
function swiftStatements(text) {
  const statements = [];
  text.split("\n").forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, "");
    const previous = statements.at(-1);
    if (previous && (/[=(,]\s*$/.test(previous.text) || /^\s*\./.test(line))) previous.text += ` ${line.trim()}`;
    else statements.push({ line: i + 1, text: line });
  });
  return statements;
}

function swiftViolations(text) {
  const statements = swiftStatements(text);
  const accentLocals = new Map();
  for (const { text: statement } of statements) {
    const binding = statement.match(/\b(?:let|var)\s+(\w+)\b[^=]*=\s*(.*)$/);
    const accent = binding?.[2].match(swiftAccent);
    if (binding && accent) accentLocals.set(binding[1], accent[1] ?? ".tint");
  }
  const found = [];
  for (const { line, text: statement } of statements) {
    const edge = statement.match(swiftEdge);
    if (!edge) continue;
    const direct = statement.match(swiftAccent);
    let token = direct ? (direct[1] ?? ".tint") : undefined;
    for (const [name, color] of accentLocals) {
      if (!token && new RegExp(String.raw`\b${name}\b`).test(statement.slice(edge.index))) token = color;
    }
    if (token) found.push({ line, message: `${edge[1] ?? edge[2]} takes an accent color (${token}); ${neutral}` });
  }
  return found;
}

function dashViolations({ path, text }) {
  const isTest = /\.test\.(ts|mjs|js)$/.test(path) || /^AppU?I?Tests\//.test(path);
  const found = [];
  text.split("\n").forEach((line, i) => {
    if (line.includes("—")) found.push({ line: i + 1, message: "em dash; use a period or a comma" });
    if (!isTest && escapedDash.test(line)) found.push({ line: i + 1, message: "escaped em dash; use a period or a comma" });
  });
  return found;
}

export function lint(files) {
  const accentVariables = accentVariablesIn(files);
  return files.flatMap((file) => {
    const found = [...dashViolations(file)];
    if (file.path.endsWith(".swift")) found.push(...swiftViolations(file.text));
    for (const { index, prop, value } of declarations(file)) {
      if (!edgeProperty.test(prop)) continue;
      const token = accentIn(value, accentVariables);
      if (token) found.push({ line: lineAt(file.text, index), message: `${prop} takes an accent color (${token}); ${neutral}` });
    }
    return [...new Set(found.sort((a, b) => a.line - b.line).map(({ line, message }) => `${file.path}:${line}: ${message}`))];
  });
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  const paths = listed
    .split("\0")
    .filter((path) => /^(App|AppTests|AppUITests)\/.*\.swift$/.test(path) || /^web\/(src\/.*\.(ts|css|html)|index\.html)$/.test(path))
    .filter((path) => existsSync(join(root, path)));
  if (paths.length === 0) throw new Error("lint-design found no Swift or web sources to check");
  const violations = lint(paths.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") })));
  for (const violation of violations) console.error(`lint-design: ${violation}`);
  if (violations.length > 0) process.exit(1);
  console.log(`lint-design: ${paths.length} files, no violations`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
