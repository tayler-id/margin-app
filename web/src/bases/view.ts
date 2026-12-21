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
  /** Whether AI is on, which a column's menu needs for Fill Property with AI. */
  aiOn(): boolean;
  /** Fill Property with AI… over the notes the table shows (M41.12). */
  fill(key: string, heading: string, ids: readonly string[]): void;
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
function editableCell(cell: HTMLElement, row: BaseRow, column: string, key: string, label: string, commit: (row: BaseRow, key: string, value: PropertyValue, from: HTMLElement, focus: string) => void): void {
  const old = row.values[column];
  if (old && "bool" in old) {
    const box = element("input", "base-check");
    box.type = "checkbox";
    box.checked = old.bool;
    box.setAttribute("aria-label", label);
    box.dataset.cell = cellKey(row.id, column);
    box.addEventListener("change", () => commit(row, key, { bool: box.checked }, cell, cellKey(row.id, column)));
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
      commit(row, key, value, cell, cellKey(row.id, column));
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

/**
 * The cell, card or base that held focus when its base last drew or wrote. The editor can rebuild a
 * base's widget from scratch after a write, and that fresh copy finds the cell again by this, but
 * only in the same pane, so a split view's preview never takes focus from the editor's copy.
 */
let focusToKeep: { source: string; inPreview: boolean; cell: string } | undefined;

function keepFocus(container: HTMLElement, yaml: string): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !container.contains(active)) return;
  const inPreview = container.closest(".preview") !== null;
  // WebKit hands focus to the base itself when the focused cell goes, which must not replace the cell.
  if (active === container && focusToKeep?.source === yaml && focusToKeep.inPreview === inPreview) return;
  focusToKeep = { source: yaml, inPreview, cell: active.dataset.cell ?? "" };
}

function restoreFocus(container: HTMLElement, yaml: string, body: HTMLElement): void {
  const wanted = focusToKeep;
  if (!wanted || wanted.source !== yaml || wanted.inPreview !== (container.closest(".preview") !== null)) return;
  const active = document.activeElement;
  if (active && active !== document.body && !container.contains(active)) return;
  focusToKeep = undefined;
  const cell = [...body.querySelectorAll<HTMLElement>("[data-cell]")].find((node) => node.dataset.cell === wanted.cell);
  (cell ?? container).focus({ preventScroll: true });
}

/**
 * Writes one key through the host, says why when it could not, and draws every base again. `focus`
 * names the cell or card to focus once the base draws again. It is passed in, since WebKit on macOS
 * focuses the base itself, not the button, when the button is clicked.
 */
function commitEdit(on: BaseHost, id: string, key: string, value: PropertyValue, from: HTMLElement, focus: string): void {
  const container = from.closest<HTMLElement>(".base-view");
  if (container?.dataset.source !== undefined) focusToKeep = { source: container.dataset.source, inPreview: container.closest(".preview") !== null, cell: focus };
  void on
    .edit(id, key, value)
    .catch(() => `Margin could not write ${id}.`)
    .then((problem) => {
      if (problem !== null) on.notice(problem);
      redrawBases();
    });
}

/**
 * A property column's menu, drawn under its heading so the table's scroller never clips it. Its one
 * item, Fill Property with AI…, fills the column over the notes the table shows (M41.12).
 */
function columnMenu(cell: HTMLElement, opener: HTMLButtonElement, name: string, fill: () => void): void {
  const open = cell.querySelector(".base-menu");
  if (open) {
    open.remove();
    return;
  }
  const menu = element("div", "base-menu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", `${name} column`);
  const item = element("button", "base-menu-item", "Fill Property with AI…");
  item.type = "button";
  item.setAttribute("role", "menuitem");
  item.addEventListener("click", () => {
    menu.remove();
    fill();
  });
  menu.append(item);
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    menu.remove();
    opener.focus();
  });
  cell.append(menu);
  item.focus();
}

