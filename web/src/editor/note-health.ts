import { StateEffect, StateField } from "@codemirror/state";
import { type EditorView, keymap, type Panel, showPanel } from "@codemirror/view";
import type { HealthIssue, NoteId } from "../bridge/protocol";

const wikilink = /(!?)\[\[([^\]|\n]*)(?:\|([^\]\n]*))?\]\]/g;
const markdown = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+"[^"\n]*")?\s*\)/g;

/**
 * The line with the first link to `target` turned into its text, or null when the line has no
 * such link (M16.3). A wikilink leaves its alias or its name with the heading after a space, a
 * Markdown link its text, and an image or an embed goes.
 */
export function unlink(line: string, target: string): string | null {
  for (const found of line.matchAll(wikilink)) {
    if ((found[2] ?? "").trim() !== target) continue;
    const text = found[1] === "!" ? "" : (found[3] ?? target.replace("#", " ")).trim();
    return line.slice(0, found.index) + text + line.slice((found.index ?? 0) + found[0].length);
  }
  for (const found of line.matchAll(markdown)) {
    if ((found[3] ?? "").replace(/^<(.*)>$/, "$1") !== target) continue;
    const text = found[1] === "!" ? "" : (found[2] ?? "");
    return line.slice(0, found.index) + text + line.slice((found.index ?? 0) + found[0].length);
  }
  return null;
}

const what: Readonly<Record<HealthIssue["kind"], string>> = { missingNote: "Note not found", missingFile: "File not found", missingHeading: "Heading not found" };

interface Report {
  readonly id: NoteId;
  readonly issues: readonly HealthIssue[];
}

/** Shows a Note Health report, or closes the panel with null. */
export const setHealth = StateEffect.define<Report | null>();

/** The note a missing note's link names, as Create Note makes it: a Markdown path loses its `.md` and its encoding. */
const noteName = (issue: HealthIssue) => (issue.target.toLowerCase().endsWith(".md") ? decodeURIComponent(issue.target.slice(0, -3)) : issue.target);

/**
 * The Note Health panel above the editor (M16.3): each broken link, missing file and missing
 * heading with its line, which a click goes to, and actions to create the note or remove the link.
 */
export function noteHealthPanel(open: (target: string) => void) {
  const report = StateField.define<Report | null>({
    create: () => null,
    update(value, tr) {
      for (const effect of tr.effects) if (effect.is(setHealth)) return effect.value;
      return value;
    },
    provide: (field) => showPanel.from(field, (shown) => (shown === null ? null : (view) => panel(view, shown))),
  });

  function panel(view: EditorView, shown: Report): Panel {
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
    dom.append(header);
    if (shown.issues.length === 0) {
      const none = document.createElement("p");
      none.className = "cm-note-health-none";
      none.textContent = "No broken links or missing images.";
      dom.append(none);
    }
    const list = document.createElement("ul");
    for (const issue of shown.issues) {
      const row = document.createElement("li");
      const go = document.createElement("button");
      go.type = "button";
      go.className = "cm-note-health-go";
      const line = document.createElement("span");
      line.className = "cm-note-health-line";
      line.textContent = `Line ${issue.line + 1}`;
      const target = document.createElement("span");
      target.className = "cm-note-health-target";
      target.textContent = issue.target;
      const kind = document.createElement("span");
      kind.className = "cm-note-health-kind";
      kind.textContent = what[issue.kind];
      go.append(line, target, kind);
      go.addEventListener("click", () => {
        const at = view.state.doc.line(Math.min(issue.line + 1, view.state.doc.lines)).from;
        view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
        view.focus();
      });
      row.append(go);
      if (issue.kind === "missingNote") row.append(action("Create Note", () => open(noteName(issue))));
      row.append(
        action("Remove Link", () => {
          if (issue.line + 1 > view.state.doc.lines) return;
          const at = view.state.doc.line(issue.line + 1);
          const changed = unlink(at.text, issue.target);
          if (changed === null) return;
          const left = shown.issues.filter((other) => other !== issue);
          view.dispatch({ changes: { from: at.from, to: at.to, insert: changed }, effects: setHealth.of({ id: shown.id, issues: left }), userEvent: "delete" });
        }),
      );
      list.append(row);
    }
    if (shown.issues.length > 0) dom.append(list);
    return { dom, top: true };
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
