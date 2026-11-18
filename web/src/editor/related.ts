import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import { headingsIn } from "./move-section";

// M41.2: the Related list under the note list follows the section at the caret. The page says
// which section that is, and native finds the notes closest to it in the Find by meaning index.

/** Native's model reads the first 256 tokens of what it gets, so more than this never counts. */
const sentLength = 4000;

/**
 * The section at `pos`: from the heading above the caret to the next heading of any level, or the
 * text above the first heading, as the index splits notes. `index` counts the headings above the
 * caret from 0, and -1 above the first, so typing inside a section keeps its number.
 */
export function caretSection(state: EditorState, pos: number): { index: number; text: string } {
  const headings = headingsIn(state);
  const index = headings.findLastIndex(({ line }) => line <= pos);
  const from = headings[index]?.line ?? 0;
  const to = headings[index + 1]?.line ?? state.doc.length;
  return { index, text: state.sliceDoc(from, Math.min(to, from + sentLength)) };
}

/** Link on a Related row: the text goes after the selection, which stays as it was, and the caret follows the text. */
export function insertAtCaret(state: EditorState, text: string): TransactionSpec {
  const at = state.selection.main.to;
  return { changes: { from: at, insert: text }, selection: EditorSelection.cursor(at + text.length), scrollIntoView: true, userEvent: "input" };
}

/**
 * Sends the open note's section at the caret 500 ms after the caret or the text last changed,
 * and only when it is another section than the last one sent for that note.
 */
export class CaretSectionWatcher {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sent: { id: string; index: number } | undefined;

  constructor(
    private readonly post: (id: string, text: string) => void,
    private readonly read: () => { id: string; state: EditorState } | null,
    private readonly delay = 500,
  ) {}

  /** The caret moved or the text changed. */
  moved(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.send(), this.delay);
  }

  /** Another note opened, and native cleared its list, so its section goes even when its number matches. */
  opened(): void {
    this.sent = undefined;
    this.moved();
  }

  private send(): void {
    const open = this.read();
    if (!open) return;
    const section = caretSection(open.state, open.state.selection.main.head);
    if (this.sent?.id === open.id && this.sent.index === section.index) return;
    this.sent = { id: open.id, index: section.index };
    this.post(open.id, section.text);
  }
}
