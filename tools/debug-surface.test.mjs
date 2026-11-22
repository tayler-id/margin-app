// M0-P2-3: Release builds must not read -Margin launch flags or act on margin:// URLs. Release
// defines neither DEBUG nor PERF_PROBES, so every line that names those types or flags has to
// sit in a branch that Release does not compile.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../web/node_modules/js-yaml/dist/js-yaml.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const watched = /\bLaunchOptions\b|\bDebugCommand\b|"-Margin[A-Za-z]+"/;

function swiftFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? swiftFiles(join(dir, entry.name)) : entry.name.endsWith(".swift") ? [join(dir, entry.name)] : [],
  );
}

/**
 * Evaluates a compilation condition such as `DEBUG || PERF_PROBES` with the given flags set. The build
 * judged is the Mac's, so `os(macOS)` holds and any other `os(...)` does not (M37.2).
 */
export function evaluate(condition, flags) {
  const platform = condition.replace(/\bos\(\s*(\w+)\s*\)/g, (_, name) => (name === "macOS" ? "true" : "false"));
  const expression = platform.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (name) => (name === "true" || name === "false" ? name : flags.has(name) ? "true" : "false"));
  if (!/^[\strufalse|&!()]*$/.test(expression)) throw new Error(`cannot read the condition ${condition}`);
  return Function(`return (${expression});`)();
}

/** The lines of a Swift file that a build with `flags` compiles, by #if, #elseif, #else and #endif. */
export function compiledLines(source, flags) {
  const stack = [];
  const lines = [];
  source.split("\n").forEach((line, index) => {
    const directive = /^\s*#(if|elseif|else|endif)\b\s*(.*)$/.exec(line);
    if (directive) {
      const [, kind, condition] = directive;
      if (kind === "if") stack.push({ taken: evaluate(condition, flags), active: evaluate(condition, flags) });
      else if (kind === "elseif") {
        const top = stack.at(-1);
        top.active = !top.taken && evaluate(condition, flags);
        top.taken ||= top.active;
      } else if (kind === "else") {
        const top = stack.at(-1);
        top.active = !top.taken;
        top.taken = true;
      } else stack.pop();
      return;
    }
    if (stack.every((frame) => frame.active)) lines.push({ number: index + 1, text: line });
  });
  if (stack.length !== 0) throw new Error("unbalanced #if");
  return lines;
}

test("the condition reader follows #if, #elseif and #else", () => {
  const source = ["a", "#if DEBUG || PERF_PROBES", "b", "#elseif X", "c", "#else", "d", "#endif", "e"].join("\n");
  assert.deepEqual(compiledLines(source, new Set()).map((l) => l.text), ["a", "d", "e"]);
  assert.deepEqual(compiledLines(source, new Set(["PERF_PROBES"])).map((l) => l.text), ["a", "b", "e"]);
  assert.deepEqual(compiledLines("#if DEBUG || true\nx\n#endif", new Set()).map((l) => l.text), ["x"], "Swift's true stays true");
});

/** Where a Release build would set DEBUG or PERF_PROBES in an XcodeGen project: project or target settings, base or Release. */
export function releaseConditions(projectYaml) {
  const project = load(projectYaml) ?? {};
  if (!project.settings?.base) throw new Error("project.yml has no settings.base, so there is nothing to check Release against");
  const found = [];
  const check = (where, settings) => {
    for (const [name, entry] of [["base", settings?.base], ["configs.Release", settings?.configs?.Release]]) {
      const flags = String(entry?.SWIFT_ACTIVE_COMPILATION_CONDITIONS ?? "").split(/\s+/).filter((flag) => flag === "DEBUG" || flag === "PERF_PROBES");
      if (flags.length > 0) found.push(`${where}.${name}: ${flags.join(" ")}`);
    }
  };
  check("settings", project.settings);
  for (const [target, spec] of Object.entries(project.targets ?? {})) check(`targets.${target}.settings`, spec?.settings);
  return found;
}

test("releaseConditions reads project and target settings, and refuses a project without settings.base", () => {
  assert.throws(() => releaseConditions("name: X\n"), /settings\.base/);
  const yaml = [
    "settings:",
    "  base:",
    "    SWIFT_VERSION: '6.0'",
    "  configs:",
    "    Release:",
    "      SWIFT_ACTIVE_COMPILATION_CONDITIONS: DEBUG",
    "targets:",
    "  App:",
    "    settings:",
    "      base:",
    "        SWIFT_ACTIVE_COMPILATION_CONDITIONS: PERF_PROBES",
  ].join("\n");
  assert.deepEqual(releaseConditions(yaml), ["settings.configs.Release: DEBUG", "targets.App.settings.base: PERF_PROBES"]);
});

test("Release defines neither DEBUG nor PERF_PROBES in project.yml", () => {
  assert.deepEqual(releaseConditions(readFileSync(join(root, "project.yml"), "utf8")), []);
});

test("no line Release compiles names LaunchOptions, DebugCommand or a -Margin flag", () => {
  const offenders = swiftFiles(join(root, "App")).flatMap((file) =>
    compiledLines(readFileSync(file, "utf8"), new Set())
      .filter((line) => watched.test(line.text))
      .map((line) => `${relative(root, file)}:${line.number}: ${line.text.trim()}`),
  );
  assert.deepEqual(offenders, []);
});

// M10-P3-4: Release registered the margin scheme and answered none of its URLs, so it owned a scheme it ignored.
test("only a Debug build registers the margin URL scheme", () => {
  const app = load(readFileSync(join(root, "project.yml"), "utf8")).targets.Margin;
  assert.equal(app.info.properties.CFBundleURLTypes, undefined, "the generated Info.plist, which Release ships, holds no URL type");
  const adds = (app.postBuildScripts ?? []).filter((step) => /CFBundleURLSchemes/.test(step.script));
  assert.equal(adds.length, 1, "one step adds the scheme");
  assert.match(adds[0].script, /\[ "\$CONFIGURATION" = Debug \] \|\| exit 0/);
  assert.match(adds[0].script, /CFBundleURLSchemes:0 string margin/);
});

test("a platform condition reads as the Mac's build: os(macOS) holds and os(iOS) does not (M37.2)", () => {
  assert.deepEqual([evaluate("os(macOS)", new Set()), evaluate("os(iOS)", new Set()), evaluate("os(macOS) && DEBUG", new Set(["DEBUG"])), evaluate("!os(macOS)", new Set())], [true, false, true, false]);
});
