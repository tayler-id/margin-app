import { type EditorState, Facet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, hoverTooltip, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { connectionOf, sqlOf } from "../flavors/front-matter";
import { sqlBlocks } from "../schema/blocks";
import { defaultDialect, type Dialect } from "../schema/dialects";
import type { SchemaModel, Statement } from "../schema/model";
import { parseSchema } from "../schema/parse";
import { checkSchema } from "../schema/rules";
import { runsCode } from "./device";
import { runSqlBlock } from "./query";

export interface SchemaMark {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  title: string;
  explanation: string;
}

const words: Readonly<Record<SchemaMark["severity"], string>> = { error: "Error", warning: "Warning", info: "Note" };
const strength: Readonly<Record<SchemaMark["severity"], number>> = { error: 2, warning: 1, info: 0 };

/** Long enough that typing never runs the check, and short enough to feel like it follows the text. */
const checkDelay = 400;

const hasSchema = ({ statements }: SchemaModel): boolean => statements.some(({ kind }) => kind === "table" || kind === "index" || kind === "alter" || kind === "enum");

/** A statement Margin keeps as written can run for pages, so only its first line is marked. */
function firstLine(note: string, one: Statement): { from: number; to: number } {
  const { from, to } = one.span;
  const line = note.indexOf("\n", from);
  return { from, to: line === -1 || line > to ? to : line };
}

/** What the editor marks in a note. A block of queries is no schema, so it shows nothing. */
export function schemaMarks(note: string, fallback: Dialect): SchemaMark[] {
  const { dialect, problem } = sqlOf(note, fallback);
  const model = parseSchema(note, dialect);
  if (!hasSchema(model)) return [];
  const marks: SchemaMark[] = checkSchema(model).map(({ span, severity, title, explanation }) => ({ ...span, severity, title, explanation }));
  // A pg_dump holds hundreds of statements kept as written, so each kind is marked once, with its count (M20-P3-4).
  const unread = new Map<string, { first: Statement; reason: string; count: number }>();
  for (const one of model.statements) {
    if (one.kind !== "unknown") continue;
    const kind = `${(/^\s*(\S+\s+\S+)/.exec(one.text)?.[1] ?? one.text).toUpperCase()} ${one.reason}`;
    const seen = unread.get(kind);
    if (seen) seen.count += 1;
    else unread.set(kind, { first: one, reason: one.reason, count: 1 });
  }
  for (const { first, reason, count } of unread.values()) {
    marks.push({ ...firstLine(note, first), severity: "info", title: "Not checked", explanation: count > 1 ? `${reason} The note holds ${count} like it, marked here once.` : reason });
  }
  const first = model.statements.find(({ kind }) => kind !== "remark");
  if (problem && first) marks.push({ ...firstLine(note, first), severity: "info", title: problem, explanation: "Set `sql:` in the front matter to a version Margin holds." });
  return marks.sort((a, b) => a.from - b.from);
}

const fallbackDialect = Facet.define<Dialect, Dialect>({ combine: (values) => values[0] ?? defaultDialect });

/** The dialect for a note whose front matter names none. */
export function schemaDefault(dialect: Dialect): Extension {
  return fallbackDialect.of(dialect);
}

/** The dialect Settings holds, for whoever reads a note's schema outside the check. */
export function schemaFallback(state: EditorState): Dialect {
  return state.facet(fallbackDialect);
}

const setMarks = StateEffect.define<{ found: readonly SchemaMark[]; runnable: readonly number[] }>();

interface Decorated {
  marks: DecorationSet;
  lines: DecorationSet;
  buttons: DecorationSet;
}

/** A block's Run, at the end of its opening fence. It puts the caret in the block and runs what ⌘↩ runs. */
class RunButton extends WidgetType {
  constructor(readonly body: number) {
    super();
  }

  override eq(other: RunButton): boolean {
    return other.body === this.body;
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-query-run";
    button.textContent = "Run";
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      view.dispatch({ selection: { anchor: this.body } });
      runSqlBlock(view);
    });
    return button;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** The start of each block's body, when the note names a connection to run it on. */
function runnableBlocks(note: string): number[] {
  return runsCode() && connectionOf(note) ? sqlBlocks(note).map(({ from }) => from) : [];
}

function decorate(state: EditorView["state"], found: readonly SchemaMark[], runnable: readonly number[]): Decorated {
  const strongest = new Map<number, SchemaMark["severity"]>();
  const length = state.doc.length;
  const inside = found.filter(({ from, to }) => to <= length && from < to);
  for (const { from, severity } of inside) {
    const line = state.doc.lineAt(from).from;
    const held = strongest.get(line);
    if (held === undefined || strength[severity] > strength[held]) strongest.set(line, severity);
  }
  return {
    marks: Decoration.set(inside.map((mark) => Decoration.mark({ class: "cm-schema-mark", found: mark }).range(mark.from, mark.to)), true),
    lines: Decoration.set([...strongest].map(([line, severity]) => Decoration.line({ class: `cm-schema-line cm-schema-line-${severity}` }).range(line)), true),
    buttons: Decoration.set(runnable.filter((body) => body > 0 && body <= length).map((body) => Decoration.widget({ widget: new RunButton(body), side: 1 }).range(body - 1)), true),
  };
}

const decorations = StateField.define<Decorated>({
  create: () => ({ marks: Decoration.none, lines: Decoration.none, buttons: Decoration.none }),
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setMarks)) return decorate(transaction.state, effect.value.found, effect.value.runnable);
    if (!transaction.docChanged) return value;
    return { marks: value.marks.map(transaction.changes), lines: value.lines.map(transaction.changes), buttons: value.buttons.map(transaction.changes) };
  },
  provide: (field) => [EditorView.decorations.from(field, ({ marks }) => marks), EditorView.decorations.from(field, ({ lines }) => lines), EditorView.decorations.from(field, ({ buttons }) => buttons)],
});

