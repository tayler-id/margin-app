import type { EditorState } from "@codemirror/state";
import type { EditorView, Panel, ViewUpdate } from "@codemirror/view";
import { findAll } from "./highlight";

export interface JumpRow {
  text: string;
  /** How far a heading sits in, by its level. */
  level?: number;
  /** A small label above the text, and a line of detail below it. */
  kicker?: string;
  detail?: string;
}

export interface JumpList<Row extends JumpRow> {
  placeholder: string;
  /** What the list itself is called, for VoiceOver. */
  label: string;
  rows(state: EditorState): readonly Row[];
  /** What shows when there are no rows, and when the filter matches none. */
  none: string;
  noMatch: string;
  /** A line under the rows, which stays while there are some. */
  note?(): string;
  jump(row: Row): void;
  close(): void;
}

let lists = 0;

/**
 * A list above the editor under a filter. Typing filters it, ignoring case and diacritics, the arrow
 * keys choose a row, and Enter or a click jumps. Esc closes it and leaves the caret where it was.
 */
export function jumpListPanel<Row extends JumpRow>(view: EditorView, options: JumpList<Row>): Panel {
  lists += 1;
  const listId = `cm-outline-list-${lists}`;
  let rows = options.rows(view.state);
  let shown = rows;
  let chosen = 0;

  const filter = document.createElement("input");
  filter.type = "text";
  filter.placeholder = options.placeholder;
  filter.spellcheck = false;
  filter.setAttribute("role", "combobox");
  filter.setAttribute("aria-label", options.placeholder);
  filter.setAttribute("aria-controls", listId);
  filter.setAttribute("aria-expanded", "true");
  const list = document.createElement("ul");
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", options.label);
  const empty = document.createElement("div");
  empty.className = "cm-outline-empty";
  const dom = document.createElement("div");
  dom.className = "cm-outline";
  dom.append(filter, list, empty);

  const line = (className: string, text: string) => {
    const node = document.createElement("div");
    node.className = className;
    node.textContent = text;
    return node;
  };

  const render = () => {
    list.replaceChildren(
      ...shown.map((row, index) => {
        const item = document.createElement("li");
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(index === chosen));
        if (row.level !== undefined) {
          item.dataset.level = String(row.level);
          item.style.paddingLeft = `${8 + (row.level - 1) * 14}px`;
        }
        item.append(...(row.kicker === undefined ? [] : [line("cm-list-kicker", row.kicker)]), line("", row.text), ...(row.detail === undefined ? [] : [line("cm-list-detail", row.detail)]));
        item.addEventListener("mousedown", (event) => event.preventDefault());
        item.addEventListener("click", () => options.jump(row));
        return item;
      }),
    );
    empty.textContent = rows.length === 0 ? (options.note?.() || options.none) : shown.length === 0 ? options.noMatch : (options.note?.() ?? "");
    empty.hidden = empty.textContent === "";
    list.children[chosen]?.scrollIntoView({ block: "nearest" });
  };

  const refilter = () => {
    const query = filter.value;
    shown = query === "" ? rows : rows.filter((row) => findAll(row.text, query).length > 0);
    chosen = Math.min(chosen, Math.max(shown.length - 1, 0));
    render();
  };

  filter.addEventListener("input", () => {
    chosen = 0;
    refilter();
  });
  filter.addEventListener("keydown", (event) => {
    let handled = true;
    if (event.key === "ArrowDown") chosen = Math.min(chosen + 1, shown.length - 1);
    else if (event.key === "ArrowUp") chosen = Math.max(chosen - 1, 0);
    else if (event.key === "Enter") {
      const row = shown[chosen];
      if (row) options.jump(row);
    } else if (event.key === "Escape") options.close();
    else handled = false;
    if (!handled) return;
    event.preventDefault();
    if (event.key.startsWith("Arrow")) render();
  });
  render();

  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      if (!update.docChanged) return;
      rows = options.rows(update.state);
      refilter();
    },
  };
}
