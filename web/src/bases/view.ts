import type { BaseFilter, BaseRow, BaseRows } from "../bridge/protocol";
import { type Base, type BaseView, parseBase } from "./base";
import { typed } from "./front-matter-writer";
import type { PropertyValue } from "./properties";

export interface BaseHost {
  evaluate(filter: BaseFilter | null, columns: string[]): Promise<BaseRows>;
  open(id: string): void;
  /** Writes one key in a note's front matter as one undo step. Answers why not, or null once written. */
  edit(id: string, key: string, value: PropertyValue): Promise<string | null>;
  /** ⌘Z and ⇧⌘Z from inside a table, which the editor's own keymap never sees. */
  history(redo: boolean): void;
  notice(text: string): void;
}

let host: BaseHost | undefined;

export function connectBases(next: BaseHost): void {
  host = next;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const fileHeadings: Record<string, string> = { "file.name": "Name", "file.folder": "Folder", "file.mtime": "Modified", "file.tags": "Tags" };

function heading(base: Base, column: string): string {
  return base.properties[column]?.displayName ?? fileHeadings[column] ?? column;
}

function shown(value: PropertyValue | undefined): string {
  if (!value) return "";
  if ("text" in value) return value.text;
  if ("number" in value) return String(value.number);
  if ("bool" in value) return value.bool ? "Yes" : "No";
  if ("date" in value) return value.date;
  return value.list.map(shown).join(", ");
}

/** The front matter key a column edits, or undefined for a column Margin works out, such as `file.name`. */
function keyOf(column: string): string | undefined {
  if (column.startsWith("file.") || column.startsWith("formula.")) return undefined;
  return column.startsWith("note.") ? column.slice(5) : column;
}

/** What a cell's typed text means, given the value it held. Undefined when it means nothing to write. */
function parsed(text: string, old: PropertyValue | undefined): PropertyValue | undefined {
  if (old && "number" in old) {
    const number = Number(text);
    return text.trim() !== "" && Number.isFinite(number) ? { number } : undefined;
  }
  if (old && "date" in old) return /^\d{4}-\d{2}-\d{2}$/.test(text) ? { date: text } : undefined;
  if (old && "list" in old) return { list: text.split(",").map((part) => part.trim()).filter((part) => part !== "").map(typed) };
  if (old && "text" in old) return { text };
  return text.trim() === "" ? undefined : typed(text);
}

const cellKey = (id: string, column: string) => JSON.stringify([id, column]);

/**
 * A cell that edits its note's value of `key` (M28.6). A yes or no value is a checkbox. Any other
 * opens a field on a click, which Return or leaving the field writes and Escape puts back.
 */
function editableCell(cell: HTMLElement, row: BaseRow, column: string, key: string, label: string, commit: (row: BaseRow, key: string, value: PropertyValue) => void): void {
  const old = row.values[column];
  if (old && "bool" in old) {
    const box = element("input", "base-check");
    box.type = "checkbox";
    box.checked = old.bool;
    box.setAttribute("aria-label", label);
    box.dataset.cell = cellKey(row.id, column);
    box.addEventListener("change", () => commit(row, key, { bool: box.checked }));
    cell.append(box);
    return;
  }
  const button = element("button", "base-cell", shown(old));
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.dataset.cell = cellKey(row.id, column);
  button.addEventListener("click", () => {
    const field = element("input", "base-input");
    field.setAttribute("aria-label", label);
    field.dataset.cell = cellKey(row.id, column);
    field.spellcheck = false;
    field.type = old && "number" in old ? "number" : old && "date" in old ? "date" : "text";
    field.value = old && "number" in old ? String(old.number) : old && "date" in old ? old.date : shown(old);
    let settled = false;
    const finish = (write: boolean): void => {
      if (settled) return;
      settled = true;
      const value = write ? parsed(field.value, old) : undefined;
      if (value === undefined || JSON.stringify(value) === JSON.stringify(old)) {
        cell.replaceChildren(button);
        button.focus();
        const container = cell.closest<HTMLElement>(".base-view");
        if (container?.dataset.waiting !== undefined) drawBase(container, container.dataset.waiting);
        return;
      }
      field.readOnly = true;
      commit(row, key, value);
    };
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      }
    });
    field.addEventListener("blur", () => finish(true));
    cell.replaceChildren(field);
    field.focus();
    field.select();
  });
  cell.append(button);
}

