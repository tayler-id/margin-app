import type { Place } from "../commands/keys";
import { paletteRows, type PaletteRow } from "../commands/palette-rows";
import { allCommands, resolved } from "../commands/registry";

export interface PaletteActions {
  /** Which places' commands can run now. The editor's cannot while only the preview shows. */
  places: ReadonlySet<Place>;
  /** Lists one group alone, as ⌘J does for AI. */
  group?: string;
  /** A group that cannot run now, as AI cannot on a read-only note. */
  without?: string;
  run(row: PaletteRow): void;
  /** Esc, a click outside, or ⇧⌘P again. */
  dismiss(): void;
}

let open: { dismiss(): void; close(): void } | undefined;

/** Closes the palette without telling native, which asked for this. */
export function closePalette(): void {
  open?.close();
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * One question over the panel. Enter answers it, and Esc or a click outside drops it. `filled`
 * starts the field with a text to change, selected, under a kicker that says what it is, since a
 * field that holds text shows no placeholder.
 */
export function askInPalette(question: string, answer: (text: string) => void, dismiss: () => void, filled?: { kicker: string; text: string }): void {
  const backdrop = element("div", "palette-backdrop");
  const palette = element("div", "palette");
  const input = element("input", "palette-input");
  input.type = "text";
  input.placeholder = question;
  input.spellcheck = false;
  input.setAttribute("aria-label", question);
  if (filled) {
    palette.append(element("div", "palette-kicker palette-question", filled.kicker));
    input.value = filled.text;
  }
  palette.append(input);
  backdrop.append(palette);
  const close = () => backdrop.remove();
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    close();
    if (event.key === "Enter" && input.value.trim() !== "") answer(input.value.trim());
    else dismiss();
  });
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target !== backdrop) return;
    event.preventDefault();
    close();
    dismiss();
  });
  document.body.append(backdrop);
  input.focus();
  input.select();
}

/** ⇧⌘P: the command palette over the panel, or closes it when it is open. */
export function togglePalette(actions: PaletteActions): void {
  if (open) {
    open.dismiss();
    return;
  }
  const backdrop = element("div", "palette-backdrop");
  const palette = element("div", "palette");
  palette.setAttribute("role", "dialog");
  palette.setAttribute("aria-modal", "true");
  palette.setAttribute("aria-label", "Commands");
  const input = element("input", "palette-input");
  input.type = "text";
  input.placeholder = "Type a command";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", "Command");
  input.setAttribute("aria-expanded", "true");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "palette-list");
  const list = element("div", "palette-list");
  list.id = "palette-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Commands");
  palette.append(input, list);
  backdrop.append(palette);

  let rows: readonly PaletteRow[] = [];
  let chosen = 0;

  const close = () => {
    window.removeEventListener("blur", dismiss);
    backdrop.remove();
    open = undefined;
  };
  function dismiss() {
    close();
    actions.dismiss();
  }
  const run = (row: PaletteRow | undefined) => {
    if (!row) return;
    close();
    actions.run(row);
  };
  const choose = (index: number) => {
    chosen = Math.min(Math.max(index, 0), rows.length - 1);
    for (const [at, node] of [...list.querySelectorAll<HTMLElement>(".palette-row")].entries()) {
      node.setAttribute("aria-selected", String(at === chosen));
      if (at !== chosen) continue;
      input.setAttribute("aria-activedescendant", node.id);
      node.scrollIntoView({ block: "nearest" });
    }
  };
  const render = () => {
    const commands = allCommands().filter(({ group }) => (actions.group === undefined || group === actions.group) && group !== actions.without);
    rows = paletteRows(input.value, commands, resolved(), actions.places);
    list.replaceChildren();
    input.removeAttribute("aria-activedescendant");
    if (rows.length === 0) list.append(element("div", "palette-empty", "No commands"));
    let kicker = "";
    for (const [at, row] of rows.entries()) {
      if (row.kicker !== kicker) {
        kicker = row.kicker;
        const label = element("div", "palette-kicker", kicker);
        label.setAttribute("role", "presentation");
        list.append(label);
      }
      const line = element("div", "palette-row");
      line.id = `palette-row-${at}`;
      line.setAttribute("role", "option");
      line.append(element("span", "palette-title", row.title));
      if (row.caps.length > 0) {
        const keys = element("span", "palette-keys");
        keys.append(...row.caps.map((cap) => element("span", "keycap", cap)));
        line.append(keys);
      }
      line.addEventListener("mousemove", () => {
        if (chosen !== at) choose(at);
      });
      line.addEventListener("mousedown", (event) => event.preventDefault());
      line.addEventListener("click", () => run(row));
      list.append(line);
    }
    choose(0);
  };

  input.addEventListener("input", render);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") choose(chosen + 1);
    else if (event.key === "ArrowUp") choose(chosen - 1);
    else if (event.key === "Enter") run(rows[chosen]);
    else if (event.key === "Escape") dismiss();
    else if (event.key !== "Tab") return;
    event.preventDefault();
  });
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target !== backdrop) return;
    event.preventDefault();
    dismiss();
  });

  // The panel closing takes the page's focus, and the palette must not wait there for its return.
  window.addEventListener("blur", dismiss);
  document.body.append(backdrop);
  render();
  input.focus();
  open = { dismiss, close };
}
