import { undo } from "@codemirror/commands";
import { Prec, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, keymap, showTooltip, type Tooltip } from "@codemirror/view";
import { listPaste } from "./list-paste";

export type PasteChoice = "keep" | "clean" | "plain";

/** The last rich paste, until the next edit: where it went, which reading it holds, and each reading's text (M15.5). */
export interface PasteRecord {
  readonly from: number;
  readonly to: number;
  readonly chosen: PasteChoice;
  readonly texts: Readonly<Record<PasteChoice, string>>;
}

const choices: readonly { readonly choice: PasteChoice; readonly title: string }[] = [
  { choice: "keep", title: "Keep Formatting" },
  { choice: "clean", title: "Clean Markdown" },
  { choice: "plain", title: "Plain Text" },
];

export const setPaste = StateEffect.define<PasteRecord | null>();

const pasted = StateField.define<PasteRecord | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setPaste)) return effect.value;
    return tr.docChanged ? null : value;
  },
  provide: (field) => showTooltip.from(field, (record) => (record === null ? null : menuAt(record))),
});

/** Inserts a paste, which the editor's history keeps as an undo step of its own, apart from typing before it. */
export function insertPaste(view: EditorView, pasted: string, record?: Omit<PasteRecord, "from" | "to">): void {
  // The document keeps "\n" for "\r\n", so the menu's end is measured on the text as it will be stored.
  const text = pasted.replace(/\r\n?/g, "\n");
  const { from } = view.state.selection.main;
  const listed = listPaste(view.state, text);
  const inserted = listed?.inserted ?? text.length;
  view.dispatch(listed?.spec ?? view.state.replaceSelection(text), {
    scrollIntoView: true,
    userEvent: "input.paste",
    effects: setPaste.of(record === undefined ? null : { ...record, from, to: from + inserted }),
  });
}

/**
 * Puts `choice`'s text where the paste went: the paste is undone and the choice pasted in its
 * place, and the menu stays with that reading chosen, so another choice replaces it in turn.
 */
function choose(view: EditorView, choice: PasteChoice): void {
  const record = view.state.field(pasted, false);
  if (!record) return;
  undo(view);
  insertPaste(view, record.texts[choice], { chosen: choice, texts: record.texts });
  view.focus();
}

function menuAt(record: PasteRecord): Tooltip {
  return {
    pos: record.to,
    above: false,
    create: (view) => {
      const dom = document.createElement("div");
      dom.className = "cm-paste-menu";
      dom.setAttribute("role", "toolbar");
      dom.setAttribute("aria-label", "Paste as");
      for (const { choice, title } of choices) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = title;
        button.setAttribute("aria-pressed", String(choice === record.chosen));
        // Keeps the editor's focus and caret through the click.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => choose(view, choice));
        dom.append(button);
      }
      return { dom };
    },
  };
}

const closeOnEscape = Prec.highest(
  keymap.of([
    {
      key: "Escape",
      run: (view) => {
        if (view.state.field(pasted, false) === null) return false;
        view.dispatch({ effects: setPaste.of(null) });
        return true;
      },
    },
  ]),
);

/** The paste menu: shown under the caret after a rich paste until the next edit or Esc. */
export const pasteMenu = [pasted, closeOnEscape];
