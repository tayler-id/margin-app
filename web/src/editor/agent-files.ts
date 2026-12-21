import { load } from "js-yaml";

// M24.57: each agent instruction file checked as its agent's docs, read on 2026-11-14, describe it.
// Claude Code, Cursor and Copilot each pass over a front matter key they do not read without a
// word, so a key Margin does not know them to read is named.

export type AgentKind = "claudeMemory" | "claudeRule" | "claudeSkill" | "claudeAgent" | "agents" | "gemini" | "cursorRule" | "copilot" | "copilotPath";

export interface AgentCheck {
  kind: AgentKind;
  label: string;
  /** For a file that says where it applies, where. */
  applies?: string;
  problems: string[];
}

const kinds: readonly [RegExp, AgentKind][] = [
  [/(^|\/)CLAUDE(\.local)?\.md$/, "claudeMemory"],
  [/(^|\/)\.claude\/rules\/.+\.md$/, "claudeRule"],
  [/(^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/, "claudeSkill"],
  [/(^|\/)\.claude\/agents\/[^/]+\.md$/, "claudeAgent"],
  [/(^|\/)AGENTS\.md$/, "agents"],
  [/(^|\/)GEMINI\.md$/, "gemini"],
  [/(^|\/)\.cursor\/rules\/.+\.mdc?$/, "cursorRule"],
  [/(^|\/)\.github\/copilot-instructions\.md$/, "copilot"],
  [/(^|\/)\.github\/instructions\/.+\.instructions\.md$/, "copilotPath"],
];

const labels: Readonly<Record<AgentKind, string>> = {
  claudeMemory: "Claude Code memory",
  claudeRule: "Claude Code rule",
  claudeSkill: "Claude Code skill",
  claudeAgent: "Claude Code subagent",
  agents: "AGENTS.md",
  gemini: "Gemini CLI context",
  cursorRule: "Cursor rule",
  copilot: "Copilot instructions",
  copilotPath: "Copilot path instructions",
};

/** The kind of agent file a path from the notes folder names, or null for any other file. */
export function kindOf(path: string): AgentKind | null {
  return kinds.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

type Fields = Record<string, unknown>;

/** The file's front matter as a mapping, none, or broken when it is not YAML. */
function frontOf(text: string): Fields | null | "broken" {
  const found = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!found) return null;
  try {
    const data = load(found[1] ?? "");
    if (data === null || data === undefined) return {};
    return typeof data === "object" && !Array.isArray(data) ? (data as Fields) : "broken";
  } catch {
    return "broken";
  }
}

const spoken = (items: readonly string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const lineCount = (text: string) => text.replace(/\n$/, "").split("\n").length;
const globsOf = (value: unknown) => (typeof value === "string" ? value : Array.isArray(value) && value.every((item) => typeof item === "string") ? value.join(", ") : null);

const subagentKeys = new Set(["name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns", "skills", "mcpServers", "hooks", "memory", "background", "omitClaudeMd", "effort", "isolation", "color", "initialPrompt"]);
const choices: readonly [string, readonly string[], string][] = [
  ["permissionMode", ["default", "acceptEdits", "auto", "dontAsk", "bypassPermissions", "plan", "manual"], "permissionMode must be default, acceptEdits, auto, dontAsk, bypassPermissions, plan or manual"],
  ["memory", ["user", "project", "local"], "memory must be user, project or local"],
  ["effort", ["low", "medium", "high", "xhigh", "max"], "effort must be low, medium, high, xhigh or max"],
  ["isolation", ["worktree"], "isolation must be worktree"],
];

function subagent(fields: Fields): string[] {
  const problems: string[] = [];
  for (const key of ["name", "description"]) if (fields[key] === undefined) problems.push(`${key} is missing`);
  const name = fields.name;
  if (typeof name === "string") {
    if (name.length > 256) problems.push("name runs past 256 characters");
    if (name.startsWith("-")) problems.push("Claude Code skips a subagent whose name starts with a hyphen");
    if (name.includes(":")) problems.push("name cannot hold a colon");
  }
  const model = fields.model;
  if (model !== undefined && !(typeof model === "string" && (["sonnet", "opus", "haiku", "fable", "inherit"].includes(model) || /^claude-[a-z0-9.-]+$/.test(model)))) problems.push("model must be sonnet, opus, haiku, fable, inherit or a full model ID");
  for (const [key, allowed, message] of choices) if (fields[key] !== undefined && !allowed.includes(String(fields[key]))) problems.push(message);
  if (fields.tools !== undefined && globsOf(fields.tools) === null) problems.push("tools must be a comma string or a list");
  for (const key of Object.keys(fields)) if (!subagentKeys.has(key)) problems.push(`Claude Code does not read ${key} in a subagent`);
  return problems;
}

function cursorRule(path: string, fields: Fields | null): { applies?: string; problems: string[] } {
  if (path.endsWith(".md")) return { problems: ["Cursor reads only .mdc files in .cursor/rules, so this one does nothing"] };
  const front = fields ?? {};
  const problems: string[] = [];
  if (front.alwaysApply !== undefined && typeof front.alwaysApply !== "boolean") problems.push("alwaysApply must be true or false");
  if (front.globs !== undefined && globsOf(front.globs) === null) problems.push("globs must be a comma string");
  const other = Object.keys(front).filter((key) => !["description", "globs", "alwaysApply"].includes(key));
  if (other.length > 0) problems.push(`Cursor reads description, globs and alwaysApply, so ${spoken(other)} ${other.length === 1 ? "does" : "do"} nothing`);
  const globs = globsOf(front.globs);
  const applies = front.alwaysApply === true ? "Always applies" : globs ? `Applies to ${globs}` : typeof front.description === "string" ? "Applied when the agent finds it relevant" : "Applied when mentioned";
  return { applies, problems };
}

/** What a file's agent would make of it: its kind, where it applies, and what its docs say is wrong. */
export function checkAgentFile(path: string, text: string): AgentCheck {
  const kind = kindOf(path) ?? "agents";
  const label = labels[kind];
  const front = frontOf(text);
  const fields = front === "broken" ? null : front;
  const broken = front === "broken" ? ["The front matter is not YAML"] : [];
  switch (kind) {
    case "claudeMemory": {
      const lines = lineCount(text);
      return { kind, label, problems: lines > 200 ? [`${lines} lines, past the 200 Claude Code's docs advise`] : [] };
    }
    case "claudeRule": {
      if (front === "broken") return { kind, label, applies: "Loads at launch", problems: ["The front matter is not YAML, so Claude Code loads the rule with no paths"] };
      const problems: string[] = [];
      const other = Object.keys(fields ?? {}).filter((key) => key !== "paths");
      if (other.length > 0) problems.push(`Claude Code reads only paths in a rule, so ${spoken(other)} ${other.length === 1 ? "does" : "do"} nothing`);
      const paths = fields?.paths;
      const globs = paths === undefined ? null : globsOf(paths);
      if (paths !== undefined && globs === null) problems.push("paths must be a list or a comma string");
      return { kind, label, applies: globs ? `Applies to ${globs}` : "Loads at launch", problems };
    }
    case "claudeSkill": {
      const problems = [...broken];
      const length = [fields?.description, fields?.when_to_use].reduce((sum: number, part) => sum + (typeof part === "string" ? part.length : 0), 0);
      if (length > 1_536) problems.push(`description and when_to_use run to ${length.toLocaleString("en-US")} characters, past the 1,536 the skill list shows`);
      if (typeof fields?.compatibility === "string" && fields.compatibility.length > 500) problems.push("compatibility runs past 500 characters");
      if (fields?.paths !== undefined && globsOf(fields.paths) === null) problems.push("paths must be a list or a comma string");
      const lines = lineCount(text);
      if (lines > 500) problems.push(`${lines} lines, past the 500 Claude Code's docs advise`);
      return { kind, label, problems };
    }
    case "claudeAgent":
      return { kind, label, problems: [...broken, ...(fields ? subagent(fields) : [])] };
    case "agents": {
      const kib = Math.ceil(new TextEncoder().encode(text).length / 1024);
      return { kind, label, problems: kib > 32 ? [`${kib} KiB, past the 32 KiB of AGENTS.md files Codex reads`] : [] };
    }
    case "cursorRule": {
      const checked = cursorRule(path, fields);
      return { kind, label, ...(checked.applies ? { applies: checked.applies } : {}), problems: [...broken, ...checked.problems] };
    }
    case "copilotPath": {
      const problems = [...broken];
      const applyTo = fields?.applyTo;
      if (applyTo !== undefined && typeof applyTo !== "string") problems.push("applyTo must be a comma string");
      if (fields?.excludeAgent !== undefined && !["code-review", "cloud-agent"].includes(String(fields.excludeAgent))) problems.push("excludeAgent must be code-review or cloud-agent");
      return { kind, label, applies: typeof applyTo === "string" ? `Applies to ${applyTo}` : "Applies to no path until it has applyTo", problems };
    }
    default:
      return { kind, label, problems: broken };
  }
}
