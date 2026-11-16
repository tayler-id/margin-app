import { expect, test } from "vitest";
import { checkAgentFile, kindOf } from "./agent-files";

// M24.57: each agent instruction file checked as its agent's docs, read on 2026-11-14, describe it.

test("a file's path names its kind, hidden folders and nested files among them, and any other path is none", () => {
  expect(
    ["CLAUDE.md", "docs/CLAUDE.local.md", ".claude/CLAUDE.md", ".claude/rules/api/style.md", ".claude/skills/release/SKILL.md", ".claude/agents/reviewer.md", "pkg/AGENTS.md", "GEMINI.md", ".cursor/rules/ts.mdc", ".cursor/rules/old.md", ".github/copilot-instructions.md", ".github/instructions/models.instructions.md", "Notes.md", ".claude/settings.json"].map(kindOf),
  ).toEqual(["claudeMemory", "claudeMemory", "claudeMemory", "claudeRule", "claudeSkill", "claudeAgent", "agents", "gemini", "cursorRule", "cursorRule", "copilot", "copilotPath", null, null]);
});

test("a Claude rule reads only paths, as a list or a comma string, and says when it applies", () => {
  expect(checkAgentFile(".claude/rules/a.md", "---\npaths:\n  - src/**/*.ts\n---\nUse tabs.\n")).toEqual({ kind: "claudeRule", label: "Claude Code rule", applies: "Applies to src/**/*.ts", problems: [] });
  expect(checkAgentFile(".claude/rules/b.md", "---\npath: src/**\ncolor: red\n---\nx\n")).toEqual({ kind: "claudeRule", label: "Claude Code rule", applies: "Loads at launch", problems: ["Claude Code reads only paths in a rule, so path and color do nothing"] });
  expect(checkAgentFile(".claude/rules/c.md", "---\npaths: 3\n---\nx\n").problems).toEqual(["paths must be a list or a comma string"]);
  expect(checkAgentFile(".claude/rules/d.md", "---\npaths: [unclosed\n---\nx\n")).toEqual({ kind: "claudeRule", label: "Claude Code rule", applies: "Loads at launch", problems: ["The front matter is not YAML, so Claude Code loads the rule with no paths"] });
  expect(checkAgentFile(".claude/rules/e.md", "No front matter.\n").applies).toBe("Loads at launch");
});

test("a subagent needs a name and a description, and its name, model and modes take the documented values", () => {
  expect(checkAgentFile(".claude/agents/r.md", "---\nname: reviewer\ndescription: Reviews diffs\ntools: Read, Grep\nmodel: sonnet\n---\nBody\n").problems).toEqual([]);
  expect(checkAgentFile(".claude/agents/r.md", "---\nname: -bad:name\nmodel: gpt-4\npermissionMode: yolo\nmemory: team\neffort: huge\nisolation: box\ntools: 3\ncolour: red\n---\n").problems).toEqual([
    "description is missing",
    "Claude Code skips a subagent whose name starts with a hyphen",
    "name cannot hold a colon",
    "model must be sonnet, opus, haiku, fable, inherit or a full model ID",
    "permissionMode must be default, acceptEdits, auto, dontAsk, bypassPermissions, plan or manual",
    "memory must be user, project or local",
    "effort must be low, medium, high, xhigh or max",
    "isolation must be worktree",
    "tools must be a comma string or a list",
    "Claude Code does not read colour in a subagent",
  ]);
  expect(checkAgentFile(".claude/agents/r.md", `---\nname: ${"n".repeat(257)}\ndescription: d\nmodel: claude-opus-5-5\n---\n`).problems).toEqual(["name runs past 256 characters"]);
});

test("a skill's description and when_to_use fit the 1,536 characters the skill list shows, and a Claude memory file its 200 advised lines", () => {
  expect(checkAgentFile(".claude/skills/s/SKILL.md", `---\nname: release\ndescription: ${"d".repeat(1000)}\nwhen_to_use: ${"w".repeat(600)}\n---\n`).problems).toEqual(["description and when_to_use run to 1,600 characters, past the 1,536 the skill list shows"]);
  expect(checkAgentFile(".claude/skills/s/SKILL.md", `---\ncompatibility: ${"c".repeat(501)}\npaths: 3\n---\n${"x\n".repeat(500)}`).problems).toEqual([
    "compatibility runs past 500 characters",
    "paths must be a list or a comma string",
    "504 lines, past the 500 Claude Code's docs advise",
  ]);
  expect(checkAgentFile("CLAUDE.md", "line\n".repeat(243))).toEqual({ kind: "claudeMemory", label: "Claude Code memory", problems: ["243 lines, past the 200 Claude Code's docs advise"] });
  expect(checkAgentFile("CLAUDE.md", "# Rules\n").problems).toEqual([]);
});

test("a Cursor rule is .mdc with description, globs and alwaysApply, and says when it applies", () => {
  expect(checkAgentFile(".cursor/rules/a.mdc", "---\nalwaysApply: true\n---\n").applies).toBe("Always applies");
  expect(checkAgentFile(".cursor/rules/b.mdc", "---\nglobs: src/**/*.tsx, lib/**\nalwaysApply: false\n---\n").applies).toBe("Applies to src/**/*.tsx, lib/**");
  expect(checkAgentFile(".cursor/rules/c.mdc", "---\ndescription: API naming\n---\n").applies).toBe("Applied when the agent finds it relevant");
  expect(checkAgentFile(".cursor/rules/d.mdc", "Just text.\n").applies).toBe("Applied when mentioned");
  expect(checkAgentFile(".cursor/rules/e.mdc", "---\nalwaysApply: yes please\nglob: src/**\n---\n").problems).toEqual(["alwaysApply must be true or false", "Cursor reads description, globs and alwaysApply, so glob does nothing"]);
  expect(checkAgentFile(".cursor/rules/f.mdc", "---\nglobs: 3\n---\n").problems).toEqual(["globs must be a comma string"]);
  expect(checkAgentFile(".cursor/rules/old.md", "---\nalwaysApply: true\n---\n").problems).toEqual(["Cursor reads only .mdc files in .cursor/rules, so this one does nothing"]);
});

test("a Copilot path file's applyTo is a comma string and excludeAgent one of two agents, and AGENTS.md has the 32 KiB Codex reads", () => {
  expect(checkAgentFile(".github/instructions/m.instructions.md", '---\napplyTo: "app/models/**/*.rb"\n---\n')).toEqual({ kind: "copilotPath", label: "Copilot path instructions", applies: "Applies to app/models/**/*.rb", problems: [] });
  expect(checkAgentFile(".github/instructions/m.instructions.md", "---\napplyTo: [a]\nexcludeAgent: robot\n---\n").problems).toEqual(["applyTo must be a comma string", "excludeAgent must be code-review or cloud-agent"]);
  expect(checkAgentFile("AGENTS.md", "x".repeat(33 * 1024)).problems).toEqual(["33 KiB, past the 32 KiB of AGENTS.md files Codex reads"]);
  expect(checkAgentFile("GEMINI.md", "# Context\n")).toEqual({ kind: "gemini", label: "Gemini CLI context", problems: [] });
});
