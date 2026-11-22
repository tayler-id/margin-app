import { StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M36.4: Insert Snippet from Repository… puts a file's lines from a repository of the open workspace
// under the caret, in a fence that records their origin and hash, so Affected Docs… can tell when the
// source changes (D50, D51).

export interface Snippet {
  repository: string;
  path: string;
  from: number;
  to: number;
  text: string;
  sha: string;
}

const languages: Readonly<Record<string, string>> = {
  ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", mjs: "js", py: "python", rb: "ruby", go: "go", rs: "rust", swift: "swift", java: "java", kt: "kotlin",
  c: "c", h: "c", cpp: "cpp", cs: "csharp", php: "php", sql: "sql", json: "json", yaml: "yaml", yml: "yaml", toml: "toml", md: "markdown",
  sh: "sh", zsh: "zsh", bash: "bash", html: "html", css: "css", prisma: "prisma", graphql: "graphql", proto: "proto",
};

/** The fence word for a file, by its extension, and text for one Margin does not name. */
export function languageOf(path: string): string {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "text" : (languages[name.slice(dot + 1).toLowerCase()] ?? "text");
}

/** The snippet as a fence: its language, `origin=` with the repository, path and lines, and `sha=`. */
export function snippetFence({ repository, path, from, to, text, sha }: Snippet): string {
  const where = `${encodeURI(repository)}/${encodeURI(path)}#L${from}-L${to}`;
  return `\`\`\`${languageOf(path)} origin=${where} sha=${sha}\n${text}\n\`\`\``;
}

/** Lines typed as 10-20 or 7, counted from 1, or nothing when they run backward or say nothing. */
export function linesRange(text: string): [number, number] | undefined {
  const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(text);
  if (!match) return undefined;
  const from = Number(match[1]);
  const to = match[2] === undefined ? from : Number(match[2]);
  return from >= 1 && from <= to ? [from, to] : undefined;
}

/** What the command asks of native and of the palette, so this module loads with no DOM. */
export interface RepoSnippetHost {
  list(): Promise<string[]>;
  pick(repository: string): Promise<{ path?: string; problem?: string }>;
  read(repository: string, path: string, from: number, to: number): Promise<{ text: string; sha: string } | { problem: string }>;
  ask(question: string, answer: (text: string) => void): void;
  notice(text: string): void;
}

let host: RepoSnippetHost | undefined;

export function connectRepoSnippets(next: RepoSnippetHost): void {
  host = next;
}

interface RepositoryRow extends JumpRow {
  name: string;
}

const showRepositories = StateEffect.define<readonly RepositoryRow[] | null>();

const shownRepositories = StateField.define<readonly RepositoryRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showRepositories)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createRepositories : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showRepositories.of(null) });
  view.focus();
}

/** Puts the fence on lines of its own at the caret: a line break before it when text comes before the caret on its line, and after it when text follows. */
function insert(view: EditorView, fence: string): void {
  const at = view.state.selection.main.head;
  const line = view.state.doc.lineAt(at);
  const before = at > line.from ? "\n" : "";
  const after = at < line.to ? "\n" : "";
  view.dispatch({ changes: { from: at, insert: `${before}${fence}${after}` }, selection: { anchor: at + before.length + fence.length }, userEvent: "input" });
}

async function fromRepository(view: EditorView, on: RepoSnippetHost, repository: string): Promise<void> {
  const picked = await on.pick(repository);
  if (picked.problem !== undefined) return on.notice(picked.problem);
  const path = picked.path;
  if (path === undefined) return;
  on.ask("Lines, such as 10-20", (typed) => {
    const range = linesRange(typed);
    if (!range) return on.notice("Type the lines as 10-20, or one line as 7.");
    const [from, to] = range;
    void on.read(repository, path, from, to).then((lines) => {
      if ("problem" in lines) return on.notice(lines.problem);
      insert(view, snippetFence({ repository, path, from, to, text: lines.text, sha: lines.sha }));
    });
  });
}

function createRepositories(view: EditorView): Panel {
  return jumpListPanel<RepositoryRow>(view, {
    placeholder: "Filter repositories",
    label: "Repositories",
    rows: (state) => state.field(shownRepositories) ?? [],
    none: "No repositories",
    noMatch: "No matching repositories",
    stale: (update) => update.startState.field(shownRepositories) !== update.state.field(shownRepositories),
    jump: (row) => {
      close(view);
      if (host) void fromRepository(view, host, row.name);
    },
    close: () => close(view),
  });
}

/** Insert Snippet from Repository…: a repository, then a file in it, then its lines. */
export const insertRepoSnippet: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.list().then((names) => {
    if (names.length === 0) return current.notice("Add a repository in Settings, General first.");
    const only = names.length === 1 ? names[0] : undefined;
    if (only !== undefined) return void fromRepository(view, current, only);
    view.dispatch({ effects: showRepositories.of(names.map((name) => ({ name, text: name }))) });
    getPanel(view, createRepositories)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const repoSnippetPanels = [shownRepositories];