function table(base: Base, view: BaseView, reply: BaseRows, on: BaseHost): HTMLElement {
  if (reply.unreadable.length > 0) return element("p", "base-note", `Margin cannot read ${reply.unreadable.join(", ")}, so this base shows no notes.`);
  if (reply.rows.length === 0) return element("p", "base-note", "No notes match.");
  const grid = element("table", "");
  const head = element("tr", "");
  head.append(...view.order.map((column) => element("th", "", heading(base, column))));
  const thead = element("thead", "");
  thead.append(head);
  const body = element("tbody", "");
  const commit = (row: BaseRow, key: string, value: PropertyValue): void => {
    void on
      .edit(row.id, key, value)
      .catch(() => `Margin could not write ${row.id}.`)
      .then((problem) => {
        if (problem !== null) on.notice(problem);
        redrawBases();
      });
  };
  for (const row of view.limit === undefined ? reply.rows : reply.rows.slice(0, view.limit)) {
    const line = element("tr", "");
    const name = shown(row.values["file.name"]) || row.id;
    view.order.forEach((column, at) => {
      const cell = element("td", "");
      const text = shown(row.values[column]);
      const key = keyOf(column);
      if (at === 0) {
        const link = element("button", "base-open", text === "" ? row.id : text);
        link.type = "button";
        link.addEventListener("click", () => on.open(row.id));
        cell.append(link);
      } else if (key !== undefined) {
        editableCell(cell, row, column, key, `${heading(base, column)} of ${name}`, commit);
      } else {
        cell.textContent = text;
      }
      line.append(cell);
    });
    body.append(line);
  }
  grid.append(thead, body);
  const scroller = element("div", "base-scroll");
  scroller.append(grid);
  return scroller;
}

/**
 * Draws a base's first view into `container` (M28.5): its name, what it keeps as Not supported, and a
 * table native fills, whose cells edit their notes (M28.6). The base's own YAML is never written.
 * While a cell's field is open the drawing waits, so a redraw never throws away what is typed.
 */
export function drawBase(container: HTMLElement, yaml: string): void {
  if (container.querySelector(".base-input:not([readonly])")) {
    container.dataset.waiting = yaml;
    return;
  }
  delete container.dataset.waiting;
  const active = document.activeElement;
  const focused = active instanceof HTMLElement && container.contains(active) ? (active.dataset.cell ?? "") : undefined;
  container.replaceChildren();
  container.classList.add("base-view");
  container.dataset.source = yaml;
  container.tabIndex = -1;
  if (focused !== undefined) container.focus({ preventScroll: true });
  container.onkeydown = (event) => {
    if (!event.metaKey || event.key.toLowerCase() !== "z" || event.target instanceof HTMLInputElement && event.target.type !== "checkbox") return;
    event.preventDefault();
    event.stopPropagation();
    host?.history(event.shiftKey);
  };
  const read = parseBase(yaml);
  if ("problem" in read) {
    container.append(element("p", "base-note", read.problem));
    return;
  }
  const { base } = read;
  const view = base.views[0];
  if (!view) return;
  container.setAttribute("role", "region");
  container.setAttribute("aria-label", view.name);
  const header = element("header", "base-head");
  header.append(element("span", "base-kicker", "Base"), element("span", "base-name", view.name));
  container.append(header);
  if (base.unsupported.length > 0) container.append(element("p", "base-note", `Not supported: ${base.unsupported.join(", ")}`));
  const body = element("div", "base-body");
  body.append(element("p", "base-note", "Reading notes"));
  container.append(body);
  const on = host;
  if (!on) return;
  void on
    .evaluate(view.filter, view.order)
    .catch((): BaseRows => ({ rows: [], unreadable: [] }))
    .then((reply) => {
      body.replaceChildren(table(base, view, reply, on));
      if (focused === undefined || document.activeElement !== container) return;
      [...body.querySelectorAll<HTMLElement>("[data-cell]")].find((node) => node.dataset.cell === focused)?.focus({ preventScroll: true });
    });
}

/** Draws every base on the page again, as a write may have changed which notes match and what they hold. */
export function redrawBases(): void {
  for (const container of document.querySelectorAll<HTMLElement>(".base-view")) {
    const yaml = container.dataset.source;
    if (yaml !== undefined) drawBase(container, yaml);
  }
}

/** The preview's pass: each `pre.base-source` gets its view drawn beside it, and the source hides. */
export function renderBases(root: Element): void {
  for (const pre of root.querySelectorAll<HTMLElement>("pre.base-source")) {
    const yaml = pre.textContent ?? "";
    const next = pre.nextElementSibling;
    if (next instanceof HTMLElement && next.classList.contains("base-view") && next.dataset.source === yaml) continue;
    const container = next instanceof HTMLElement && next.classList.contains("base-view") ? next : element("div", "base-view");
    container.dataset.source = yaml;
    if (container !== next) pre.after(container);
    pre.classList.add("base-drawn");
    drawBase(container, yaml);
  }
}
