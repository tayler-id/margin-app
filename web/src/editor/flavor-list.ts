import { EditorSelection, type EditorState, type Extension, Facet, StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { setProperty, typed } from "../bases/front-matter-writer";
import { type FlavorRow, flavorRows, longest } from "../flavors/compare";
import type { ProfileName } from "../flavors/names";
import { profileLabels } from "../flavors/profiles";
import { type JumpRow, jumpListPanel } from "./list-panel";

/** The flavor the open note is read as, asked when the list is drawn. */
const noteFlavor = Facet.define<() => ProfileName, () => ProfileName>({ combine: (values) => values[0] ?? (() => "all") });

interface Row extends JumpRow {
  flavor: FlavorRow;
}

/** One row a flavor. A flavor that reads something differently has its features under it while its row is the chosen one. */
function rowsOf(state: EditorState): Row[] {
  return flavorRows(state.doc.toString(), state.facet(noteFlavor)()).map((flavor): Row => {
    if (flavor.line === undefined) return { flavor, text: flavor.text, detail: flavor.detail };
    return {
      flavor,
      text: flavor.text,
      detail: flavor.detail,
      below: () => {
        const box = document.createElement("div");
        box.className = "cm-flavor-features";
        for (const line of flavor.features()) box.append(Object.assign(document.createElement("div"), { textContent: line }));
        return box;
      },
    };
  });
}

const setOpen = StateEffect.define<boolean>();

const listOpen = StateField.define<boolean>({
  create: () => false,
  update(open, transaction) {
    for (const effect of transaction.effects) if (effect.is(setOpen)) open = effect.value;
    return open;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

/** The list above the editor (M24.9). A row goes to the first place its flavor reads differently. */
function createList(view: EditorView): Panel {
  const panel = jumpListPanel<Row>(view, {
    placeholder: "Filter flavors",
    label: "Flavors",
    rows: rowsOf,
    // The list has no rows only for a note over the limit.
    none: "This note is too long to compare here.",
    noMatch: "No matching flavors",
    note: (state) => (state.doc.length > longest ? "" : `This note is read as ${profileLabels[state.facet(noteFlavor)()]}.`),
    jump: ({ flavor }) => {
      const at = flavor.line === undefined ? undefined : view.state.doc.line(flavor.line).from;
      view.dispatch({
        ...(at === undefined ? {} : { selection: EditorSelection.cursor(at) }),
        effects: [setOpen.of(false), ...(at === undefined ? [] : [EditorView.scrollIntoView(at, { y: "center" })])],
      });
      view.focus();
    },
    close: () => {
      view.dispatch({ effects: setOpen.of(false) });
      view.focus();
    },
    actions: [
      {
        label: "Use for this note",
        keys: "⌘↩",
        pressed: (event) => event.key === "Enter" && event.metaKey,
        offered: ({ flavor }) => flavor.usable && !view.state.readOnly,
        // The flavor is one line of front matter, and one step of undo takes it back.
        run: ({ flavor }) => {
          view.dispatch({ changes: setProperty(view.state.doc.toString(), "flavor", typed(flavor.to)) ?? [], effects: setOpen.of(false), userEvent: "input.properties" });
          view.focus();
        },
      },
    ],
  });
  panel.dom.classList.add("cm-flavors");
  return panel;
}

/** Compare flavors, in the palette: opens the list, or closes it when it is open. The palette gives the note its keys back. */
export const showFlavors: Command = (view) => {
  const open = view.state.field(listOpen);
  view.dispatch({ effects: setOpen.of(!open) });
  if (!open) getPanel(view, createList)?.dom.querySelector("input")?.focus();
  return true;
};

/** The list and its state. `flavor` gives the flavor the open note is read as. */
export function flavorList(flavor: () => ProfileName): Extension {
  return [noteFlavor.of(flavor), listOpen];
}
