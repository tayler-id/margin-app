import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView, showTooltip, type Tooltip, type TooltipView, ViewPlugin } from "@codemirror/view";
import { abbrevIn, type AbbrevError, parseAbbrev, previewAbbrev, printAbbrev } from "../schema/abbrev";
import { schemaConfig } from "../schema/config";
import { capped } from "../schema/names";
import { putSnippet, scopeAt, snippetActive } from "./snippets";

/** What the page gives the abbreviation commands: a way to say why one did nothing. */
export interface AbbreviationHost {
  notice(text: string): void;
}

let host: AbbreviationHost | undefined;

export function connectAbbreviations(to: AbbreviationHost): void {
  host = to;
}

/** An abbreviation in the note, in note offsets. */
export interface Abbreviation {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/**
 * The abbreviation the caret is in or at the end of (M21.6). Only a caret has one, not a
 * selection, and only on the lines of a sql block. The block is asked for at the abbreviation's
 * end, which is inside the code whatever line the block starts on.
 */
export function abbreviationAt(state: EditorState): Abbreviation | null {
  const { main } = state.selection;
  if (!main.empty) return null;
  const line = state.doc.lineAt(main.head);
  const found = abbrevIn(line.text, main.head - line.from);
  // After two hyphens the line is a comment, and "see table:users" there is words.
  if (!found || line.text.slice(0, found.from).includes("--")) return null;
  const scope = scopeAt(state, line.from + found.to);
  if (scope === null || scope === "prose" || scope.fence !== "sql") return null;
  return { from: line.from + found.from, to: line.from + found.to, text: line.text.slice(found.from, found.to) };
}

/** Puts the expansion over the abbreviation as a snippet, or gives the fault and changes nothing. */
function expand(view: EditorView, { from, to, text }: Abbreviation): AbbrevError | null {
  const config = schemaConfig();
  const node = parseAbbrev(text, Object.keys(config.groups));
  if ("error" in node) return node;
  putSnippet(view, printAbbrev(node, config), from, to);
  return null;
}

/**
 * Tab on an abbreviation. Its SQL takes its place in one step of undo, with the table's and the
 * columns' names as a snippet's fields. One with a fault keeps the key and its text, since a tab
 * typed into it would only be one more thing to take out, and the preview already says what is wrong.
 */
export const expandAbbreviation: Command = (view) => {
  const found = abbreviationAt(view.state);
  if (!found) return false;
  expand(view, found);
  return true;
};

/** Expand Abbreviation in the palette, where no preview is on screen to say why nothing happened. */
export const expandAbbreviationOrSay: Command = (view) => {
  const found = abbreviationAt(view.state);
  const fault = found ? expand(view, found) : { error: "Put the caret on an abbreviation in a sql block, such as table:users>id:uuid.pk." };
  if (fault) host?.notice(fault.error);
  return true;
};

/** The abbreviation under the caret and what the preview says of it. */
interface Shown extends Abbreviation {
  readonly preview: ReturnType<typeof previewAbbrev>;
}

/** Sent when the settings change, which changes a preview with no edit to the note. */
export const abbreviationSettingsChanged = StateEffect.define<null>();

/** The editor took or lost focus. A preview is for the caret in the abbreviation, which a blurred editor does not show (M21-P3-4). */
const focused = StateEffect.define<boolean>();

function shownIn(state: EditorState): Shown | null {
  // In a live snippet Tab steps its fields, so a preview that says Tab expands would not be true.
  if (state.readOnly || snippetActive(state)) return null;
  const found = abbreviationAt(state);
  return found && { ...found, preview: previewAbbrev(found.text, schemaConfig()) };
}

const element = (tag: string, className: string, text: string): HTMLElement => {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
};

/**
 * The preview: a kicker that says whether Tab will do anything, then the SQL or the reason. Each
 * line of SQL is its own element, so one too long for the panel wraps under itself with an indent.
 */
function partsOf({ preview }: Shown): HTMLElement[] {
  if ("error" in preview) return [element("span", "cm-schema-word", "Cannot expand yet"), element("div", "cm-abbrev-fault-text", preview.error)];
  const sql = element("div", "cm-abbrev-sql", "");
  sql.append(...capped(preview.lines).map((line) => element("div", "cm-abbrev-line", line)));
  return [element("span", "cm-schema-word", "Tab expands to"), sql];
}

const fault = Decoration.mark({ class: "cm-abbrev-fault" });

const shown = StateField.define<Shown | null>({
  create: shownIn,
  // An edit elsewhere moves the abbreviation, the caret enters or leaves it, a note turns read-only,
  // the settings change what it expands to, and a snippet's fields start or stop taking Tab.
  update: (value, transaction) => {
    const focus = transaction.effects.find((effect) => effect.is(focused));
    if (focus) return focus.value ? shownIn(transaction.state) : null;
    return transaction.docChanged ||
    transaction.selection ||
    transaction.reconfigured ||
    transaction.effects.some((effect) => effect.is(abbreviationSettingsChanged)) ||
    snippetActive(transaction.startState) !== snippetActive(transaction.state)
      ? shownIn(transaction.state)
      : value;
  },
  provide: (field) => [
    showTooltip.from(field, (value) => value && tooltipAt(value)),
    // The dotted line runs from the fault to the abbreviation's end. A fault at the end has nothing to stand under.
    EditorView.decorations.from(field, (value): DecorationSet => {
      if (!value || !("error" in value.preview)) return Decoration.none;
      const from = value.from + value.preview.at;
      return from < value.to ? Decoration.set([fault.range(from, value.to)]) : Decoration.none;
    }),
  ],
});

/** The space in points between the abbreviation's line and its preview, below it or above. */
const gap = 4;

/** One view for as long as a preview is up. It redraws from the field, so typing does not rebuild the tooltip. */
function tooltipView(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className = "cm-schema-tip cm-abbrev-tip";
  const draw = (state: EditorState): void => {
    const value = state.field(shown);
    if (value) dom.replaceChildren(...partsOf(value));
  };
  draw(view.state);
  return {
    dom,
    update: (update) => {
      if (update.startState.field(shown) !== update.state.field(shown)) draw(update.state);
    },
    // Down to the bottom of the abbreviation's whole line and a gap. One that wraps in a narrow panel
    // would otherwise have its second row, and the mark under its fault, beneath its own preview.
    // The left edge is the line's and not the text's, so the preview sits square under the block.
    getCoords: (pos) => {
      const start = view.coordsAtPos(pos, 1) ?? { left: 0, right: 0, top: 0, bottom: 0 };
      const { node } = view.domAtPos(pos);
      const left = (node instanceof Element ? node : node.parentElement)?.closest(".cm-line")?.getBoundingClientRect().left ?? start.left;
      return { left, right: left, top: start.top - gap, bottom: Math.max(start.bottom, view.documentTop + view.lineBlockAt(pos).bottom) + gap };
    },
  };
}

/** Under the abbreviation, where the expansion will land, and at its start, so it does not move sideways as the user types. */
const tooltipAt = ({ from }: Abbreviation): Tooltip => ({ pos: from, above: false, arrow: false, create: tooltipView });

/** The preview of the abbreviation under the caret, and the mark under its fault (M21.6). */
/**
 * A note's state starts with its preview shown. When the editor lacks focus as the state starts, no
 * change of focus may come to take the preview away, so it goes here, before the page draws.
 */
const startsBlurred = ViewPlugin.define((view) => {
  if (!view.hasFocus && view.state.field(shown, false)) {
    queueMicrotask(() => {
      if (!view.hasFocus && view.state.field(shown, false)) view.dispatch({ effects: focused.of(false) });
    });
  }
  return {};
});

export const abbreviations: Extension = [shown, startsBlurred, EditorView.focusChangeEffect.of((_, focusing) => focused.of(focusing))];
