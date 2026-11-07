import { Facet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, hoverTooltip, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { sqlOf } from "../flavors/front-matter";
import { defaultDialect, type Dialect } from "../schema/dialects";
import type { SchemaModel, Statement } from "../schema/model";
import { parseSchema } from "../schema/parse";
import { checkSchema } from "../schema/rules";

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

const hasSchema = ({ statements }: SchemaModel): boolean => statements.some(({ kind }) => kind === "table" || kind === "index" || kind === "addConstraint" || kind === "enum");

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
  for (const one of model.statements) {
    if (one.kind === "unknown") marks.push({ ...firstLine(note, one), severity: "info", title: "Not checked", explanation: one.reason });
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

const setMarks = StateEffect.define<readonly SchemaMark[]>();

interface Decorated {
  marks: DecorationSet;
  lines: DecorationSet;
}

function decorate(state: EditorView["state"], found: readonly SchemaMark[]): Decorated {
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
  };
}

const decorations = StateField.define<Decorated>({
  create: () => ({ marks: Decoration.none, lines: Decoration.none }),
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setMarks)) return decorate(transaction.state, effect.value);
    if (!transaction.docChanged) return value;
    return { marks: value.marks.map(transaction.changes), lines: value.lines.map(transaction.changes) };
  },
  provide: (field) => [EditorView.decorations.from(field, ({ marks }) => marks), EditorView.decorations.from(field, ({ lines }) => lines)],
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
      const start = performance.now();
      const found = schemaMarks(state.doc.toString(), state.facet(fallbackDialect));
      performance.measure("schema-check", { start });
      performance.clearMeasures("schema-check");
      this.view.dispatch({ effects: setMarks.of(found) });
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
