import { Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import type { CodeReply } from "../bridge/protocol";

// M35.3: a code block's output, drawn under the block as a widget that never enters the note.

let stopRun: ((run: number) => void) | undefined;

export function connectCodeResults(stop: (run: number) => void): void {
  stopRun = stop;
}

/** The line over a run: its exit status and time, how it was stopped, or why it did not run. */
/** A test block's run reads Passed or Failed by its exit status (M35.4). */
export function codeLine(reply: CodeReply, test = false): string {
  if ("problem" in reply) return reply.problem;
  if (reply.stopped === "clock") return `Stopped after ${Math.round(reply.ms / 1000)} s`;
  const time = reply.ms < 1000 ? `${reply.ms} ms` : `${(reply.ms / 1000).toFixed(1)} s`;
  if (reply.stopped === "user") return `Stopped · ${time}`;
  const exit = `Exit ${reply.status ?? 0} · ${time}`;
  if (!test) return exit;
  return reply.status === 0 ? `Passed · ${time}` : `Failed · ${exit}`;
}

interface Held {
  /** The run's number, which Stop sends native. */
  id: number;
  /** The start of the block's body, so a second run replaces this one. */
  block: number;
  /** A test block's run, which reads Passed or Failed. */
  test: boolean;
  /** Nil while the run goes on. */
  reply?: CodeReply;
}

const place = StateEffect.define<{ at: number; held: Held }>({ map: ({ at, held }, changes) => ({ at: changes.mapPos(at), held }) });
const land = StateEffect.define<{ id: number; reply: CodeReply }>();
const drop = StateEffect.define<number>();

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function section(kicker: string, className: string, text: string): HTMLElement {
  const part = element("div", "cm-code-section");
  part.append(element("div", "cm-code-kicker", kicker), element("pre", className, text));
  return part;
}

class Result extends WidgetType {
  constructor(readonly held: Held) {
    super();
  }

  override eq(other: Result): boolean {
    return other.held === this.held;
  }

  override get estimatedHeight(): number {
    return this.held.reply ? 120 : 32;
  }

  toDOM(view: EditorView): HTMLElement {
    const { held } = this;
    const { reply } = held;
    // As for a query's result, the gap under the block is this wrapper's padding.
    const block = element("div", "cm-query-block");
    const root = element("div", "cm-query-result");
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", "Code result");
    block.append(root);
    const head = element("div", "cm-query-head");
    head.append(element("span", "cm-query-line", reply ? codeLine(reply, held.test) : "Running. Esc stops it."));
    root.append(head);
    if (!reply) return block;
    const close = element("button", "cm-query-button", "Close");
    close.type = "button";
    close.addEventListener("click", () => view.dispatch({ effects: drop.of(held.id) }));
    head.append(close);
    if ("problem" in reply) return block;
    if (reply.stdout !== "") root.append(section("Output", "cm-code-out", reply.stdout));
    if (reply.stderr !== "") root.append(section("Errors", "cm-code-err", reply.stderr));
    if (reply.stdoutCut || reply.stderrCut) root.append(element("p", "cm-code-cut", "Output cut at 256 KB."));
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

/** Puts "Running" under a block, and answers the run's number, which its reply lands with. */
export function startCodeResult(view: EditorView, at: number, block: number, test = false): number {
  const id = nextRun;
  nextRun += 1;
  view.dispatch({ effects: place.of({ at, held: { id, block, test } }) });
  return id;
}

/** A reply for a note the user has left finds no widget, and goes nowhere. */
export function finishCodeResult(view: EditorView, id: number, reply: CodeReply): void {
  view.dispatch({ effects: land.of({ id, reply }) });
}

/** Esc stops each run going on, and otherwise stays with whoever else holds it. */
function stopRuns(view: EditorView): boolean {
  let stopped = false;
  each(view.state.field(results), (_at, held) => {
    if (held.reply) return;
    stopRun?.(held.id);
    stopped = true;
  });
  return stopped;
}

export const codeResults: Extension = [results, Prec.highest(keymap.of([{ key: "Escape", run: stopRuns }]))];
