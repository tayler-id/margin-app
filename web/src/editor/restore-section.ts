import { language } from "@codemirror/language";
import { EditorState, StateEffect, StateField, type TransactionSpec } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { NotePeek, SnapshotItem } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";
import { type Found, headingsIn } from "./move-section";

// M24.26: Restore Section from Snapshot… puts one section back as a snapshot held it.

/** What the list needs of native and of the page, so this module loads with no DOM, as the command tests do. */
export interface SnapshotSource {
  list(id: string): Promise<SnapshotItem[]>;
  read(id: string, name: string): Promise<NotePeek>;
  currentId(): string;
  notice(text: string): void;
}

let source: SnapshotSource | undefined;

export function connectSnapshots(snapshots: SnapshotSource): void {
  source = snapshots;
}

/** A section: where it sits, its heading's level and words, and which of the headings with both it is, from 0. */
export interface Section {
  from: number;
  to: number;
  level: number;
  text: string;
  ordinal: number;
}

/** What a snapshot holds of a section: none, the same text as now, or other text. */
export type Version = { kind: "missing" } | { kind: "same" } | { kind: "differs"; text: string };

/** The section the caret is in, as Move Section reads it. Null above the first heading and under a heading with no words. */
export function sectionAt(state: EditorState, pos: number): Section | null {
  const headings = headingsIn(state);
  const index = headings.findLastIndex(({ line }) => line <= pos);
  const top = headings[index];
  return top && top.text !== "" ? span(state, headings, index) : null;
}

/** The section of the heading at `index`: from its line to the next heading of its level or above. */
function span(state: EditorState, headings: readonly Found[], index: number): Section | null {
  const top = headings[index];
  if (!top) return null;
  const next = headings.findIndex((heading, at) => at > index && heading.level <= top.level);
  const ordinal = headings.slice(0, index).filter((heading) => heading.level === top.level && heading.text === top.text).length;
  return { from: top.line, to: next < 0 ? state.doc.length : (headings[next]?.line ?? state.doc.length), level: top.level, text: top.text, ordinal };
}

/** The section in `state` whose heading has the level and words of `like`, the same one when several share them. */
export function sectionLike(state: EditorState, like: Section): Section | null {
  const headings = headingsIn(state);
  const matching = headings.flatMap((heading, index) => (heading.level === like.level && heading.text === like.text ? [index] : []));
  const index = matching[like.ordinal];
  return index === undefined ? null : span(state, headings, index);
}

/** What `snapshot` holds of `section` in `state`, by its heading's level and words. */
export function versionOf(state: EditorState, section: Section, snapshot: EditorState): Version {
  const found = sectionLike(snapshot, section);
  if (!found) return { kind: "missing" };
  const text = snapshot.sliceDoc(found.from, found.to);
  return text.trimEnd() === state.sliceDoc(section.from, section.to).trimEnd() ? { kind: "same" } : { kind: "differs", text };
}

/** Puts `version` in place of `section`, keeping the blank lines that end the section now, in one edit. */
export function restore(state: EditorState, section: Section, version: string): TransactionSpec {
  const trailing = /\s*$/.exec(state.sliceDoc(section.from, section.to))?.[0] ?? "";
  return { changes: { from: section.from, to: section.to, insert: version.trimEnd() + trailing }, selection: { anchor: section.from }, scrollIntoView: true, userEvent: "input.restore" };
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (value: number) => String(value).padStart(2, "0");

/** "Today 10:42", "Yesterday 18:03" or "Tue 11 Nov 09:15", in the Mac's own time zone. */
export function snapshotLabel(at: Date, now: Date): string {
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  return `${weekdays[at.getDay()]} ${at.getDate()} ${months[at.getMonth()]} ${time}`;
}

interface SnapshotRow extends JumpRow {
  name: string;
}

interface Shown {
  rows: readonly SnapshotRow[];
  section: Section;
}

const showSnapshots = StateEffect.define<Shown | null>();

const shownSnapshots = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showSnapshots)) shown = effect.value;
    return shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createList : null)),
});

function closeList(view: EditorView): void {
  view.dispatch({ effects: showSnapshots.of(null) });
  view.focus();
}

