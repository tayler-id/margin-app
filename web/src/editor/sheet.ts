import { sheetRows } from "../commands/sheet-rows";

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
 * ⌘/: shows the shortcut sheet over the panel, or closes it when it is open. Its rows are the
 * command table's. Esc, Done and a click outside close it, and `restore` puts focus back.
 */
export function toggleShortcutSheet(restore: () => void): void {
  if (open) {
    open.close();
    return;
  }
  const rows = sheetRows();
  const groups = [...order.filter((group) => rows.some((row) => row.group === group)), ...new Set(rows.map((row) => row.group).filter((group) => !order.includes(group)))];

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
  for (const group of groups) {
    const section = element("section", "");
    section.append(element("h3", "", group));
    for (const row of rows.filter((candidate) => candidate.group === group)) {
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
