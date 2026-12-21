import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";

// M41.11: Complete as I Type. When typing pauses for 600 ms at the end of a paragraph of 3 or more
// words, native's on-device model writes the rest of the sentence, which shows as grey text after
// the caret. Tab takes it as one undo step. Any edit, click or caret move drops it.

/** What native is asked for and where the grey text goes. */
export interface CompleteHost {
  complete(text: string, heading: string): Promise<string>;
}

let host: CompleteHost | undefined;
let enabled = false;

export function connectComplete(next: CompleteHost): void {
  host = next;
}

/** Native turns it on with setAI, only with On this Mac chosen and the switch on. */
export function setCompletion(on: boolean): void {
  enabled = on;
}

export const pauseMs = 600;
const leastWords = 3;

interface Ghost {
  at: number;
  text: string;
}

const showGhost = StateEffect.define<Ghost>();

class GhostWidget extends WidgetType {
  constructor(private readonly text: string) {
    super();
  }

  override eq(other: GhostWidget): boolean {
    return other.text === this.text;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-ghost";
    span.textContent = this.text;
    // It is not the note's text until Tab takes it.
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

/** The grey text, which any edit or selection change drops. */
export const ghostField = StateField.define<Ghost | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(showGhost)) return effect.value;
    return tr.docChanged || tr.selection ? null : value;
  },
  provide: (field) => EditorView.decorations.from(field, (ghost) => (ghost ? Decoration.set([Decoration.widget({ widget: new GhostWidget(ghost.text), side: 1 }).range(ghost.at)]) : Decoration.none)),
});

/** Nodes the caret may not be in: code, front matter, a table and a heading's own line. */
const quiet = /^(FencedCode|CodeBlock|FrontMatter|Table|ATXHeading\d|SetextHeading\d)$/;

/** A note whose front matter says `ai: false` stays out of AI, as native's rule reads it. */
const keptOut = (doc: string) => /^---\n(?:.*\n)*?ai:\s*false\s*\n(?:.*\n)*?---\s*(?:\n|$)/.test(doc);

/**
 * What a completion at the caret reads: the paragraph up to the caret and the nearest heading above
 * it, when the caret is at the end of a paragraph of at least 3 words, outside code, front matter and
 * tables, in a note that is not kept out of AI. Null anywhere else.
 */
export function completionAt(state: EditorState): { at: number; text: string; heading: string } | null {
  const { main } = state.selection;
  if (!main.empty) return null;
  const at = main.head;
  const line = state.doc.lineAt(at);
  if (at !== line.to || line.text.trim() === "") return null;
  if (line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim() !== "") return null;
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(at, -1); node; node = node.parent) {
    if (quiet.test(node.name)) return null;
  }
  if (keptOut(state.doc.toString())) return null;
  let first = line.number;
  while (first > 1 && state.doc.line(first - 1).text.trim() !== "") first -= 1;
  const text = state.sliceDoc(state.doc.line(first).from, at);
  if (text.split(/\s+/).filter(Boolean).length < leastWords) return null;
  let heading = "";
  for (let number = first - 1; number >= 1; number -= 1) {
    const found = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(state.doc.line(number).text);
    if (found) {
      heading = found[1] ?? "";
      break;
    }
  }
  return { at, text, heading };
}

/** After typing pauses, asks native once, and shows the reply only if nothing moved meanwhile. */
const completer = ViewPlugin.fromClass(
  class {
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly view: EditorView) {}

    update(update: ViewUpdate): void {
      if (!update.docChanged && !update.selectionSet) return;
      clearTimeout(this.timer);
      if (!enabled || host === undefined || !update.transactions.some((tr) => tr.isUserEvent("input.type"))) return;
      this.timer = setTimeout(() => void this.ask(), pauseMs);
    }

    private async ask(): Promise<void> {
      const asked = this.view.state;
      const where = completionAt(asked);
      if (where === null || host === undefined) return;
      const text = await host.complete(where.text, where.heading);
      if (text === "" || this.view.state.doc !== asked.doc || this.view.state.selection.main.head !== where.at) return;
      this.view.dispatch({ effects: showGhost.of({ at: where.at, text }) });
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

/** Tab's first row while grey text shows: the grey text goes in as one undo step. */
export const acceptGhost: Command = (view) => {
  const ghost = view.state.field(ghostField, false);
  if (!ghost) return false;
  view.dispatch({ changes: { from: ghost.at, insert: ghost.text }, selection: { anchor: ghost.at + ghost.text.length }, userEvent: "input.complete", annotations: isolateHistory.of("full"), scrollIntoView: true });
  return true;
};

export const hasGhost = (state: EditorState): boolean => (state.field(ghostField, false) ?? null) !== null;

export const inlineCompletion = [ghostField, completer];
