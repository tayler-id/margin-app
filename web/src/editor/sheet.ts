import type { ShortcutRow } from "../bridge/protocol";
import { sheetShortcuts } from "./shortcuts";

/** The groups in reading order, the ones used most first. */
const order = ["Note", "View", "Window", "Edit", "Search field", "Format", "Blocks", "Lists", "Links", "Find", "Margin"];

let open: { close(): void } | undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * ⌘/: shows the shortcut sheet over the panel, or closes it when it is open. Native's rows come
 * from its menu and search field; the editor's come from the table its keymap is built from.
 * Esc, Done and a click outside close it, and `restore` puts focus back.
 */
export function toggleShortcutSheet(native: readonly ShortcutRow[], restore: () => void): void {
  if (open) {
    open.close();
    return;
  }
  const rows = [...native, ...sheetShortcuts.map(({ keys, action, group }) => ({ keys, action, place: group }))];
  const places = [...order.filter((place) => rows.some((row) => row.place === place)), ...new Set(rows.map((row) => row.place).filter((place) => !order.includes(place)))];

  const backdrop = element("div", "sheet-backdrop");
  const sheet = element("div", "sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Keyboard Shortcuts");
  sheet.tabIndex = -1;
  const done = element("button", "sheet-done", "Done");
  done.type = "button";
  const header = element("header", "");
  header.append(element("h2", "", "Keyboard Shortcuts"), done);
  const body = element("div", "sheet-body");
  sheet.append(header, body);
  for (const place of places) {
    const section = element("section", "");
    section.append(element("h3", "", place));
    for (const row of rows.filter((candidate) => candidate.place === place)) {
      const line = element("div", "sheet-row");
      line.append(element("span", "sheet-action", row.action), element("kbd", "sheet-keys", row.keys));
      section.append(line);
    }
    body.append(section);
  }
  backdrop.append(sheet);

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
    open = undefined;
    restore();
  };
  window.addEventListener("keydown", onKey, true);
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target === backdrop) close();
  });
  done.addEventListener("click", close);
  document.body.append(backdrop);
  sheet.focus();
  open = { close };
}