function table(base: Base, view: BaseView, reply: BaseRows, on: BaseHost): HTMLElement {
  if (reply.unreadable.length > 0) return element("p", "base-note", `Margin cannot read ${reply.unreadable.join(", ")}, so this base shows no notes.`);
  if (reply.rows.length === 0) return element("p", "base-note", "No notes match.");
  const grid = element("table", "");
  const head = element("tr", "");
  const shownRows = view.limit === undefined ? reply.rows : reply.rows.slice(0, view.limit);
  head.append(
    ...view.order.map((column) => {
      const name = heading(base, column);
      const cell = element("th", "", name);
      const key = keyOf(column);
      if (key === undefined || !on.aiOn()) return cell;
      const opener = element("button", "base-move base-column", "⌄");
      opener.type = "button";
      opener.setAttribute("aria-label", `${name} column`);
      opener.setAttribute("aria-haspopup", "menu");
      opener.addEventListener("click", () =>
        columnMenu(cell, opener, name, () =>
          on.fill(
            key,
            name,
            shownRows.map(({ id }) => id),
          ),
        ),
      );
      cell.append(opener);
      return cell;
    }),
  );
  const thead = element("thead", "");
  thead.append(head);
  const body = element("tbody", "");
  const commit = (row: BaseRow, key: string, value: PropertyValue, from: HTMLElement, focus: string): void => commitEdit(on, row.id, key, value, from, focus);
  for (const row of shownRows) {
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

/** A board's column: the notes that hold one value of the grouping property, or none. */
interface Lane {
  title: string;
  value?: PropertyValue;
  rows: BaseRow[];
}

const kindRank = (value: PropertyValue): number => ("number" in value ? 0 : "date" in value ? 1 : "text" in value ? 2 : "bool" in value ? 3 : 4);

/** Numbers by value, days and text in reading order, yes before no. */
function compareValues(a: PropertyValue, b: PropertyValue): number {
  const rank = kindRank(a) - kindRank(b);
  if (rank !== 0) return rank;
  if ("number" in a && "number" in b) return a.number - b.number;
  if ("bool" in a && "bool" in b) return Number(b.bool) - Number(a.bool);
  return shown(a).localeCompare(shown(b), undefined, { numeric: true });
}

/** One lane for each value in sorted order, then one for the notes without the property, or with it empty, when there are any. */
function lanesOf(rows: BaseRow[], column: string, title: string): Lane[] {
  const found = new Map<string, { value: PropertyValue; rows: BaseRow[] }>();
  const without: BaseRow[] = [];
  for (const row of rows) {
    const value = row.values[column];
    if (value === undefined || ("text" in value && value.text === "")) {
      without.push(row);
      continue;
    }
    const id = JSON.stringify(value);
    const lane = found.get(id) ?? { value, rows: [] };
    lane.rows.push(row);
    found.set(id, lane);
  }
  const lanes: Lane[] = [...found.values()].sort((a, b) => compareValues(a.value, b.value)).map(({ value, rows: held }) => ({ title: shown(value), value, rows: held }));
  return without.length > 0 ? [...lanes, { title: `No ${title}`, rows: without }] : lanes;
}

/**
 * A card's Move menu, drawn under the card so a scroller never clips it. It stays until the board
 * draws again after the move, so focus can follow the card to its new column.
 */
function toggleMenu(card: HTMLElement, mover: HTMLButtonElement, name: string, targets: Lane[], pick: (lane: Lane) => void): void {
  const open = card.querySelector(".base-menu");
  if (open) {
    open.remove();
    return;
  }
  const menu = element("div", "base-menu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", `Move ${name} to`);
  const items = targets.map((lane) => {
    const item = element("button", "base-menu-item", lane.title);
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.dataset.cell = mover.dataset.cell;
    item.addEventListener("click", () => {
      if (menu.dataset.moving !== undefined) return;
      menu.dataset.moving = "";
      pick(lane);
    });
    return item;
  });
  menu.append(...items);
  menu.addEventListener("keydown", (event) => {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      menu.remove();
      mover.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    }
  });
  card.append(menu);
  items[0]?.focus();
}

/**
 * Lets a card be dragged onto another column with the pointer (M28.7). A press that moves less than
 * 4 px stays a click. Escape while dragging puts the card back, and a drag never opens the note.
 */
function draggable(card: HTMLElement, own: Lane, lanes: Lane[], drop: (lane: Lane) => void): void {
  let dragged = false;
  card.addEventListener(
    "click",
    (event) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
  card.addEventListener("pointerdown", (start) => {
    if (start.button !== 0) return;
    const strip = card.closest(".base-board");
    let ghost: HTMLElement | undefined;
    let over: HTMLElement | undefined;
    const laneAt = (x: number, y: number): HTMLElement | undefined => {
      const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(".base-column");
      const lane = hit && strip?.contains(hit) ? lanes[Number(hit.dataset.lane)] : undefined;
      return lane && lane !== own && lane.value !== undefined ? hit ?? undefined : undefined;
    };
    const move = (event: PointerEvent): void => {
      if (!ghost) {
        if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 4) return;
        ghost = card.cloneNode(true) as HTMLElement;
        ghost.classList.add("base-ghost");
        ghost.removeAttribute("aria-label");
        ghost.setAttribute("aria-hidden", "true");
        ghost.style.width = `${card.getBoundingClientRect().width}px`;
        document.body.append(ghost);
        card.classList.add("base-dragging");
        dragged = true;
      }
      ghost.style.left = `${event.clientX + 6}px`;
      ghost.style.top = `${event.clientY + 6}px`;
      const target = laneAt(event.clientX, event.clientY);
      if (target === over) return;
      over?.classList.remove("base-drop");
      target?.classList.add("base-drop");
      over = target;
    };
    const finish = (dropped: boolean): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      ghost?.remove();
      card.classList.remove("base-dragging");
      over?.classList.remove("base-drop");
      const lane = dropped && over ? lanes[Number(over.dataset.lane)] : undefined;
      if (lane) drop(lane);
    };
    const up = (): void => finish(true);
    const cancel = (): void => finish(false);
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || !ghost) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  });
}

