#!/usr/bin/env node
// Holds the rule in AGENTS.md: only the Claude provider and the database drivers reach the network.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const banned = /\b(URLSession|NWConnection|CFStream\w*)\b|\b(socket)\s*\(/;
const allowed = (path) => path === "App/AI/ClaudeProvider.swift" || path.startsWith("App/Database/");

export function lint(files) {
  return files
    .filter(({ path }) => !allowed(path))
    .flatMap(({ path, text }) =>
      text.split("\n").flatMap((line, index) => {
        const code = line.replace(/\/\/.*$/, "");
        const found = banned.exec(code);
        return found ? [`${path}:${index + 1}: ${found[1] ?? found[2]} reaches the network outside App/AI/ClaudeProvider.swift and App/Database/`] : [];
      }),
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "App"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((path) => path.endsWith(".swift"));
  const problems = lint(paths.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") })));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`lint-network: ${paths.length} files, no violations`);
}
