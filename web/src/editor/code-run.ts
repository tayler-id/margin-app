import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type Command, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { CodeLanguage, CodeReply } from "../bridge/protocol";
import { allFences } from "../schema/blocks";
import { codeResults, finishCodeResult, startCodeResult } from "./code-results";
import { askToRunCode } from "./run-sheet";
import { runners, titles } from "./code-languages";
import { runsCode } from "./device";

export { codeLine } from "./code-results";

// M35.3: ⌘⇧↩ or Run in a code block runs it on this Mac, after asking once a note in a session.


export interface CodeBlock {
  from: number;
  to: number;
  language: CodeLanguage;
  /** A block with `test` after its language, such as ` ```python test ` (M35.4). */
  test: boolean;
}

/** The note's blocks in a language Margin runs, in order. */
export function codeBlocks(note: string): CodeBlock[] {
  return allFences(note).flatMap(({ from, to, words }) => {
    const language = runners[words[0] ?? ""];
    return language ? [{ from, to, language, test: words.slice(1).includes("test") }] : [];
  });
}

/**
 * A test block's program (M35.4): the nearest block of its runner above it that is not a test, and
 * then the tests, so the tests reach the code they test.
 */
export function testProgram(note: string, block: CodeBlock): { text: string } | { problem: string } {
  const source = codeBlocks(note).filter((one) => one.to <= block.from && one.language === block.language && !one.test).at(-1);
  const title = titles[block.language].replace(/^\w/, (first) => first.toUpperCase());
  if (!source) return { problem: `A ${title} test block runs the ${title} block above it, and there is none.` };
  const code = note.slice(source.from, source.to);
  return { text: `${code}${code.endsWith("\n") ? "" : "\n"}${note.slice(block.from, block.to)}` };
}

export interface CodeHost {
  run(run: number, language: CodeLanguage, text: string): Promise<CodeReply>;
  /** The open note, which the sheet asks about once a session. */
  noteId(): string;
  focus(): void;
}

let host: CodeHost | undefined;
const allowed = new Set<string>();
/** Notes whose sheet is open now, so a second press opens no second sheet (M35.F2). */
const asking = new Set<string>();

export function connectCode(next: CodeHost): void {
  host = next;
}

async function run(view: EditorView, note: string, block: CodeBlock, on: CodeHost): Promise<void> {
  const id = on.noteId();
  if (!allowed.has(id)) {
    if (asking.has(id)) return;
    asking.add(id);
    const yes = await askToRunCode(titles[block.language], on.focus).finally(() => asking.delete(id));
    if (!yes) return;
    allowed.add(id);
    // The note may have changed while the sheet was open, so the block is found again as it is now.
    const now = view.state.doc.toString();
    const caret = view.state.selection.main.head;
    const found = codeBlocks(now).find(({ from, to }) => from <= caret && caret <= to);
    if (!found) return;
    note = now;
    block = found;
  }
  // Under the closing fence, or at the end of a note whose block never closes.
  const number = startCodeResult(view, view.state.doc.lineAt(Math.min(block.to, view.state.doc.length)).to, block.from, block.test);
  const program = block.test ? testProgram(note, block) : { text: note.slice(block.from, block.to) };
  if ("problem" in program) return finishCodeResult(view, number, program);
  const reply = await on.run(number, block.language, program.text).catch((): CodeReply => ({ problem: "Margin could not run this." }));
  finishCodeResult(view, number, reply);
}

/**
 * ⌘⇧↩ in a code block in a language Margin runs, and the block's Run button. The one place a run
 * starts, so nothing runs on open, from the preview, or from an AI reply.
 */
export const runCodeBlock: Command = (view: EditorView) => {
  if (!host) return false;
  const note = view.state.doc.toString();
  const caret = view.state.selection.main.head;
  const block = codeBlocks(note).find(({ from, to }) => from <= caret && caret <= to);
  if (!block) return false;
  void run(view, note, block, host);
  return true;
};

/** A block's Run, at the end of its opening fence. It puts the caret in the block and runs it. */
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
      runCodeBlock(view);
    });
    return button;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const setButtons = StateEffect.define<readonly number[]>();

const buttons = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setButtons)) {
        const length = transaction.state.doc.length;
        return Decoration.set(effect.value.filter((body) => body > 0 && body <= length).map((body) => Decoration.widget({ widget: new RunButton(body), side: 1 }).range(body - 1)), true);
      }
    }
    return transaction.docChanged ? value.map(transaction.changes) : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Finds the blocks a while after typing stops, so a keystroke never waits on a scan of the note. */
const finder = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;

    constructor(view: EditorView) {
      this.schedule(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) this.schedule(update.view);
    }

    schedule(view: EditorView): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => view.dispatch({ effects: setButtons.of(runsCode() ? codeBlocks(view.state.doc.toString()).map(({ from }) => from) : []) }), 300);
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

export const codeRun = [buttons, finder, codeResults];
