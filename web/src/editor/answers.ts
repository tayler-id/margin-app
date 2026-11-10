import { type EditorState, type Extension, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import type { CalcRegion } from "../bridge/protocol";
import { plainOf, run, totalOf, type Env, type Run, type Value } from "../calc/evaluate";
import rates from "../calc/rates.json";
import { scopesOf, type Scope } from "../calc/scope";
import { calcOf } from "../flavors/front-matter";

/** One line's answer: as shown, as a plain number, the hover text, and whether it only says why there is none. */
export interface Answer {
  readonly text: string;
  readonly plain: string;
  readonly title: string;
  readonly reason: boolean;
  /** A declaration or rate line, whose answer the plain text export leaves off. */
  readonly declared?: true;
}

/** The answers of a note's calc scopes by line index, and each scope with its column width in characters. */
export interface Sheet {
  readonly answers: ReadonlyMap<number, Answer>;
  readonly scopes: readonly (Scope & { readonly width: number })[];
  /** The values a total adds: answers, without declarations, totals or a line another reads through `prev`. */
  readonly counted: ReadonlyMap<number, Value>;
  readonly env?: Env;
  /** The evaluation behind these answers, which the next one starts from after an edit. */
  readonly run?: Run;
  /** Whether the text says "calc" anywhere, without which no edit away from it can make a scope. */
  readonly mentions?: true;
}

const empty: Sheet = { answers: new Map(), scopes: [], counted: new Map() };
const fallback: CalcRegion = { locale: "en-US", timeZone: "UTC", decimal: ".", group: "," };

/** A region WebKit's Intl can read, so a tag it does not know falls back to en-US rather than stopping every answer. */
function envOf(region: CalcRegion): Env {
  const locale = (() => {
    try {
      return Intl.getCanonicalLocales(region.locale)[0] ?? fallback.locale;
    } catch {
      return fallback.locale;
    }
  })();
  const zone = (() => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: region.timeZone });
      return region.timeZone;
    } catch {
      return fallback.timeZone;
    }
  })();
  return { locale, zone, format, marks: { group: region.group, decimal: region.decimal }, rates };
}

/** Every answer in the text's calc scopes. The column is as wide as the scope's widest answer, from 8 to 30 characters. */
export function sheetOf(text: string, region: CalcRegion, definitions = "", previous?: { readonly sheet: Sheet; readonly from: number }): Sheet {
  // Most notes hold no calculation, so they skip the scope scan.
  if (!text.includes("calc")) return empty;
  const scopes = scopesOf(text, calcOf(text));
  if (scopes.length === 0) return { ...empty, mentions: true };
  const lines = text.split("\n");
  const env: Env = definitions === "" ? envOf(region) : { ...envOf(region), definitions };
  const before = previous?.sheet.run;
  const evaluated = run(lines, scopes, env, before === undefined ? undefined : { run: before, from: previous?.from ?? 0 });
  const results = evaluated.results;
  const answers = new Map<number, Answer>();
  const counted = new Map<number, Value>();
  const used = new Set<number>();
  for (const [line, result] of results.entries()) {
    if (result.kind === "answer") {
      counted.set(line, result.value);
      for (const read of result.uses) used.add(read);
    }
    // A line the run kept from the one before keeps its answer, so a keystroke formats only the lines it read again.
    const kept = before !== undefined && before.results[line] === result ? previous?.sheet.answers.get(line) : undefined;
    if (kept !== undefined) {
      answers.set(line, kept);
      continue;
    }
    if (result.kind === "none") {
      if (result.reason !== undefined) answers.set(line, { text: result.reason, plain: "", title: result.reason, reason: true });
      continue;
    }
    const dated = result.kind !== "assign" || !result.rate ? result.asOf : undefined;
    const title = dated === undefined ? result.shown : `${result.shown}, at the exchange rates of ${dated}`;
    answers.set(line, { text: result.shown, plain: plainOf(result.value, env), title, reason: false, ...(result.kind === "assign" ? { declared: true as const } : {}) });
  }
  const widths = scopes.map((scope) => {
    let widest = 0;
    for (let line = scope.from; line < scope.to; line += 1) widest = Math.max(widest, answers.get(line)?.text.length ?? 0);
    return { ...scope, width: Math.min(Math.max(widest, 8), 30) };
  });
  for (const line of used) counted.delete(line);
  return { answers, scopes: widths, counted, env, run: evaluated, mentions: true };
}

