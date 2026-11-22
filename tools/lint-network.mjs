#!/usr/bin/env node
// Holds the rule in AGENTS.md: only the Claude provider and the database drivers reach the network.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const banned = /\b(URLSession|NSURLSession|NSURLConnection|NWConnection|NWListener|NWBrowser|CFStream\w*|CFSocket\w*|getaddrinfo)\b|\b(socket)\s*\(/;
const remoteRead = /\b(?:Data|String)\(contentsOf:\s*URL\(string:\s*"https?:/;
const otherHost = /"https?:\/\/(?!api\.anthropic\.com[/"])/;
const claude = "App/AI/ClaudeProvider.swift";
/** M41.15: the hosted providers reach only the hosts the owner allowed on 2026-11-20: OpenAI's, Gemini's, OpenRouter's, and a model server on this Mac. */
const hosted = "App/AI/HostedProviders.swift";
const unallowedHost = /"https?:\/\/(?!(?:api\.openai\.com|generativelanguage\.googleapis\.com|openrouter\.ai)[/"]|localhost[:/"])/;
/** A Unix socket never leaves the Mac, so these two may open one, and nothing else. */
const unixOnly = new Set(["App/Agents/AgentServer.swift", "Helper/main.swift"]);

/** The line with comments gone, and again with strings blanked, walked so a // in a string stays a string. */
function parts(line) {
  let code = "";
  let bare = "";
  let inString = false;
  for (let at = 0; at < line.length; at += 1) {
    const [here, next] = [line[at], line[at + 1]];
    if (inString) {
      code += here;
      if (here === "\\") {
        code += next ?? "";
        at += 1;
      } else if (here === '"') {
        inString = false;
        bare += '"';
      }
      continue;
    }
    if (here === "/" && next === "/") break;
    if (here === "/" && next === "*") {
      const end = line.indexOf("*/", at + 2);
      if (end < 0) break;
      at = end + 1;
      continue;
    }
    code += here;
    bare += here;
    inString = here === '"';
  }
  return { code, bare };
}

export function lint(files) {
  return files
    .filter(({ path }) => !path.startsWith("App/Database/"))
    .flatMap(({ path, text }) =>
      text.split("\n").flatMap((line, index) => {
        const { code, bare } = parts(line);
        const where = `${path}:${index + 1}`;
        if (path === claude) return otherHost.test(code) ? [`${where}: the Claude provider names a host other than api.anthropic.com`] : [];
        if (path === hosted) return unallowedHost.test(code) ? [`${where}: names a host the owner has not allowed for the hosted providers`] : [];
        const found = banned.exec(bare);
        if (found && unixOnly.has(path) && /\bsocket\(AF_UNIX,/.test(bare)) return [];
        if (found) return [`${where}: ${found[1] ?? found[2]} reaches the network outside ${claude} and App/Database/`];
        return remoteRead.test(code) ? [`${where}: reads a remote URL outside ${claude} and App/Database/`] : [];
      }),
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "App", "Helper", "Phone"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((path) => /\.(swift|m|mm|c|h)$/.test(path));
  const problems = lint(paths.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") })));
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(`lint-network: ${paths.length} files, no violations`);
}
