import { expect, test } from "vitest";
import { agentNote, agentRows } from "./agent-check";

// M24.57: the list of agent files, a row per problem under each file, and its summary.

const found = {
  files: [
    { path: ".claude/agents/r.md", text: "---\nname: reviewer\ncolour: red\n---\n" },
    { path: ".cursor/rules/ts.mdc", text: "---\nglobs: src/**\n---\n" },
    { path: "CLAUDE.md", text: "# Rules\n" },
  ],
  tooBig: ["big/AGENTS.md"],
};

test("each problem is a row in its file's group, with the file's kind and where it applies below, a file with none says so, and a file too big is named", () => {
  expect(agentRows(found)).toEqual([
    { path: ".claude/agents/r.md", group: ".claude/agents/r.md", text: "description is missing", detail: "Claude Code subagent" },
    { path: ".claude/agents/r.md", group: ".claude/agents/r.md", text: "Claude Code does not read colour in a subagent", detail: "Claude Code subagent" },
    { path: ".cursor/rules/ts.mdc", group: ".cursor/rules/ts.mdc", text: "No problems", detail: "Cursor rule · Applies to src/**" },
    { path: "CLAUDE.md", group: "CLAUDE.md", text: "No problems", detail: "Claude Code memory" },
    { path: "big/AGENTS.md", group: "big/AGENTS.md", text: "Over 1 MB, so Margin did not read it", detail: "AGENTS.md" },
  ]);
});

test("the summary counts files and problems, singular for one", () => {
  expect(agentNote(found)).toBe("4 files, 2 problems");
  expect(agentNote({ files: [found.files[2] ?? { path: "", text: "" }], tooBig: [] })).toBe("1 file, no problems");
  expect(agentNote({ files: [{ path: ".claude/agents/r.md", text: "---\nname: r\n---\n" }], tooBig: [] })).toBe("1 file, 1 problem");
});
