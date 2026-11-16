import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { EditorMode, LayoutEntry, PageLayout } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.60: Save Layout… keeps the open tabs, the reference note, the panel's columns and size and
// the mode under a name, as Obsidian's Workspaces keeps a layout, and Layouts… puts one back.

const modeNames: Record<EditorMode, string> = { edit: "Editor", split: "Editor and Preview", preview: "Preview" };

/** A layout's row under its name: how many tabs it opens and its mode, by the mode's menu name. */
export function layoutDetail(entry: LayoutEntry): string {
  return `${entry.tabs === 1 ? "1 tab" : `${entry.tabs} tabs`} · ${modeNames[entry.mode]}`;
}

/** The page's part of a layout: the tabs, which is current, and the note pinned beside the draft. */
export interface PagePart {
  tabs: string[];
  current: number;
  reference: string | null;
}

/** What the commands ask of native and of the page, so this module loads with no DOM. */
export interface LayoutHost {
  list(): Promise<LayoutEntry[]>;
  save(name: string, page: PagePart): Promise<{ replaced: boolean }>;
  load(name: string): Promise<PageLayout>;
  remove(name: string): Promise<void>;
  page(): PagePart;
  restore(page: PagePart): void;
  /** Asks one question in the palette, and answers only with text that is not blank. */
  ask(question: string, answer: (text: string) => void): void;
  notice(text: string): void;
}

let host: LayoutHost | undefined;

export function connectLayouts(next: LayoutHost): void {
  host = next;
}

interface LayoutRow extends JumpRow {
  name: string;
}

const showLayouts = StateEffect.define<readonly LayoutRow[] | null>();

const shownLayouts = StateField.define<readonly LayoutRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showLayouts)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createLayouts : null)),
});

const rowsOf = (entries: readonly LayoutEntry[]): LayoutRow[] => entries.map((entry) => ({ name: entry.name, text: entry.name, detail: layoutDetail(entry) }));

function close(view: EditorView): void {
  view.dispatch({ effects: showLayouts.of(null) });
  view.focus();
}

async function load(view: EditorView, current: LayoutHost, row: LayoutRow): Promise<void> {
  close(view);
  const page = await current.load(row.name);
  if ("problem" in page) current.notice(page.problem);
  else current.restore(page);
}

async function remove(view: EditorView, current: LayoutHost, row: LayoutRow): Promise<void> {
  await current.remove(row.name);
  const rows = rowsOf(await current.list());
  view.dispatch({ effects: showLayouts.of(rows.length === 0 ? null : rows) });
  if (rows.length === 0) view.focus();
  current.notice(`Deleted the layout ${row.name}.`);
}

function createLayouts(view: EditorView): Panel {
  return jumpListPanel<LayoutRow>(view, {
    placeholder: "Filter layouts",
    label: "Layouts",
    rows: (state) => state.field(shownLayouts) ?? [],
    none: "No layouts",
    noMatch: "No matching layouts",
    stale: (update) => update.startState.field(shownLayouts) !== update.state.field(shownLayouts),
    jump: (row) => {
      if (host) void load(view, host, row);
    },
    close: () => close(view),
    actions: [
      {
        label: "Delete",
        keys: "⌘⌫",
        pressed: (event) => event.key === "Backspace" && event.metaKey,
        offered: () => true,
        run: (row) => {
          if (host) void remove(view, host, row);
        },
      },
    ],
  });
}

/** Layouts…: the layouts saved for this notes folder, by name. Enter puts one back, and ⌘⌫ deletes it. */
export const layoutList: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.list().then((entries) => {
    if (entries.length === 0) {
      current.notice("No layouts are saved. Save Layout… saves one.");
      return;
    }
    view.dispatch({ effects: showLayouts.of(rowsOf(entries)) });
    getPanel(view, createLayouts)?.dom.querySelector("input")?.focus();
  });
  return true;
};

/** Save Layout…: asks for a name in the palette and saves the current layout under it, replacing one of that name. */
export const saveLayout: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  current.ask("Name the layout", (name) => {
    void current.save(name, current.page()).then(({ replaced }) => current.notice(`${replaced ? "Replaced" : "Saved"} the layout ${name}.`));
  });
  return true;
};

export const layoutPanels = [shownLayouts];
