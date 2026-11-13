import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView, hoverTooltip } from "@codemirror/view";
import { sqlOf } from "../flavors/front-matter";
import { capped, describe, nameAt, type Description, type Named } from "../schema/names";
import { parseSchema } from "../schema/parse";
import { schemaFallback } from "./schema";

/** What the two commands need from the page: a line for the user. */
export interface NamesHost {
  notice(text: string): void;
}

let host: NamesHost | undefined;

export function connectSchemaNames(next: NamesHost): void {
  host = next;
}

/** The table or column named at `pos`. The schema is read when asked, which a hover, a click and a command each do once. */
function namedAt(state: EditorState, pos: number): Named | null {
  const note = state.doc.toString();
  return nameAt(parseSchema(note, sqlOf(note, schemaFallback(state)).dialect), pos);
}

function tipFor({ title, lines }: Description): HTMLElement {
  const tip = document.createElement("div");
  tip.className = "cm-schema-tip cm-schema-name-tip";
  const name = document.createElement("div");
  name.className = "cm-schema-title";
  name.textContent = title;
  tip.append(name);
  for (const line of capped(lines)) {
    const fact = document.createElement("div");
    fact.className = "cm-schema-fact";
    fact.textContent = line;
    tip.append(fact);
  }
  return tip;
}

/** Hover on a table's name shows its columns and types, and on a column's name its type and constraints (M21.2). */
const tips = hoverTooltip((view, pos) => {
  const found = namedAt(view.state, pos);
  return found && { pos: found.span.from, end: found.span.to, above: true, create: () => ({ dom: tipFor(describe(found.target)) }) };
});

function goTo(view: EditorView, found: Named | null): boolean {
  if (!found?.definition) return false;
  view.dispatch({ selection: { anchor: found.definition.from }, scrollIntoView: true, userEvent: "select" });
  return true;
}

/** Whether the pointer is over the text from `from` to `to`, give or take a point. */
function pointerOn(view: EditorView, { from, to }: { from: number; to: number }, event: MouseEvent): boolean {
  const start = view.coordsAtPos(from, 1);
  const end = view.coordsAtPos(to, -1);
  if (!start || !end) return false;
  return event.clientX >= start.left - 1 && event.clientX <= end.right + 1 && event.clientY >= Math.min(start.top, end.top) - 1 && event.clientY <= Math.max(start.bottom, end.bottom) + 1;
}

/** ⌘-click on a name goes to where it is defined. Any other ⌘-click keeps the meaning it had. */
const click = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!event.metaKey || event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey) return false;
    // The editor gives the nearest character, which for a click in the empty space beside a line
    // is the last of the name that ends it. So the pointer must also be on the name's own text.
    const found = namedAt(view.state, view.posAtCoords({ x: event.clientX, y: event.clientY }, false));
    if (!found || !pointerOn(view, found.span, event) || !goTo(view, found)) return false;
    event.preventDefault();
    view.focus();
    return true;
  },
});

const setReferences = StateEffect.define<readonly { from: number; to: number }[]>();
const reference = Decoration.mark({ class: "cm-schema-reference" });

/** The places Find References marked. An edit takes the marks away, since it may have moved or removed what they stood on. */
const references = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setReferences)) return Decoration.set(effect.value.map(({ from, to }) => reference.range(from, to)), true);
    return transaction.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const noName = "Put the caret on a table's or a column's name in a sql block.";

/** Go to Definition, for the name the caret is on. */
export const goToDefinition: Command = (view) => {
  if (!goTo(view, namedAt(view.state, view.state.selection.main.head))) host?.notice(noName);
  return true;
};

/** Find References: marks every place the caret's name is written, and says how many there are. */
export const findReferences: Command = (view) => {
  const found = namedAt(view.state, view.state.selection.main.head);
  if (!found) {
    host?.notice(noName);
    return true;
  }
  view.dispatch({ effects: setReferences.of(found.references) });
  const count = found.references.length;
  host?.notice(`${count} ${count === 1 ? "use" : "uses"} of ${describe(found.target).title}`);
  return true;
};

/** Esc takes the marks away, and passes on when there are none. */
export const clearReferences: Command = (view) => {
  if ((view.state.field(references, false)?.size ?? 0) === 0) return false;
  view.dispatch({ effects: setReferences.of([]) });
  return true;
};

export const schemaNames: Extension = [tips, click, references];