/** The footer's total: the selected lines' under Selection, or else the caret's scope's under Total, or null. */
export function footerTotal(state: EditorState): { readonly label: "Total" | "Selection"; readonly text: string } | null {
  const found = state.field(sheet, false);
  if (found === undefined || found.env === undefined || found.counted.size === 0) return null;
  const range = state.selection.main;
  const lineOf = (at: number) => state.doc.lineAt(at).number - 1;
  let from: number;
  let to: number;
  if (range.empty) {
    const scope = found.scopes.find((each) => lineOf(range.head) >= each.from && lineOf(range.head) < each.to);
    if (scope === undefined) return null;
    from = scope.from;
    to = scope.to;
  } else {
    from = lineOf(range.from);
    to = lineOf(range.to) + 1;
  }
  const values = [...found.counted].filter(([line]) => line >= from && line < to).map(([, value]) => value);
  const text = totalOf(values, found.env);
  return text === undefined ? null : { label: range.empty ? "Total" : "Selection", text };
}

/** Lines with their answers in Soulver's `expression | answer` layout, the bars lined up after the longest answered line. */
export function withAnswers(lines: readonly { readonly text: string; readonly answer?: Answer }[]): string {
  const answered = lines.filter((line) => line.answer !== undefined && !line.answer.reason);
  const wide = Math.max(0, ...answered.map((line) => line.text.length));
  return lines.map((line) => (line.answer === undefined || line.answer.reason ? line.text : `${line.text.padEnd(wide)} | ${line.answer.text}`)).join("\n");
}

let region: CalcRegion = fallback;
/** Settings' defaults for notation and decimal places (M14.22). */
let format: Env["format"] = { notation: true };
/** The definitions note's text, empty when none is picked (M14.13). */
let definitions = "";

/** The note's answers in the region and with the definitions native last sent, for the preview and the exports. */
export const sheetFor = (text: string): Sheet => sheetOf(text, region, definitions);

/** The note as plain text with each scope's answers in `expression | answer` lines, and no answer on a declaration (M14.16). */
export function plainWithAnswers(text: string): string {
  const found = sheetFor(text);
  const lines = text.split("\n");
  const out = [...lines];
  for (const scope of found.scopes) {
    const part = lines.slice(scope.from, scope.to).map((line, index) => {
      const answer = found.answers.get(scope.from + index);
      return { text: line, ...(answer === undefined || answer.declared ? {} : { answer }) };
    });
    withAnswers(part)
      .split("\n")
      .forEach((line, index) => {
        out[scope.from + index] = line;
      });
  }
  return out.join("\n");
}
let copy: (text: string) => void = () => {};
const regionChanged = StateEffect.define<null>();

/** The note's answers, measured as `calc-evaluate` for the perf probe, which clears each measure. */
function measuredSheet(text: string, previous?: { readonly sheet: Sheet; readonly from: number }): Sheet {
  const start = performance.now();
  const found = sheetOf(text, region, definitions, previous);
  if (found.scopes.length > 0) {
    performance.measure("calc-evaluate", { start });
    performance.clearMeasures("calc-evaluate");
  }
  return found;
}

const sheet = StateField.define<Sheet>({
  create: (state) => measuredSheet(state.doc.toString()),
  update: (value, tr) => {
    if (tr.effects.some((effect) => effect.is(regionChanged))) return measuredSheet(tr.state.doc.toString());
    if (!tr.docChanged) return value;
    // A note that never said "calc" gains a scope only where an edit wrote it, so a 1 MB note of prose is not copied on each keystroke.
    if (value.mentions === undefined) {
      let wrote = false;
      tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
        wrote ||= tr.state.doc.sliceString(Math.max(0, fromB - 3), Math.min(tr.state.doc.length, toB + 3)).includes("calc");
      });
      if (!wrote) return value;
    }
    // Lines above the first one an edit touched read the same, so evaluation starts again there.
    let from = Number.POSITIVE_INFINITY;
    tr.changes.iterChangedRanges((fromA) => {
      from = Math.min(from, tr.startState.doc.lineAt(fromA).number - 1);
    });
    return measuredSheet(tr.state.doc.toString(), { sheet: value, from });
  },
});

class AnswerWidget extends WidgetType {
  constructor(readonly answer: Answer) {
    super();
  }

