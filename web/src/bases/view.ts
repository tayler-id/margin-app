import type { BaseFilter, BaseRows } from "../bridge/protocol";
import { type Base, type BaseView, parseBase } from "./base";
import type { PropertyValue } from "./properties";

export interface BaseHost {
  evaluate(filter: BaseFilter | null, columns: string[]): Promise<BaseRows>;
  open(id: string): void;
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

function table(base: Base, view: BaseView, reply: BaseRows, open: (id: string) => void): HTMLElement {
  if (reply.unreadable.length > 0) return element("p", "base-note", `Margin cannot read ${reply.unreadable.join(", ")}, so this base shows no notes.`);
  if (reply.rows.length === 0) return element("p", "base-note", "No notes match.");
  const grid = element("table", "");
  const head = element("tr", "");
  head.append(...view.order.map((column) => element("th", "", heading(base, column))));
  const thead = element("thead", "");
  thead.append(head);
  const body = element("tbody", "");
  for (const row of view.limit === undefined ? reply.rows : reply.rows.slice(0, view.limit)) {
    const line = element("tr", "");
    view.order.forEach((column, at) => {
      const cell = element("td", "");
      const text = shown(row.values[column]);
      if (at === 0) {
        const link = element("button", "base-open", text === "" ? row.id : text);
        link.type = "button";
        link.addEventListener("click", () => open(row.id));
        cell.append(link);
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
 * table native fills. Nothing here writes to the note, and the YAML stays as the user wrote it.
 */
export function drawBase(container: HTMLElement, yaml: string): void {
  container.replaceChildren();
  container.classList.add("base-view");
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
    .then((reply) => body.replaceChildren(table(base, view, reply, (id) => on.open(id))));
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
