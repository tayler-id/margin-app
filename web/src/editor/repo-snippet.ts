import { StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { AffectedRow } from "../bridge/protocol";
import { allFences } from "../schema/blocks";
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

/**
 * The repository and path as an origin writes them, each part escaped on its own, so a `#` or a `%`
 * in a name reads back once and a slash still parts the folders (M36.F3).
 */
function originPath(repository: string, path: string): string {
  return [repository, ...path.split("/")].map(encodeURIComponent).join("/");
}

/** The snippet as a fence: its language, `origin=` with the repository, path and lines, and `sha=`. */
export function snippetFence({ repository, path, from, to, text, sha }: Snippet): string {
  const where = `${originPath(repository, path)}#L${from}-L${to}`;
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

/** A snippet fence in a note: its offsets from the opening line's start to the closing line's end, its three parts, and what its origin names. */
export interface SnippetBlock {
  from: number;
  to: number;
  open: string;
  body: string;
  close: string;
  origin: { repository: string; path: string; from: number; to: number };
  sha: string;
}

/** What `origin=` names, with its percent escapes decoded, or nothing when it names no file and lines. */
function originOf(text: string): SnippetBlock["origin"] | undefined {
  const match = /^([^/#]+)\/([^#]+)#L(\d+)(?:-L(\d+))?$/.exec(text);
  if (!match) return undefined;
  const from = Number(match[3]);
  const to = match[4] === undefined ? from : Number(match[4]);
  if (from < 1 || from > to) return undefined;
  try {
    return { repository: decodeURIComponent(match[1] ?? ""), path: decodeURIComponent(match[2] ?? ""), from, to };
  } catch {
    return undefined;
  }
}

/**
 * The snippet fence the caret is in, from its opening line through its closing one, when its info
 * string holds `origin=` and `sha=`. A fence with no closing line is left alone, since a proposal
 * over it would reach the end of the note.
 */
export function snippetAt(note: string, at: number): SnippetBlock | undefined {
  for (const fence of allFences(note)) {
    if (fence.to >= note.length) continue;
    const from = note.lastIndexOf("\n", fence.from - 2) + 1;
    const closeEnd = note.indexOf("\n", fence.to);
    const to = closeEnd === -1 ? note.length : closeEnd;
    if (at < from || at > to) continue;
    const strip = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);
    const open = strip(note.slice(from, fence.from - 1));
    const origin = /(?:^|\s)origin=(\S+)/.exec(open)?.[1];
    const sha = /(?:^|\s)sha=([0-9a-fA-F]+)(?:\s|$)/.exec(open)?.[1];
    const named = origin === undefined ? undefined : originOf(origin);
    if (named === undefined || sha === undefined) return undefined;
    const inside = note.slice(fence.from, fence.to);
    return { from, to, open, body: strip(inside.endsWith("\n") ? inside.slice(0, -1) : inside), close: strip(note.slice(fence.to, to)), origin: named, sha };
  }
  return undefined;
}

/** The snippet with its source's lines and their hash, keeping its fence and the rest of its info string. */
export function updatedSnippet(block: SnippetBlock, lines: { text: string; sha: string }): string {
  const open = block.open.replace(/(^|\s)sha=[0-9a-fA-F]+/, `$1sha=${lines.sha}`);
  return `${open}\n${lines.text}\n${block.close}`;
}

export interface AffectedJumpRow extends JumpRow {
  id: string;
  line: number;
  source: string;
}

const happened: Readonly<Record<AffectedRow["kind"], string>> = {
  changed: "Changed",
  gone: "File gone",
  lines: "Lines gone",
  link: "Link to a gone file",
  repository: "Not connected",
};

/** One row per snippet or link, under its note's folder and title, led by what happened to its source. */
export function affectedRows(rows: readonly AffectedRow[]): AffectedJumpRow[] {
  return rows.map((row) => {
    const slash = row.note.lastIndexOf("/");
    return { id: row.note, line: row.line, source: row.source, text: row.origin, lead: happened[row.kind], group: slash === -1 ? row.title : `${row.note.slice(0, slash)}/${row.title}` };
  });
}

/** What the command asks of native and of the palette, so this module loads with no DOM. */
export interface RepoSnippetHost {
  list(): Promise<string[]>;
  pick(repository: string): Promise<{ path?: string; problem?: string }>;
  read(repository: string, path: string, from: number, to: number): Promise<{ text: string; sha: string } | { problem: string }>;
  ask(question: string, answer: (text: string) => void): void;
  notice(text: string): void;
  affected(): Promise<AffectedRow[]>;
  openAffected(id: string, line: number, text: string): void;
  /** Puts a change in the note as a proposal from the origin, or says why it could not. */
  propose(from: number, to: number, text: string, origin: string): string | null;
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

const showAffected = StateEffect.define<readonly AffectedJumpRow[] | null>();

const shownAffected = StateField.define<readonly AffectedJumpRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showAffected)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createAffected : null)),
});

function closeAffected(view: EditorView): void {
  view.dispatch({ effects: showAffected.of(null) });
  view.focus();
}

function createAffected(view: EditorView): Panel {
  return jumpListPanel<AffectedJumpRow>(view, {
    placeholder: "Filter affected docs",
    label: "Affected docs",
    rows: (state) => state.field(shownAffected) ?? [],
    none: "Every snippet matches its source",
    noMatch: "No matching snippets",
    stale: (update) => update.startState.field(shownAffected) !== update.state.field(shownAffected),
    jump: (row) => {
      closeAffected(view);
      host?.openAffected(row.id, row.line, row.source);
    },
    close: () => closeAffected(view),
  });
}

/** Affected Docs…: every snippet whose source changed or went, and every `repo:` link whose file went. */
export const affectedDocs: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.affected().then((rows) => {
    view.dispatch({ effects: showAffected.of(affectedRows(rows)) });
    getPanel(view, createAffected)?.dom.querySelector("input")?.focus();
  });
  return true;
};

/** Update Snippet: proposes the source's current lines and hash for the snippet the caret is in. */
export const updateSnippet: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  const block = snippetAt(view.state.doc.toString(), view.state.selection.main.head);
  if (block === undefined) {
    current.notice("Put the caret in a snippet from a repository.");
    return true;
  }
  const { repository, path, from, to } = block.origin;
  void current.read(repository, path, from, to).then((lines) => {
    if ("problem" in lines) return current.notice(lines.problem);
    if (lines.sha === block.sha.toLowerCase() && lines.text === block.body) return current.notice("This snippet matches its source.");
    // The note may have changed while native read, so the fence is found again where the caret is.
    const now = snippetAt(view.state.doc.toString(), view.state.selection.main.head);
    if (now === undefined || now.open !== block.open) return current.notice("The snippet changed while Margin read its source. Run Update Snippet again.");
    const refused = current.propose(now.from, now.to, updatedSnippet(now, lines), `${originPath(repository, path)}#L${from}-L${to}`);
    if (refused !== null) current.notice(refused);
  });
  return true;
};

export const repoSnippetPanels = [shownRepositories, shownAffected];