/**
 * A board (M28.7): a column for each value of `groupBy`, cards in the rows' order, and each card's
 * other columns as small lines. Moving a card, by drag or by its Move menu, sets that property in
 * the card's note through the same edit a cell makes. A column of notes without the value takes no move.
 */
function boardOf(base: Base, view: BaseView, groupBy: string, reply: BaseRows, on: BaseHost): HTMLElement {
  if (reply.unreadable.length > 0) return element("p", "base-note", `Margin cannot read ${reply.unreadable.join(", ")}, so this base shows no notes.`);
  if (reply.rows.length === 0) return element("p", "base-note", "No notes match.");
  const key = keyOf(groupBy);
  const lanes = lanesOf(view.limit === undefined ? reply.rows : reply.rows.slice(0, view.limit), groupBy, heading(base, groupBy));
  const strip = element("div", "base-board");
  lanes.forEach((lane, at) => {
    const column = element("section", "base-column");
    column.setAttribute("role", "group");
    column.setAttribute("aria-label", lane.title);
    column.dataset.lane = String(at);
    const head = element("header", "base-column-head");
    head.append(element("span", "base-column-name", lane.title), element("span", "base-column-count", String(lane.rows.length)));
    const list = element("ul", "base-cards");
    const targets = key === undefined ? [] : lanes.filter((other) => other !== lane && other.value !== undefined);
    for (const row of lane.rows) {
      const name = shown(row.values["file.name"]) || row.id;
      const card = element("li", "base-card");
      card.setAttribute("aria-label", name);
      const top = element("div", "base-card-top");
      const link = element("button", "base-open", name);
      link.type = "button";
      link.addEventListener("click", () => on.open(row.id));
      top.append(link);
      const move = (target: Lane): void => {
        if (key !== undefined && target.value !== undefined) commitEdit(on, row.id, key, target.value, card, cellKey(row.id, "move"));
      };
      if (targets.length > 0) {
        const mover = element("button", "base-move", "⋯");
        mover.type = "button";
        mover.setAttribute("aria-label", `Move ${name}`);
        mover.dataset.cell = cellKey(row.id, "move");
        mover.addEventListener("click", () => toggleMenu(card, mover, name, targets, move));
        top.append(mover);
        draggable(card, lane, lanes, move);
      }
      card.append(top);
      for (const column of view.order) {
        const value = row.values[column];
        if (column === "file.name" || column === groupBy || value === undefined) continue;
        const line = element("div", "base-card-line");
        line.append(element("span", "base-card-key", heading(base, column)), element("span", "", shown(value)));
        card.append(line);
      }
      list.append(card);
    }
    column.append(head, list);
    strip.append(column);
  });
  return strip;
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
  keepFocus(container, yaml);
  container.replaceChildren();
  container.classList.add("base-view");
  container.dataset.source = yaml;
  container.tabIndex = -1;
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
  const groupBy = view.groupBy;
  if (view.type === "board" && groupBy === undefined) {
    body.replaceChildren(element("p", "base-note", "This board needs groupBy to sort its cards into columns."));
    return;
  }
  const columns = view.type !== "board" || groupBy === undefined || view.order.includes(groupBy) ? view.order : [...view.order, groupBy];
  void on
    .evaluate(view.filter, columns)
    .catch((): BaseRows | null => null)
    .then((reply) => {
      if (reply === null) {
        body.replaceChildren(element("p", "base-note", "Margin could not read the notes for this base."));
        return;
      }
      body.replaceChildren(view.type === "board" && groupBy !== undefined ? boardOf(base, view, groupBy, reply, on) : table(base, view, reply, on));
      if (container.contains(body)) restoreFocus(container, yaml, body);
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
