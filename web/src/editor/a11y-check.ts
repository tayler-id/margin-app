import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { Tree } from "@lezer/common";
import { load } from "js-yaml";
import { frontMatterOf } from "../flavors/front-matter";
import { editImageText } from "./image-text";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.59: what an export of the note would miss, as WCAG 2.2's techniques and Word's
// Accessibility Checker, read on 2026-11-14, name it: an image with no text alternative, which
// F65 fails and Word calls an error, and a heading that skips a level, which G141 advises against.

const languageTag = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The note's language for the export's `lang`: its `lang` property, in YAML or TOML, when it reads as a language tag, or else `fallback`, as Pandoc reads its lang. */
export function noteLanguage(text: string, fallback: string): string {
  const front = frontMatterOf(text);
  let value: unknown;
  if (front?.kind === "yaml") {
    try {
      const data = load(front.body);
      value = data !== null && typeof data === "object" ? (data as Record<string, unknown>).lang : undefined;
    } catch {
      value = undefined;
    }
  } else if (front?.kind === "toml") value = /^lang[ \t]*=[ \t]*["']([^"'\n]+)["'][ \t]*$/m.exec(front.body)?.[1];
  return typeof value === "string" && languageTag.test(value.trim()) ? value.trim() : fallback;
}

export interface AccessibilityIssue {
  kind: "image" | "heading";
  level: "Error" | "Warning";
  line: number;
  from: number;
  text: string;
  detail: string;
}

const headingLevel = (name: string) => /^ATXHeading(\d)$/.exec(name)?.[1] ?? /^SetextHeading(\d)$/.exec(name)?.[1];

/** Each Markdown image with no description and each heading that skips a level, in the note's order. */
export function accessibilityIssues(text: string, tree: Tree): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  const lineOf = (at: number) => text.slice(0, at).split("\n").length;
  let previous = 0;
  tree.iterate({
    enter: (node) => {
      if (node.name === "Image") {
        const source = text.slice(node.from, node.to);
        const alt = /^!\[([^\]]*)\]/.exec(source)?.[1] ?? "";
        const url = node.node.getChild("URL");
        if (alt.trim() === "") issues.push({ kind: "image", level: "Error", line: lineOf(node.from), from: node.from, text: "Image with no description", detail: url ? text.slice(url.from, url.to) : source });
        return false;
      }
      const level = headingLevel(node.name);
      if (level === undefined) return true;
      const depth = Number(level);
      if (previous > 0 && depth > previous + 1) {
        const words = text.slice(node.from, node.to).split("\n")[0]?.replace(/^ {0,3}#{1,6}\s*/, "").replace(/\s#+\s*$/, "").trim() ?? "";
        issues.push({ kind: "heading", level: "Warning", line: lineOf(node.from), from: node.from, text: `Skips from level ${previous} to level ${depth}`, detail: words });
      }
      previous = depth;
      return false;
    },
  });
  return issues;
}

/** What the command asks of the page. */
export interface AccessibilityHost {
  fallbackLanguage(): string;
  notice(text: string): void;
}

let host: AccessibilityHost | undefined;

export function connectAccessibility(next: AccessibilityHost): void {
  host = next;
}

interface IssueRow extends JumpRow {
  issue: AccessibilityIssue;
}

interface Shown {
  rows: readonly IssueRow[];
  note: string;
  fallback: string;
}

function shownFor(state: EditorState, fallback: string, budget: number): Shown {
  const text = state.doc.toString();
  const tree = ensureSyntaxTree(state, state.doc.length, budget) ?? syntaxTree(state);
  const rows = accessibilityIssues(text, tree).map((issue) => ({ issue, lead: issue.level, text: issue.text, detail: `Line ${issue.line} · ${issue.detail}` }));
  return { rows, note: `An export says its language is ${noteLanguage(text, fallback)}.`, fallback };
}

const showIssues = StateEffect.define<Shown | null>();

// The list stays open while the note is edited, so its rows follow the edit.
const shownIssues = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showIssues)) return effect.value;
    return shown && transaction.docChanged ? shownFor(transaction.state, shown.fallback, 50) : shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createIssues : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showIssues.of(null) });
  view.focus();
}

function createIssues(view: EditorView): Panel {
  return jumpListPanel<IssueRow>(view, {
    placeholder: "Filter problems",
    label: "Accessibility problems",
    rows: (state) => state.field(shownIssues)?.rows ?? [],
    none: "No problems",
    noMatch: "No matching problems",
    note: (state) => state.field(shownIssues)?.note ?? "",
    stale: (update) => update.startState.field(shownIssues) !== update.state.field(shownIssues),
    jump: (row) => {
      // Two letters in, the sheet finds this image and not one that ends where this one starts.
      view.dispatch({ effects: showIssues.of(null), selection: { anchor: row.issue.kind === "image" ? row.issue.from + 2 : row.issue.from }, scrollIntoView: true });
      view.focus();
      if (row.issue.kind === "image") editImageText(view);
    },
    close: () => close(view),
  });
}

/** Check Accessibility: the note's images with no description and headings that skip a level, with the language its export writes. */
export const checkAccessibility: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  const shown = shownFor(view.state, current.fallbackLanguage(), 500);
  if (shown.rows.length === 0) {
    current.notice(`No accessibility problems. ${shown.note}`);
    return true;
  }
  view.dispatch({ effects: showIssues.of(shown) });
  getPanel(view, createIssues)?.dom.querySelector("input")?.focus();
  return true;
};

export const accessibilityList = [shownIssues];
