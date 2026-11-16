import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, keymap, type Panel, showPanel } from "@codemirror/view";
import type { NotePeek, SnapshotItem } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";
import { compareVersions, type DiffRow, type Piece } from "./prose-diff";
import { snapshotLabel } from "./restore-section";

// M24.54: Compare with Snapshot… shows the open note against one of its snapshots, block by block
// and word by word, with a moved block or section shown as moved.

/** What the command asks of native and the page. */
export interface CompareSource {
  list(id: string): Promise<SnapshotItem[]>;
  read(id: string, name: string): Promise<NotePeek>;
  currentId(): string;
  notice(text: string): void;
}

let source: CompareSource | undefined;

export function connectCompare(next: CompareSource): void {
  source = next;
}

type Counts = ReturnType<typeof compareVersions>["counts"];

/** The words above the comparison: what changed, came, went and moved, or that nothing did. */
export function summaryOf(counts: Counts): string {
  const parts = [`${counts.changed} changed`, `${counts.added} added`, `${counts.removed} removed`, `${counts.moved} moved`].filter((part) => !part.startsWith("0 "));
  return parts.length === 0 ? "No changes since this snapshot." : parts.join(", ");
}

export type ShownRow = DiffRow | { kind: "folded"; count: number; at: number };

/** The rows with each run of blocks that are the same as one row that counts them. */
export function shownRows(rows: readonly DiffRow[]): ShownRow[] {
  const shown: ShownRow[] = [];
  for (const row of rows) {
    const last = shown[shown.length - 1];
    if (row.kind === "same" && last?.kind === "folded") last.count += 1;
    else if (row.kind === "same") shown.push({ kind: "folded", count: 1, at: row.at ?? 0 });
    else shown.push(row);
  }
  return shown;
}

const firstWords = (pieces: readonly Piece[]) => {
  const words = pieces
    .filter((piece) => piece.kind !== "removed")
    .map((piece) => piece.text)
    .join("")
    .split(/\s+/)
    .filter((word) => word !== "");
  return words.length > 5 ? `${words.slice(0, 5).join(" ")}…` : words.join(" ");
};

/** The small label over a row: its kind, and for the place a group left, what moved and which way. */
export function kickerOf(row: DiffRow, rows: readonly DiffRow[]): string {
  switch (row.kind) {
    case "same":
      return "";
    case "changed":
      return "Changed";
    case "added":
      return "Added";
    case "removed":
      return "Removed";
    case "moved":
      return "Moved here";
    case "movedAway": {
      const away = rows.indexOf(row);
      const arrived = rows.findIndex((other) => other.kind === "moved" && other.group === row.group);
      const what = row.section ?? firstWords(rows[arrived]?.pieces ?? []);
      return `${what} moved ${arrived > away ? "down" : "up"}`;
    }
  }
}

interface Comparison {
  label: string;
  rows: readonly DiffRow[];
  counts: Counts;
}

const showComparison = StateEffect.define<Comparison | null>();
const showSnapshots = StateEffect.define<readonly SnapshotRow[] | null>();

interface SnapshotRow extends JumpRow {
  name: string;
}

/** The comparison while it is open. An edit to the note closes it, since its places no longer hold. */
const shownComparison = StateField.define<Comparison | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(showComparison)) return effect.value;
    return transaction.docChanged ? null : value;
  },
  provide: (field) => showPanel.from(field, (value) => (value ? createComparison : null)),
});

const shownSnapshots = StateField.define<readonly SnapshotRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showSnapshots)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createSnapshots : null)),
});

function piecesInto(holder: HTMLElement, pieces: readonly Piece[]): void {
  for (const piece of pieces) {
    const part = document.createElement(piece.kind === "removed" ? "del" : piece.kind === "added" ? "ins" : "span");
    part.textContent = piece.text;
    holder.append(part);
  }
}

function createComparison(view: EditorView): Panel {
  const comparison = view.state.field(shownComparison);
  const dom = document.createElement("section");
  dom.className = "cm-compare";
  dom.setAttribute("aria-label", "Comparison");
  const header = document.createElement("header");
  const title = document.createElement("h2");
  title.textContent = `Compared with ${comparison?.label ?? ""}`;
  const summary = document.createElement("p");
  summary.className = "cm-compare-summary";
  summary.textContent = comparison ? summaryOf(comparison.counts) : "";
  const done = document.createElement("button");
  done.type = "button";
  done.textContent = "Done";
  done.addEventListener("click", () => close(view));
  header.append(title, summary, done);
  const list = document.createElement("ol");
  const rows = comparison?.rows ?? [];
  for (const row of shownRows(rows)) {
    const item = document.createElement("li");
    item.dataset.kind = row.kind;
    if (row.kind === "folded") {
      item.className = "cm-compare-same";
      item.textContent = row.count === 1 ? "1 block the same" : `${row.count} blocks the same`;
    } else {
      const kicker = document.createElement("span");
      kicker.className = "cm-compare-kicker";
      kicker.textContent = kickerOf(row, rows);
      const text = document.createElement("div");
      text.className = "cm-compare-text";
      piecesInto(text, row.pieces);
      item.append(kicker, text);
    }
    const at = row.at;
    if (at !== undefined) {
      item.addEventListener("click", () => {
        view.dispatch({ selection: { anchor: Math.min(at, view.state.doc.length) }, scrollIntoView: true });
        view.focus();
      });
    }
    list.append(item);
  }
  dom.append(header, list);
  return { dom, top: true };
}

function close(view: EditorView): void {
  view.dispatch({ effects: [showComparison.of(null), showSnapshots.of(null)] });
  view.focus();
}

async function compareWith(view: EditorView, row: SnapshotRow): Promise<void> {
  const current = source;
  if (!current) return;
  const read = await current.read(current.currentId(), row.name);
  if ("problem" in read) return current.notice(read.problem);
  const { rows, counts } = compareVersions(read.text, view.state.doc.toString());
  view.dispatch({ effects: [showSnapshots.of(null), showComparison.of({ label: row.text, rows, counts })] });
  view.focus();
}

function createSnapshots(view: EditorView): Panel {
  return jumpListPanel<SnapshotRow>(view, {
    placeholder: "Filter snapshots",
    label: "Snapshots to compare with",
    rows: (state) => state.field(shownSnapshots) ?? [],
    none: "No snapshots of this note yet",
    noMatch: "No matching snapshots",
    stale: (update) => update.startState.field(shownSnapshots) !== update.state.field(shownSnapshots),
    jump: (row) => void compareWith(view, row),
    close: () => close(view),
  });
}

/** Compare with Snapshot…: lists the open note's snapshots, newest first, and compares the chosen one. */
export const compareWithSnapshot: Command = (view) => {
  const current = source;
  if (!current) return false;
  const now = new Date();
  void current.list(current.currentId()).then((items) => {
    const rows = items.map((item) => ({ name: item.name, text: snapshotLabel(new Date(item.at), now) }));
    view.dispatch({ effects: [showComparison.of(null), showSnapshots.of(rows)] });
    getPanel(view, createSnapshots)?.dom.querySelector("input")?.focus();
  });
  return true;
};

const escape = keymap.of([
  {
    key: "Escape",
    run: (view) => {
      if (view.state.field(shownComparison, false) === null) return false;
      close(view);
      return true;
    },
  },
]);

export const comparisonPanels = [shownComparison, shownSnapshots, escape];
