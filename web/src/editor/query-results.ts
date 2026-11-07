import { isolateHistory } from "@codemirror/commands";
import { Prec, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import type { QueryReply } from "../bridge/protocol";
import { resultCSV, resultLine, resultTable } from "../schema/results";

export interface ResultHost {
  cancel(connection: string): void;
  copy(text: string): void;
}

let host: ResultHost | undefined;

export function connectResults(next: ResultHost): void {
  host = next;
}

interface Held {
  id: number;
  /** The start of the block's body, so a second run replaces this one. */
  block: number;
  connection: string;
  /** Nil while the run goes on. */
  reply?: QueryReply;
}

const place = StateEffect.define<{ at: number; held: Held }>({ map: ({ at, held }, changes) => ({ at: changes.mapPos(at), held }) });
const land = StateEffect.define<{ id: number; reply: QueryReply }>();
const drop = StateEffect.define<number>();

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, act: () => void): HTMLButtonElement {
  const node = element("button", "cm-query-button", label);
  node.type = "button";
  node.addEventListener("click", act);
  return node;
}

function tableOf({ columns, rows }: QueryReply): HTMLElement {
  const table = element("table", "");
  const head = element("tr", "");
  head.append(...columns.map((name) => element("th", "", name)));
  const thead = element("thead", "");
  thead.append(head);
  const body = element("tbody", "");
  for (const row of rows) {
    const line = element("tr", "");
    for (const value of row) line.append(value === null ? element("td", "cm-query-null", "NULL") : element("td", "", value));
    body.append(line);
  }
  table.append(thead, body);
  const scroller = element("div", "cm-query-scroll");
  scroller.append(table);
  return scroller;
}

class Result extends WidgetType {
  constructor(readonly held: Held) {
    super();
  }

  override eq(other: Result): boolean {
    return other.held === this.held;
  }

  override get estimatedHeight(): number {
    return this.held.reply ? 220 : 32;
  }

  toDOM(view: EditorView): HTMLElement {
    const { held } = this;
    const { reply } = held;
    // CodeMirror cannot measure a block widget's margins, and a click below one would land a line off, so the gap is this wrapper's padding.
    const block = element("div", "cm-query-block");
    const root = element("div", "cm-query-result");
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Query result");
    block.append(root);
    const head = element("div", "cm-query-head");
    head.append(element("span", "cm-query-line", reply ? resultLine(reply) : "Running. Esc stops it."));
    root.append(head);
    if (!reply) return block;
    const hasRows = reply.columns.length > 0;
    if (hasRows && !view.state.readOnly) head.append(button("Insert as Table", () => insertTable(view, held.id, reply)));
    if (hasRows) head.append(button("Copy as CSV", () => host?.copy(resultCSV(reply))));
    head.append(button("Close", () => view.dispatch({ effects: drop.of(held.id) })));
    if (hasRows) root.append(tableOf(reply));
    return block;
  }

  /** The widget keeps its own clicks and scrolling, so the caret stays where the user left it. */
  override ignoreEvent(): boolean {
    return true;
  }
}

const widgetAt = (at: number, held: Held) => Decoration.widget({ widget: new Result(held), block: true, side: 1, held }).range(at);

function each(results: DecorationSet, visit: (from: number, held: Held) => void): void {
  results.between(0, Number.MAX_SAFE_INTEGER, (from, _to, value) => visit(from, (value.spec as { held: Held }).held));
}

const results = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(place)) {
        const { at, held } = effect.value;
        next = next.update({ filter: (_from, _to, one) => (one.spec as { held: Held }).held.block !== held.block, add: [widgetAt(at, held)] });
      } else if (effect.is(drop)) {
        next = next.update({ filter: (_from, _to, one) => (one.spec as { held: Held }).held.id !== effect.value });
      } else if (effect.is(land)) {
        const { id, reply } = effect.value;
        const updated: { at: number; held: Held }[] = [];
        each(next, (at, held) => {
          if (held.id === id) updated.push({ at, held: { ...held, reply } });
        });
        next = next.update({ filter: (_from, _to, one) => (one.spec as { held: Held }).held.id !== id, add: updated.map(({ at, held }) => widgetAt(at, held)) });
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

let nextRun = 1;

/** Puts "Running" under a block, and answers the id its reply lands with. */
export function startResult(view: EditorView, at: number, block: number, connection: string): number {
  const id = nextRun;
  nextRun += 1;
  view.dispatch({ effects: place.of({ at, held: { id, block, connection } }) });
  return id;
}

/** A reply for a note the user has left finds no widget, and goes nowhere. */
export function finishResult(view: EditorView, id: number, reply: QueryReply): void {
  view.dispatch({ effects: land.of({ id, reply }) });
}

function positionOf(state: EditorState, id: number): number | undefined {
  let found: number | undefined;
  each(state.field(results), (at, held) => {
    if (held.id === id) found = at;
  });
  return found;
}

function insertTable(view: EditorView, id: number, reply: QueryReply): void {
  const at = positionOf(view.state, id);
  if (at === undefined) return;
  view.dispatch({ changes: { from: at, insert: `\n\n${resultTable(reply).trimEnd()}` }, effects: drop.of(id), annotations: isolateHistory.of("full"), userEvent: "input" });
}

/** Esc stops a run in progress, and otherwise stays native's. */
function stopRun(view: EditorView): boolean {
  let stopped = false;
  each(view.state.field(results), (_at, held) => {
    if (held.reply) return;
    host?.cancel(held.connection);
    stopped = true;
  });
  return stopped;
}

export const queryResults: Extension = [results, Prec.highest(keymap.of([{ key: "Escape", run: stopRun }]))];