  override eq(other: AnswerWidget): boolean {
    return other.answer.text === this.answer.text && other.answer.title === this.answer.title && other.answer.reason === this.answer.reason;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = this.answer.reason ? "cm-answer cm-answer-reason" : "cm-answer";
    span.textContent = this.answer.text;
    span.title = this.answer.title;
    if (!this.answer.reason) {
      span.setAttribute("role", "button");
      span.addEventListener("click", (event) => {
        event.preventDefault();
        copy(this.answer.text);
        span.textContent = "Copied";
        window.setTimeout(() => {
          span.textContent = this.answer.text;
        }, 1000);
      });
    }
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function decorationsOf(state: EditorState): DecorationSet {
  const { answers, scopes } = state.field(sheet);
  const builder = new RangeSetBuilder<Decoration>();
  for (const scope of scopes) {
    const column = Decoration.line({ class: "cm-calc", attributes: { style: `--answer-width: ${scope.width}ch` } });
    for (let index = scope.from; index < Math.min(scope.to, state.doc.lines); index += 1) {
      const line = state.doc.line(index + 1);
      builder.add(line.from, line.from, column);
      const answer = answers.get(index);
      if (answer !== undefined) builder.add(line.to, line.to, Decoration.widget({ widget: new AnswerWidget(answer), side: 1 }));
    }
  }
  return builder.finish();
}

/** The answer column beside each line of a calc scope (M14.14). Answers never enter the text. */
export const answerColumn: Extension = [sheet, EditorView.decorations.compute([sheet], decorationsOf)];

/**
 * Native's settings for answers, which arrive together, the definitions note, and how a copy
 * reaches the pasteboard. A view gets its answers again after either of the first two.
 */
export function configureAnswers(next: { settings?: { readonly region: CalcRegion; readonly format: Env["format"] }; definitions?: string; copy?: (text: string) => void }, view?: EditorView): void {
  if (next.copy !== undefined) copy = next.copy;
  if (next.settings !== undefined) ({ region, format } = next.settings);
  if (next.definitions !== undefined) definitions = next.definitions;
  if (next.settings !== undefined || next.definitions !== undefined) view?.dispatch({ effects: regionChanged.of(null) });
}

const caretLine = (view: EditorView) => view.state.doc.lineAt(view.state.selection.main.head).number - 1;

/** Copy Answer, ⌥⇧⌘C: the answer on the caret's line as shown. */
export function copyAnswer(view: EditorView): boolean {
  const answer = view.state.field(sheet, false)?.answers.get(caretLine(view));
  if (answer === undefined || answer.reason) return false;
  copy(answer.text);
  return true;
}

/** Copy Unformatted Answer: the number without separators, units or notation. */
export function copyUnformattedAnswer(view: EditorView): boolean {
  const answer = view.state.field(sheet, false)?.answers.get(caretLine(view));
  if (answer === undefined || answer.reason) return false;
  copy(answer.plain);
  return true;
}

/** Copy with Answers: the selected lines, or the caret's whole scope, as `expression | answer` lines. */
export function copyWithAnswers(view: EditorView): boolean {
  const found = view.state.field(sheet, false);
  if (found === undefined) return false;
  const { doc, selection } = view.state;
  const range = selection.main;
  let from: number;
  let to: number;
  if (range.empty) {
    const scope = found.scopes.find((each) => caretLine(view) >= each.from && caretLine(view) < each.to);
    if (scope === undefined) return false;
    from = scope.from;
    to = scope.to;
  } else {
    from = doc.lineAt(range.from).number - 1;
    to = doc.lineAt(range.to).number;
  }
  const lines = [];
  for (let index = from; index < Math.min(to, doc.lines); index += 1) {
    const answer = found.answers.get(index);
    lines.push({ text: doc.line(index + 1).text, ...(answer === undefined ? {} : { answer }) });
  }
  copy(withAnswers(lines));
  return true;
}

/** Insert Answer: appends ` // 1,850` to the caret's line, which the `//` keeps out of later sums. */
export function insertAnswer(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const answer = view.state.field(sheet, false)?.answers.get(caretLine(view));
  if (answer === undefined || answer.reason) return false;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  view.dispatch({ changes: { from: line.to, insert: ` // ${answer.text}` }, userEvent: "input.answer" });
  return true;
}
