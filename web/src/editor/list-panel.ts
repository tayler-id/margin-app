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
  /** A few words that lead the text in heavier type, such as a severity's glyph and word. The filter reads the text alone. */
  lead?: string;
  /** The group the row stands in. Its name is written once, over the first row shown of each group. */
  group?: string;
  /** More about the row, drawn under it while the row is the chosen one. */
  below?(): Node;
}

/** Something to do with the chosen row besides jumping to it, by a button under the list and by its key. */
export interface RowAction<Row> {
  label: string;
  /** The key as the button shows it, such as \u2325\u21a9. */
  keys: string;
  pressed(event: KeyboardEvent): boolean;
  /** Whether the row has it. A row without it shows no button for it. */
  offered(row: Row): boolean;
  run(row: Row): void;
}

export interface JumpList<Row extends JumpRow> {
  placeholder: string;
  /** What the list itself is called, for VoiceOver. */
  label: string;
  rows(state: EditorState): readonly Row[];
  /** What shows when there are no rows, and when the filter matches none. */
  none: string;
  noMatch: string;
  /** A line under the rows, which stays while there are some. It is asked with the state the rows were read from. */
  note?(state: EditorState): string;
  jump(row: Row): void;
  close(): void;
  actions?: readonly RowAction<Row>[];
  /** Whether an update that changed no text still changed the rows. */
  stale?(update: ViewUpdate): boolean;
  /** The row to choose when the list opens or its rows change, such as one that just came. Nothing leaves the choice where it was. */
  choose?(rows: readonly Row[]): number | undefined;
  /** Whether the filter's words pick a row by more than its text, or undefined to match the text (M24.50). */
  matches?(row: Row, query: string): boolean | undefined;
}

let lists = 0;

/**
 * A list above the editor under a filter. Typing filters it, ignoring case and diacritics, the arrow
 * keys choose a row, and Enter or a click jumps. Esc closes it and leaves the caret where it was.
 */
export function jumpListPanel<Row extends JumpRow>(view: EditorView, options: JumpList<Row>): Panel {
  lists += 1;
  const listId = `cm-outline-list-${lists}`;
  let state = view.state;
  let rows = options.rows(state);
  let shown = rows;
  let chosen = options.choose?.(rows) ?? 0;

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
  const actions = document.createElement("div");
  actions.className = "cm-list-actions";
  const dom = document.createElement("div");
  dom.className = "cm-outline";
  dom.append(filter, list, empty, actions);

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
        const kicker = row.kicker ?? (row.group !== undefined && shown[index - 1]?.group !== row.group ? row.group : undefined);
        const below = index === chosen ? row.below?.() : undefined;
        const text = line("", row.text);
        if (row.lead !== undefined) {
          const lead = document.createElement("span");
          lead.className = "cm-list-lead";
          lead.textContent = row.lead;
          text.prepend(lead);
        }
        item.append(...(kicker === undefined ? [] : [line("cm-list-kicker", kicker)]), text, ...(row.detail === undefined ? [] : [line("cm-list-detail", row.detail)]), ...(below ? [below] : []));
        item.addEventListener("mousedown", (event) => event.preventDefault());
        item.addEventListener("click", () => options.jump(row));
        return item;
      }),
    );
    empty.textContent = rows.length === 0 ? (options.note?.(state) || options.none) : shown.length === 0 ? options.noMatch : (options.note?.(state) ?? "");
    empty.hidden = empty.textContent === "";
    list.children[chosen]?.scrollIntoView({ block: "nearest" });
    const row = shown[chosen];
    actions.replaceChildren(
      ...(options.actions ?? []).flatMap((action) => {
        if (!row || !action.offered(row)) return [];
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${action.label} ${action.keys}`;
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", () => action.run(row));
        return [button];
      }),
    );
    actions.hidden = actions.childElementCount === 0;
  };

  const refilter = () => {
    const query = filter.value;
    shown = query === "" ? rows : rows.filter((row) => options.matches?.(row, query) ?? findAll(row.text, query).length > 0);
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
      // A key that is an action's is that action's alone: where the row has no such action, it does nothing.
      const row = shown[chosen];
      const action = options.actions?.find((each) => each.pressed(event));
      if (action && row && action.offered(row)) action.run(row);
      else if (!action && row) options.jump(row);
    } else if (event.key === "Escape") options.close();
    else {
      const row = shown[chosen];
      const action = options.actions?.find((each) => each.pressed(event));
      if (action && row && action.offered(row)) action.run(row);
      else if (!action) handled = false;
    }
    if (!handled) return;
    event.preventDefault();
    if (event.key.startsWith("Arrow")) render();
  });
  render();

  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      if (!update.docChanged && !options.stale?.(update)) return;
      state = update.state;
      rows = options.rows(state);
      // A filter may hide the row, so it is chosen only in the whole list.
      const wanted = options.choose?.(rows);
      if (wanted !== undefined && filter.value === "") chosen = wanted;
      refilter();
    },
  };
}
