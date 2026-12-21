import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { Tree } from "@lezer/common";
import { lint, parseRule, parseValeIni, settingsFor, type ValeAlert, type ValeRule, vocabularyRules } from "./vale";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.531: Check Style lists what the project's Vale rules find in the note's prose and marks each match.

const leftOut = new Set(["FrontMatter", "FencedCode", "CodeBlock", "InlineCode", "BlockMath", "InlineMath", "HTMLBlock", "HTMLTag", "CommentBlock", "Comment", "URL", "Autolink", "LinkTitle"]);

/** The text with front matter, code, math, HTML, comments and links' addresses as spaces, so a match keeps its place. */
export function proseOf(text: string, tree: Tree): string {
  const chars = text.split("");
  tree.iterate({
    enter: (node) => {
      if (!leftOut.has(node.name)) return true;
      for (let at = node.from; at < node.to; at += 1) if (chars[at] !== "\n") chars[at] = " ";
      return false;
    },
  });
  return chars.join("");
}

/** What native sends: the nearest .vale.ini with the note's path from its folder, and the files under its StylesPath by their paths there. */
export type ValeFiles = { ini: { text: string; path: string }; files: { path: string; text: string }[] } | { missing: true } | { problem: string };

/** The rules and accepted words that apply to the note, the rule types left out, and the files that were wrong. */
export function rulesFor(found: Exclude<ValeFiles, { missing: true } | { problem: string }>): { rules: ValeRule[]; accepted: string[]; skipped: string[]; problems: string[]; minLevel: ValeRule["level"]; styles: string[] } {
  const ini = parseValeIni(found.ini.text);
  const settings = settingsFor(ini, found.ini.path);
  const byPath = new Map(found.files.map((file) => [file.path, file.text]));
  const rules: ValeRule[] = [];
  const skipped = new Set<string>();
  const problems: string[] = [];
  for (const style of settings.styles.filter((name) => name !== "Vale")) {
    for (const [path, text] of byPath) {
      const named = new RegExp(`^${style.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/([^/]+)\\.ya?ml$`).exec(path);
      if (!named) continue;
      const check = `${style}.${named[1] ?? ""}`;
      const level = settings.levels[check];
      if (level === "off") continue;
      const read = parseRule(check, text);
      if ("skipped" in read) skipped.add(read.skipped);
      else if ("problem" in read) problems.push(read.problem);
      else rules.push(level === undefined ? read.rule : { ...read.rule, level });
    }
  }
  const accepted: string[] = [];
  for (const name of settings.vocab) {
    const vocab = vocabularyRules({ accept: byPath.get(`config/vocabularies/${name}/accept.txt`) ?? "", reject: byPath.get(`config/vocabularies/${name}/reject.txt`) ?? "" }, settings.styles.includes("Vale"));
    accepted.push(...vocab.accepted);
    rules.push(...vocab.rules.filter((rule) => settings.levels[rule.check] !== "off"));
  }
  return { rules, accepted, skipped: [...skipped].sort(), problems, minLevel: settings.minLevel, styles: settings.styles };
}

export interface AlertRow extends JumpRow {
  from: number;
  to: number;
}

const levelWords = { suggestion: "Suggestion", warning: "Warning", error: "Error" } as const;

export function alertRows(alerts: readonly ValeAlert[]): AlertRow[] {
  return alerts.map((alert) => ({ lead: levelWords[alert.level], text: alert.match.replace(/\s+/g, " "), detail: alert.message, kicker: alert.check, from: alert.from, to: alert.to }));
}

/** What the command asks of native and the page. */
export interface StyleHost {
  files(): Promise<ValeFiles>;
  notice(text: string): void;
}

let host: StyleHost | undefined;

export function connectStyleCheck(next: StyleHost): void {
  host = next;
}

interface Shown {
  rows: readonly AlertRow[];
  note: string;
}

const showAlerts = StateEffect.define<Shown | null>();

/** The rows while the list is open, each kept on its match as the note is edited, and gone once an edit touches its match. */
const shownAlerts = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showAlerts)) return effect.value;
    if (shown === null || !transaction.docChanged) return shown;
    const { changes } = transaction;
    const rows = shown.rows.filter((row) => !changes.touchesRange(row.from, row.to)).map((row) => ({ ...row, from: changes.mapPos(row.from, 1), to: changes.mapPos(row.to, -1) }));
    return { rows, note: shown.note };
  },
  provide: (field) => [
    showPanel.from(field, (shown) => (shown ? createAlerts : null)),
    EditorView.decorations.from(field, (shown) => (shown === null ? Decoration.none : Decoration.set(shown.rows.map((row) => Decoration.mark({ class: "cm-style-alert", attributes: { title: row.detail ?? "" } }).range(row.from, row.to)), true))),
  ],
});

function close(view: EditorView): void {
  view.dispatch({ effects: showAlerts.of(null) });
  view.focus();
}

function createAlerts(view: EditorView): Panel {
  return jumpListPanel<AlertRow>(view, {
    placeholder: "Filter alerts",
    label: "Style alerts",
    rows: (state) => state.field(shownAlerts)?.rows ?? [],
    none: "No alerts",
    noMatch: "No matching alerts",
    note: (state) => state.field(shownAlerts)?.note ?? "",
    stale: (update) => update.startState.field(shownAlerts) !== update.state.field(shownAlerts),
    jump: (row) => {
      view.dispatch({ effects: showAlerts.of(null), selection: { anchor: row.from, head: row.to }, scrollIntoView: true });
      view.focus();
    },
    close: () => close(view),
  });
}

function treeOf(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
}

async function check(view: EditorView, current: StyleHost): Promise<void> {
  const found = await current.files();
  if ("problem" in found) return current.notice(found.problem);
  if ("missing" in found) return current.notice("No .vale.ini in this note's folder or a folder above it.");
  const { rules, accepted, skipped, problems, minLevel, styles } = rulesFor(found);
  if (styles.length === 0) return current.notice("The .vale.ini names no styles for this note.");
  const alerts = lint(proseOf(view.state.doc.toString(), treeOf(view.state)), rules, accepted, minLevel);
  const notes = [skipped.length > 0 ? `Not run: ${skipped.join(", ")} rules.` : "", ...problems].filter((part) => part !== "");
  if (alerts.length === 0) return current.notice(["No style alerts in this note.", ...notes].join(" "));
  view.dispatch({ effects: showAlerts.of({ rows: alertRows(alerts), note: notes.join(" ") }) });
  getPanel(view, createAlerts)?.dom.querySelector("input")?.focus();
}

/** Check Style: runs the project's Vale existence and substitution rules over the note's prose. */
export const checkStyle: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void check(view, current).catch(() => current.notice("Margin could not check the style."));
  return true;
};

export const styleAlerts = [shownAlerts];