/** The note's text as a state the editor's own parser reads, so headings read as the editor's do. */
function parsed(view: EditorView, text: string): EditorState {
  const parser = view.state.facet(language);
  return EditorState.create({ doc: text, extensions: parser ? [parser.extension] : [] });
}

/** Each snapshot's text is read once while the list is open. */
const reads = new Map<string, Promise<NotePeek>>();

function read(id: string, name: string): Promise<NotePeek> {
  const key = `${id}\u0000${name}`;
  let found = reads.get(key);
  if (!found) {
    found = source ? source.read(id, name).catch(() => ({ problem: "Margin could not read that snapshot." })) : Promise.resolve({ problem: "Margin could not read that snapshot." });
    reads.set(key, found);
  }
  return found;
}

/** Up to 12 lines of the snapshot's section, then a count of the rest, or why there is none. */
function below(view: EditorView, row: SnapshotRow, section: Section): Node {
  const box = document.createElement("div");
  box.className = "snapshot-version";
  const id = source?.currentId() ?? "";
  void read(id, row.name).then((peek) => {
    if ("problem" in peek) return box.replaceChildren(line("snapshot-version-note", peek.problem));
    const version = versionOf(view.state, section, parsed(view, peek.text));
    if (version.kind === "missing") return box.replaceChildren(line("snapshot-version-note", `No section ${section.text} in this snapshot.`));
    if (version.kind === "same") return box.replaceChildren(line("snapshot-version-note", "Same as now."));
    const lines = version.text.trimEnd().split("\n");
    const shown = lines.slice(0, 12).map((text) => line("snapshot-version-line", text));
    const rest = lines.length - shown.length;
    box.replaceChildren(...shown, ...(rest > 0 ? [line("snapshot-version-note", `${rest} more ${rest === 1 ? "line" : "lines"}`)] : []));
  });
  return box;
}

function line(className: string, text: string): HTMLElement {
  const node = document.createElement("div");
  node.className = className;
  node.textContent = text;
  return node;
}

async function restoreFrom(view: EditorView, row: SnapshotRow, section: Section): Promise<void> {
  const peek = await read(source?.currentId() ?? "", row.name);
  if ("problem" in peek) return source?.notice(peek.problem);
  const now = sectionLike(view.state, section);
  if (!now) return source?.notice(`${section.text} is no longer in this note.`);
  const version = versionOf(view.state, now, parsed(view, peek.text));
  if (version.kind === "missing") return source?.notice(`The snapshot from ${row.text} has no section ${section.text}.`);
  if (version.kind === "same") return source?.notice(`${section.text} in the snapshot from ${row.text} is the same as now.`);
  closeList(view);
  view.dispatch(restore(view.state, now, version.text));
  source?.notice(`Restored ${section.text} from ${row.text}. ⌘Z puts it back.`);
}

function createList(view: EditorView): Panel {
  const section = () => view.state.field(shownSnapshots)?.section;
  return jumpListPanel<SnapshotRow>(view, {
    placeholder: "Filter snapshots",
    label: "Snapshots",
    rows: (state) => state.field(shownSnapshots)?.rows ?? [],
    none: "No snapshots of this note yet",
    noMatch: "No matching snapshots",
    note: (state) => {
      const shown = state.field(shownSnapshots);
      return shown && shown.rows.length > 0 ? `Enter puts back ${shown.section.text} only` : "";
    },
    stale: (update) => update.startState.field(shownSnapshots) !== update.state.field(shownSnapshots),
    jump: (row) => {
      const at = section();
      if (at) void restoreFrom(view, row, at);
    },
    close: () => closeList(view),
  });
}

/** Restore Section from Snapshot…: lists the open note's snapshots for the caret's section. */
export const restoreSection: Command = (view) => {
  if (!source) return false;
  const section = sectionAt(view.state, view.state.selection.main.head);
  if (!section) {
    source.notice("Put the caret in a section under a heading to restore it.");
    return true;
  }
  const id = source.currentId();
  reads.clear();
  const now = new Date();
  void source.list(id).then((items) => {
    const rows = items.map((item): SnapshotRow => {
      const row: SnapshotRow = { name: item.name, text: snapshotLabel(new Date(item.at), now) };
      row.below = () => below(view, row, section);
      return row;
    });
    view.dispatch({ effects: showSnapshots.of({ rows, section }) });
    getPanel(view, createList)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const snapshotList = [shownSnapshots];
