import { type ChangeDesc, type EditorState, StateEffect, StateField, type Text } from "@codemirror/state";
import { type EditorView, keymap, type Panel, showPanel } from "@codemirror/view";
import type { HealthBackup, HealthIssue, NoteId } from "../bridge/protocol";
import { retryImages } from "./inline-images";
import { snapshotLabel } from "./restore-section";

const wikilink = /(!?)\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]/g;
const markdown = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+"[^"\n]*")?\s*\)/g;

/** A link's place in a line, and the text Remove Link leaves there. */
export interface LinkSpan {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/**
 * The link to `target` in `line`, the `nth` in the line's order when it has several, or null when
 * it has fewer (M16.3). A wikilink leaves its alias or its name with the heading after a space, a
 * Markdown link its text, and an image or an embed nothing.
 */
export function linkTo(line: string, target: string, nth = 0): LinkSpan | null {
  const found: LinkSpan[] = [];
  for (const match of line.matchAll(wikilink)) {
    if ((match[2] ?? "").trim() !== target) continue;
    const text = match[1] === "!" ? "" : (match[3] ?? target.replace("#", " ")).trim();
    found.push({ from: match.index, to: match.index + match[0].length, text });
  }
  for (const match of line.matchAll(markdown)) {
    if ((match[3] ?? "").replace(/^<(.*)>$/, "$1") !== target) continue;
    found.push({ from: match.index, to: match.index + match[0].length, text: match[1] === "!" ? "" : (match[2] ?? "") });
  }
  return found.sort((a, b) => a.from - b.from)[nth] ?? null;
}

/** The line with its first link to `target` turned into its text, or null when the line has no such link. */
export function unlink(line: string, target: string): string | null {
  const found = linkTo(line, target);
  return found === null ? null : line.slice(0, found.from) + found.text + line.slice(found.to);
}

/** An issue and where its link sits in the note. A link the page cannot find sits at its line's start, with no length. */
export interface Row {
  readonly issue: HealthIssue;
  readonly from: number;
  readonly to: number;
}

/** Each issue at its link in `doc`. A second issue for one target on a line takes the line's second link to it. */
export function placed(issues: readonly HealthIssue[], doc: Text): Row[] {
  const seen = new Map<string, number>();
  return issues.map((issue) => {
    const line = doc.line(Math.max(1, Math.min(issue.line + 1, doc.lines)));
    const key = `${issue.line}\n${issue.target}`;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    const found = linkTo(line.text, issue.target, nth);
    return found === null ? { issue, from: line.from, to: line.from } : { issue, from: line.from + found.from, to: line.from + found.to };
  });
}

/**
 * The rows after `changes` made `doc` (M16.F3). Each row moves with its link, and a row goes when
 * an edit leaves no link to its target there, since the report no longer describes it.
 */
export function followed(rows: readonly Row[], changes: ChangeDesc, doc: Text): readonly Row[] {
  return rows.flatMap((row) => {
    const from = changes.mapPos(row.from, 1);
    if (row.to === row.from) return [{ issue: row.issue, from, to: from }];
    const to = changes.mapPos(row.to, -1);
    return linkTo(doc.sliceString(from, Math.max(from, to)), row.issue.target) !== null ? [{ issue: row.issue, from, to }] : [];
  });
}

const what: Readonly<Record<HealthIssue["kind"], string>> = { missingNote: "Note not found", missingFile: "File not found", missingHeading: "Heading not found" };

interface Report {
  readonly id: NoteId;
  readonly rows: readonly Row[];
}

/** Shows a Note Health report, or closes the panel with null. */
export const setHealth = StateEffect.define<{ readonly id: NoteId; readonly issues: readonly HealthIssue[] } | null>();

/** A file Restore put back, by its path from the notes folder, whose rows go (M24.51). */
const fileBack = StateEffect.define<string>();

/**
 * The note a missing note's link names, as Create Note makes it. A Markdown path loses its `.md`,
 * and its encoding when its escapes are sound, so `100%.md` names "100%".
 */
export function noteName(target: string): string {
  if (!target.toLowerCase().endsWith(".md")) return target;
  const path = target.slice(0, -3);
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/**
 * The Note Health panel above the editor (M16.3): each broken link, missing file and missing
 * heading with its line, which a click goes to, and actions to create the note or remove the link.
 * The rows keep to their links while the note is edited.
 */
export function noteHealthPanel(open: (target: string) => void, restore: (backup: HealthBackup) => Promise<boolean>) {
  const report = StateField.define<Report | null>({
    create: () => null,
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setHealth)) return effect.value === null ? null : { id: effect.value.id, rows: placed(effect.value.issues, tr.newDoc) };
        if (effect.is(fileBack) && value !== null) value = { id: value.id, rows: value.rows.filter((row) => row.issue.backup?.path !== effect.value) };
      }
      if (value === null || !tr.docChanged) return value;
      return { id: value.id, rows: followed(value.rows, tr.changes, tr.newDoc) };
    },
    provide: (field) => showPanel.from(field, (shown) => (shown === null ? null : panel)),
  });

  function panel(view: EditorView): Panel {
    const dom = document.createElement("section");
    dom.className = "cm-note-health";
    dom.setAttribute("aria-label", "Note Health");
    const header = document.createElement("header");
    const title = document.createElement("h2");
    title.textContent = "Note Health";
    const done = document.createElement("button");
    done.type = "button";
    done.textContent = "Done";
    done.addEventListener("click", () => close(view));
    header.append(title, done);
    const none = document.createElement("p");
    none.className = "cm-note-health-none";
    none.textContent = "No broken links or missing images.";
    const list = document.createElement("ul");
    dom.append(header);

    const rowOf = (issue: HealthIssue) => view.state.field(report, false)?.rows.find((row) => row.issue === issue);

    function item(issue: HealthIssue): { row: HTMLLIElement; line: HTMLSpanElement } {
      const row = document.createElement("li");
      const go = document.createElement("button");
      go.type = "button";
      go.className = "cm-note-health-go";
      const line = document.createElement("span");
      line.className = "cm-note-health-line";
      const target = document.createElement("span");
      target.className = "cm-note-health-target";
      target.textContent = issue.target;
      const kind = document.createElement("span");
      kind.className = "cm-note-health-kind";
      kind.textContent = what[issue.kind];
      go.append(line, target, kind);
      go.addEventListener("click", () => {
        const at = rowOf(issue);
        if (at === undefined) return;
        view.dispatch({ selection: { anchor: view.state.doc.lineAt(at.from).from }, scrollIntoView: true });
        view.focus();
      });
      row.append(go);
      if (issue.kind === "missingNote") row.append(action("Create Note", () => open(noteName(issue.target))));
      const held = issue.backup;
      if (held !== undefined) {
        const button = action("Restore", () => {
          button.disabled = true;
          void restore(held).then((back) => {
            if (back) view.dispatch({ effects: [fileBack.of(held.path), retryImages.of(null)] });
            else button.disabled = false;
          });
        });
        button.title = `From the backup of ${snapshotLabel(new Date(held.at), new Date())}`;
        row.append(button);
      }
      row.append(
        action("Remove Link", () => {
          const at = rowOf(issue);
          if (at === undefined) return;
          const changed = unlink(view.state.sliceDoc(at.from, at.to), issue.target);
          if (changed !== null) view.dispatch({ changes: { from: at.from, to: at.to, insert: changed }, userEvent: "delete" });
        }),
      );
      return { row, line };
    }

    let drawn: readonly Row[] | null = null;
    let lines: HTMLSpanElement[] = [];

    // A keystroke under the open panel changes at most the line numbers, so the rows are built
    // again only when an issue joins or leaves.
    function draw(state: EditorState): void {
      const rows = state.field(report, false)?.rows ?? [];
      if (drawn === null || rows.length !== drawn.length || rows.some((row, at) => row.issue !== drawn?.[at]?.issue)) {
        const items = rows.map((row) => item(row.issue));
        lines = items.map((one) => one.line);
        list.replaceChildren(...items.map((one) => one.row));
        (rows.length === 0 ? list : none).remove();
        dom.append(rows.length === 0 ? none : list);
      }
      rows.forEach((row, at) => {
        const label = `Line ${state.doc.lineAt(row.from).number}`;
        const line = lines[at];
        if (line !== undefined && line.textContent !== label) line.textContent = label;
      });
      drawn = rows;
    }

    draw(view.state);
    return {
      dom,
      top: true,
      update(update) {
        if (update.state.field(report, false) !== update.startState.field(report, false)) draw(update.state);
      },
    };
  }

  function action(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-note-health-action";
    button.textContent = label;
    button.addEventListener("click", run);
    return button;
  }

  function close(view: EditorView): void {
    view.dispatch({ effects: setHealth.of(null) });
    view.focus();
  }

  const escape = keymap.of([
    {
      key: "Escape",
      run: (view) => {
        if (view.state.field(report, false) === null) return false;
        close(view);
        return true;
      },
    },
  ]);

  return [report, escape];
}
