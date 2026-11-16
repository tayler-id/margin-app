import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { load } from "js-yaml";
import { frontMatterOf } from "../flavors/front-matter";
import { checkFrontMatter, parseSchemaMap, type SchemaProblem, schemaPathFor } from "./frontmatter-schema";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.53: Check Front Matter lists what in the note's front matter breaks its schema.

export interface ProblemRow extends JumpRow {
  line: number;
}

/**
 * One row per problem: its key path, or "Front matter" for the whole, and what is wrong, at the
 * line of its top key in the front matter, or at the front matter's first line for a key it lacks.
 */
export function problemRows(text: string, problems: readonly SchemaProblem[]): ProblemRow[] {
  const lines = (frontMatterOf(text)?.body ?? "").split(/\r?\n/);
  return problems.map((problem) => {
    const top = /^[^.[]*/.exec(problem.path)?.[0] ?? "";
    const key = top.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const at = top === "" ? -1 : lines.findIndex((line) => new RegExp(`^(["']?)${key}\\1[ \\t]*:`).test(line));
    return { text: problem.path === "" ? "Front matter" : problem.path, detail: problem.message, line: at === -1 ? 1 : at + 2 };
  });
}

/** A file in the notes folder as native reads it: its text, that there is none, or why it could not be read. */
export type ProjectFile = { text: string } | { missing: true } | { problem: string };

/** What the command asks of native and the page. */
export interface FrontMatterHost {
  readFile(path: string): Promise<ProjectFile>;
  noteId(): string;
  notice(text: string): void;
}

let host: FrontMatterHost | undefined;

export function connectFrontMatter(next: FrontMatterHost): void {
  host = next;
}

interface Shown {
  rows: readonly ProblemRow[];
  note: string;
}

const showProblems = StateEffect.define<Shown | null>();

const shownProblems = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showProblems)) shown = effect.value;
    return shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createProblems : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showProblems.of(null) });
  view.focus();
}

function createProblems(view: EditorView): Panel {
  return jumpListPanel<ProblemRow>(view, {
    placeholder: "Filter problems",
    label: "Front matter problems",
    rows: (state) => state.field(shownProblems)?.rows ?? [],
    none: "No problems",
    noMatch: "No matching problems",
    note: (state) => state.field(shownProblems)?.note ?? "",
    stale: (update) => update.startState.field(shownProblems) !== update.state.field(shownProblems),
    jump: (row) => {
      const line = view.state.doc.line(Math.min(row.line, view.state.doc.lines));
      view.dispatch({ effects: showProblems.of(null), selection: { anchor: line.from }, scrollIntoView: true });
      view.focus();
    },
    close: () => close(view),
  });
}

function yamlOf(text: string): unknown {
  try {
    return load(text);
  } catch {
    return undefined;
  }
}

/** The schema's path for the note, from its own `$schema` or `.margin/frontmatter.json`, or what to say instead. */
async function schemaFor(data: unknown, current: FrontMatterHost): Promise<{ path: string } | { said: string }> {
  const own = schemaPathFor(data, current.noteId(), []);
  if (own !== null) return { path: own };
  const map = await current.readFile(".margin/frontmatter.json");
  if ("problem" in map) return { said: map.problem };
  const parsed = "text" in map ? parseSchemaMap(map.text) : { entries: [] };
  if ("problem" in parsed) return { said: parsed.problem };
  const matched = schemaPathFor({}, current.noteId(), parsed.entries);
  return matched === null ? { said: "No schema names this note. Add $schema to its front matter, or a glob to .margin/frontmatter.json." } : { path: matched };
}

async function check(view: EditorView, current: FrontMatterHost): Promise<void> {
  const text = view.state.doc.toString();
  const front = frontMatterOf(text);
  if (front === null || front.kind !== "yaml") return current.notice("This note has no YAML front matter.");
  const data = yamlOf(front.body);
  if (data === undefined) return current.notice("This note's front matter is not YAML Margin can read.");
  const found = await schemaFor(data, current);
  if ("said" in found) return current.notice(found.said);
  const file = await current.readFile(found.path);
  if ("problem" in file) return current.notice(file.problem);
  if ("missing" in file) return current.notice(`No file at ${found.path}.`);
  const schema = yamlOf(file.text);
  if (schema === null || typeof schema !== "object" || Array.isArray(schema)) return current.notice(`${found.path} holds no schema Margin can read.`);
  // The note's own $schema points at the schema and is not one of its keys.
  const keys = data !== null && typeof data === "object" && !Array.isArray(data) ? Object.fromEntries(Object.entries(data).filter(([key]) => key !== "$schema")) : data;
  const { problems, skipped } = checkFrontMatter(keys, schema);
  if (problems.length === 0) return current.notice(`The front matter follows ${found.path}.`);
  const note = `Checked against ${found.path}.${skipped.length > 0 ? ` Not checked: ${skipped.join(", ")}.` : ""}`;
  view.dispatch({ effects: showProblems.of({ rows: problemRows(view.state.doc.toString(), problems), note }) });
  getPanel(view, createProblems)?.dom.querySelector("input")?.focus();
}

/** Check Front Matter: lists what in the note's front matter breaks its schema. */
export const checkFrontMatterCommand: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void check(view, current).catch(() => current.notice("Margin could not check the front matter."));
  return true;
};

export const frontMatterProblems = [shownProblems];
