import { EditorSelection } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import { removeProperty, setProperty, type TextEdit } from "../bases/front-matter-writer";
import { type FrontEntry, frontMatterOf, type PropertyValue } from "../bases/properties";
import { frontMatterEnd } from "../flavors/front-matter";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** What a typed value reads as: a number or a day by its shape, and otherwise text. */
function typed(text: string): PropertyValue {
  const trimmed = text.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return { number: Number(trimmed) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return { date: trimmed };
  return { text };
}

const listText = (value: PropertyValue): string =>
  "list" in value ? value.list.map((item) => ("text" in item ? item.text : "number" in item ? String(item.number) : "date" in item ? item.date : "bool" in item ? String(item.bool) : "")).join(", ") : "";

/**
 * The Properties sheet (M28.4). Each key of the note's YAML front matter gets a control of its type,
 * and each change writes that one key's bytes as its own undo step. The source stays one click away.
 */
export const openPropertiesSheet: Command = (view: EditorView) => {
  const backdrop = element("div", "sheet-backdrop");
  const sheet = element("div", "sheet properties-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Properties");
  const header = element("header", "");
  header.append(element("h2", "", "Properties"));
  const body = element("div", "properties-body");
  const source = element("button", "sheet-done", "Edit in Source");
  source.type = "button";
  const done = element("button", "sheet-done", "Done");
  done.type = "button";
  const footer = element("footer", "properties-footer");
  footer.append(source, done);
  sheet.append(header, body, footer);
  backdrop.append(sheet);

  // History joins only input.type and delete edits, so each of these stays its own undo step.
  const write = (edit: TextEdit | null): void => {
    if (!edit) return;
    view.dispatch({ changes: edit, userEvent: "input.properties" });
  };

  const control = (entry: FrontEntry, commit: (value: PropertyValue) => void): HTMLElement => {
    const value = entry.value;
    if (entry.map) return element("span", "properties-note", "Edit in the source");
    const input = element("input", "");
    input.setAttribute("aria-label", entry.key);
    if (value && "bool" in value) {
      input.type = "checkbox";
      input.checked = value.bool;
      input.addEventListener("change", () => commit({ bool: input.checked }));
      return input;
    }
    if (value && "number" in value) {
      input.type = "number";
      input.value = String(value.number);
      input.addEventListener("change", () => {
        const number = Number(input.value);
        if (input.value.trim() !== "" && Number.isFinite(number)) commit({ number });
      });
      return input;
    }
    if (value && "date" in value) {
      input.type = "date";
      input.value = value.date;
      input.addEventListener("change", () => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(input.value)) commit({ date: input.value });
      });
      return input;
    }
    input.type = "text";
    input.spellcheck = false;
    if (value && "list" in value) {
      input.value = listText(value);
      input.addEventListener("change", () => commit({ list: input.value.split(",").map((part) => part.trim()).filter((part) => part !== "").map(typed) }));
    } else {
      input.value = value && "text" in value ? value.text : "";
      input.addEventListener("change", () => commit({ text: input.value }));
    }
    return input;
  };

  const render = (focusKey?: string): void => {
    body.replaceChildren();
    const front = frontMatterOf(view.state.doc.toString());
    if (front.kind === "toml" || front.kind === "broken") {
      body.append(element("p", "properties-note", front.kind === "toml" ? "This note's front matter is TOML, so its keys are edited in the source." : "This note's front matter does not parse, so it is edited in the source."));
      return;
    }
    for (const entry of front.entries) {
      const row = element("div", "properties-row");
      const remove = element("button", "properties-remove", "Remove");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${entry.key}`);
      remove.addEventListener("click", () => {
        write(removeProperty(view.state.doc.toString(), entry.key));
        render();
      });
      const commit = (value: PropertyValue): void => {
        write(setProperty(view.state.doc.toString(), entry.key, value));
        render(entry.key);
      };
      row.append(element("span", "properties-key", entry.key), control(entry, commit), remove);
      body.append(row);
    }
    const adding = element("div", "properties-row properties-add");
    const key = element("input", "");
    key.type = "text";
    key.placeholder = "New property";
    key.setAttribute("aria-label", "New property");
    const value = element("input", "");
    value.type = "text";
    value.placeholder = "Value";
    value.setAttribute("aria-label", "New value");
    const add = element("button", "sheet-done", "Add");
    add.type = "button";
    add.addEventListener("click", () => {
      const name = key.value.trim();
      if (name === "") return;
      write(setProperty(view.state.doc.toString(), name, typed(value.value)));
      render(name);
    });
    adding.append(key, value, add);
    body.append(adding);
    if (focusKey !== undefined) body.querySelector<HTMLElement>(`[aria-label="${CSS.escape(focusKey)}"]`)?.focus();
  };

  const finish = (): void => {
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
    view.focus();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    finish();
  };
  done.addEventListener("click", finish);
  source.addEventListener("click", () => {
    const end = frontMatterEnd(view.state.doc.toString());
    finish();
    view.dispatch({ selection: EditorSelection.range(0, end), effects: EditorView.scrollIntoView(0) });
  });
  window.addEventListener("keydown", onKey, true);
  document.body.append(backdrop);
  render();
  done.focus();
  return true;
};
