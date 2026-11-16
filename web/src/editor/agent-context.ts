import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { ProjectFile } from "./frontmatter-check";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.571: an agent instruction file's context: the files an agent loads with it and the files it
// imports, as Claude Code's memory docs and Gemini CLI's import docs, read on 2026-11-14, describe.

export type ContextKind = "claude" | "agents" | "gemini";

/** The kind of instruction file a path names, or null for any other note. */
export function contextKindOf(path: string): ContextKind | null {
  const name = path.split("/").pop() ?? "";
  if (name === "CLAUDE.md" || name === "CLAUDE.local.md") return "claude";
  if (name === "AGENTS.md") return "agents";
  if (name === "GEMINI.md") return "gemini";
  return null;
}

/** How many hops of imports each agent follows: four for Claude Code, five for Gemini CLI, and none in AGENTS.md, which is plain Markdown. */
const hops: Readonly<Record<ContextKind, number>> = { claude: 4, gemini: 5, agents: 0 };
const agentNames: Readonly<Record<ContextKind, string>> = { claude: "Claude Code", gemini: "Gemini CLI", agents: "AGENTS.md readers" };

/**
 * The paths a file imports with `@path`, outside fenced blocks and code spans, as both agents skip
 * code. A backslash keeps a space in a path, a path in quotes is not imported, and an @ inside a
 * word, as in an address, is none. Trailing punctuation is the sentence's.
 */
export function importsOf(text: string): string[] {
  const found: string[] = [];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const prose = line.replace(/`[^`]*`/g, (span) => " ".repeat(span.length));
    for (const match of prose.matchAll(/(^|[\s(])@((?:\\ |[^\s"'`])+)/g)) {
      const path = (match[2] ?? "").replace(/\\ /g, " ").replace(/[.,;:!?)]+$/, "");
      if (path !== "") found.push(path);
    }
  }
  return found;
}

/** An import's path from the notes folder, from the importing file's folder, or null when it lies outside the notes folder or under home. */
export function resolveImport(from: string, target: string): string | null {
  if (target.startsWith("/") || target.startsWith("~")) return null;
  const parts = from.split("/").slice(0, -1);
  for (const part of target.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

/** The instruction files an agent loads with this one, root first: for Claude Code, CLAUDE.md, .claude/CLAUDE.md and then CLAUDE.local.md in each folder from the root down, and for the others the same name in each folder above. */
export function ancestorsOf(path: string): string[] {
  const kind = contextKindOf(path);
  const folders = path.split("/").slice(0, -1);
  const name = path.split("/").pop() ?? "";
  const files: string[] = [];
  for (let depth = 0; depth <= folders.length; depth += 1) {
    const prefix = folders.slice(0, depth).map((folder) => `${folder}/`).join("");
    const names = kind === "claude" ? ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"] : depth < folders.length ? [name] : [];
    for (const each of names) if (`${prefix}${each}` !== path) files.push(`${prefix}${each}`);
  }
  return files;
}

export interface ContextRow extends JumpRow {
  path?: string;
  lines?: number;
}

const linesOf = (text: string) => text.replace(/\n$/, "").split("\n").length;
const lineWords = (lines: number) => (lines === 1 ? "1 line" : `${lines} lines`);

/** The rows: the files loaded with it that exist, then the imports as a tree, each with what an agent makes of it. */
export async function contextOf(path: string, text: string, read: (path: string) => Promise<ProjectFile>): Promise<ContextRow[]> {
  const kind = contextKindOf(path) ?? "claude";
  const rows: ContextRow[] = [];
  for (const other of ancestorsOf(path)) {
    const file = await read(other);
    if ("text" in file) rows.push({ group: "Loaded with it", text: other, detail: lineWords(linesOf(file.text)), path: other, lines: linesOf(file.text) });
  }
  const seen = new Set<string>([path]);
  const walk = async (from: string, body: string, level: number): Promise<void> => {
    for (const target of importsOf(body)) {
      const resolved = resolveImport(from, target);
      const base = { group: "Imports", ...(level > 0 ? { level } : {}) };
      if (resolved === null) {
        rows.push({ ...base, text: target, detail: "Outside the notes folder, not read" });
        continue;
      }
      if (seen.has(resolved)) {
        rows.push({ ...base, text: resolved, detail: "Imported above" });
        continue;
      }
      seen.add(resolved);
      if (level >= hops[kind]) {
        rows.push({ ...base, text: resolved, detail: `Past the ${hops[kind]} hops ${agentNames[kind]} follows` });
        continue;
      }
      const file = await read(resolved);
      if (!("text" in file)) {
        rows.push({ ...base, text: resolved, detail: "missing" in file ? "Not found" : file.problem });
        continue;
      }
      rows.push({ ...base, text: resolved, detail: lineWords(linesOf(file.text)), path: resolved, lines: linesOf(file.text) });
      await walk(resolved, file.text, level + 1);
    }
  };
  if (hops[kind] > 0) await walk(path, text, 0);
  return rows;
}

/** What the command asks of native and the page. */
export interface ContextHost {
  read(path: string): Promise<ProjectFile>;
  show(path: string): void;
  noteId(): string;
  notice(text: string): void;
}

let host: ContextHost | undefined;

export function connectAgentContext(next: ContextHost): void {
  host = next;
}

interface Shown {
  rows: readonly ContextRow[];
  note: string;
}

const showContext = StateEffect.define<Shown | null>();

const shownContext = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showContext)) shown = effect.value;
    return shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createContext : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showContext.of(null) });
  view.focus();
}

function createContext(view: EditorView): Panel {
  return jumpListPanel<ContextRow>(view, {
    placeholder: "Filter files",
    label: "Agent context",
    rows: (state) => state.field(shownContext)?.rows ?? [],
    none: "Nothing loads with this file",
    noMatch: "No matching files",
    note: (state) => state.field(shownContext)?.note ?? "",
    stale: (update) => update.startState.field(shownContext) !== update.state.field(shownContext),
    jump: (row) => {
      close(view);
      if (row.path !== undefined) host?.show(row.path);
    },
    close: () => close(view),
  });
}

/** Agent Context: for an open CLAUDE.md, AGENTS.md or GEMINI.md, the files an agent loads with it and the files it imports. */
export const agentContext: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  const path = current.noteId();
  if (contextKindOf(path) === null) {
    current.notice("Open a CLAUDE.md, AGENTS.md or GEMINI.md to see its context.");
    return true;
  }
  const text = view.state.doc.toString();
  void contextOf(path, text, (file) => current.read(file)).then(
    (rows) => {
      const read = rows.filter((row) => row.lines !== undefined);
      const lines = read.reduce((sum, row) => sum + (row.lines ?? 0), linesOf(text));
      view.dispatch({ effects: showContext.of({ rows, note: `${read.length + 1} files and ${lines} lines with this one` }) });
      getPanel(view, createContext)?.dom.querySelector("input")?.focus();
    },
    () => current.notice("Margin could not read this file's context."),
  );
  return true;
};

export const agentContextList = [shownContext];