/** Runs the check after the delay, so a keystroke never waits on it. */
const checker = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;

    constructor(readonly view: EditorView) {
      this.schedule();
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.startState.facet(fallbackDialect) !== update.state.facet(fallbackDialect)) this.schedule();
    }

    schedule(): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.run(), checkDelay);
    }

    run(): void {
      const { state } = this.view;
      const note = state.doc.toString();
      const start = performance.now();
      const found = schemaMarks(note, state.facet(fallbackDialect));
      performance.measure("schema-check", { start });
      performance.clearMeasures("schema-check");
      this.view.dispatch({ effects: setMarks.of({ found, runnable: runnableBlocks(note) }) });
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

function tipFor(found: readonly SchemaMark[]): HTMLElement {
  const tip = document.createElement("div");
  tip.className = "cm-schema-tip";
  for (const { severity, title, explanation } of found) {
    const row = document.createElement("p");
    const word = document.createElement("span");
    word.className = "cm-schema-word";
    word.textContent = words[severity];
    const heading = document.createElement("span");
    heading.className = "cm-schema-title";
    heading.textContent = title;
    const why = document.createElement("span");
    why.className = "cm-schema-why";
    why.textContent = explanation;
    row.append(word, heading, why);
    tip.append(row);
  }
  return tip;
}

const tips = hoverTooltip((view, pos, side) => {
  const found: SchemaMark[] = [];
  let start = pos;
  let end = pos;
  view.state.field(decorations).marks.between(pos, pos, (from, to, value) => {
    if ((from === pos && side < 0) || (to === pos && side > 0)) return;
    found.push((value.spec as { found: SchemaMark }).found);
    start = Math.min(start, from);
    end = Math.max(end, to);
  });
  if (found.length === 0) return null;
  return { pos: start, end, above: true, create: () => ({ dom: tipFor(found) }) };
});

export const schemaCheck: Extension = [decorations, checker, tips];
