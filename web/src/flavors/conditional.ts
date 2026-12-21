import type { MarkdownIt, StateBlock } from "markdown-it";

/** The formats Margin exports to: `html` for Export… as HTML and Copy as HTML, `pdf` for Export… as PDF and Print. */
export type OutputFormat = "html" | "pdf";

/** A conditional section's opening line, as Quarto writes it (M24.48). */
export interface Condition {
  show: boolean;
  when: string | null;
  unless: string | null;
}

const opener = /^ {0,3}(:{3,})\s*\{\s*\.content-(visible|hidden)((?:\s+(?:when|unless)-format\s*=\s*"[^"]*")+)\s*\}\s*$/;
const fenceLine = /^\s{0,3}:{3,}\s*(\S?)/;
const codeFence = /^ {0,3}(`{3,}|~{3,})/;

/** The rule an opening line writes, or null when the line opens no conditional section. */
export function conditionOf(line: string): Condition | null {
  const found = opener.exec(line);
  if (!found) return null;
  const clauses = found[3] ?? "";
  return {
    show: found[2] === "visible",
    when: /when-format\s*=\s*"([^"]*)"/.exec(clauses)?.[1] ?? null,
    unless: /unless-format\s*=\s*"([^"]*)"/.exec(clauses)?.[1] ?? null,
  };
}

/** Whether a format name matches one of Margin's formats, with Quarto's aliases: `latex` is `pdf`. */
function names(name: string, format: OutputFormat): boolean {
  return format === "pdf" ? name === "pdf" || name === "latex" : name === "html";
}

/** Whether `format` keeps a section with this rule, as Quarto reads `when-format` and `unless-format`. */
export function keeps(condition: Condition, format: OutputFormat): boolean {
  const applies = (condition.when === null || names(condition.when, format)) && (condition.unless === null || !names(condition.unless, format));
  return condition.show ? applies : !applies;
}

/** The preview's label: which of Margin's exports keep the section. */
export function labelOf(condition: Condition): string {
  const html = keeps(condition, "html");
  const pdf = keeps(condition, "pdf");
  if (html && pdf) return "In every export";
  if (html) return "Only in HTML";
  if (pdf) return "Only in PDF";
  return "In no export";
}

/**
 * The line that closes the section opened at `start`, or the note's end when none does. A line of
 * colons alone closes the innermost open section, and any other line of colons with words opens
 * one, so an admonition's `:::note` inside nests. Fenced code is passed over.
 */
function closeOf(lineAt: (line: number) => string, start: number, end: number): number {
  let depth = 1;
  let code: string | null = null;
  for (let line = start + 1; line < end; line += 1) {
    const text = lineAt(line);
    const fence = codeFence.exec(text)?.[1];
    if (code !== null) {
      if (fence && fence[0] === code[0] && fence.length >= code.length) code = null;
      continue;
    }
    if (fence) {
      code = fence;
      continue;
    }
    const colons = fenceLine.exec(text);
    if (!colons) continue;
    depth += colons[1] ? 1 : -1;
    if (depth === 0) return line;
  }
  return end;
}

/** Renders Quarto's conditional sections as a div that carries the rule and the preview's label. */
export function conditional(md: MarkdownIt): void {
  md.block.ruler.before("fence", "conditional", (state: StateBlock, startLine: number, endLine: number, silent: boolean) => {
    const lineAt = (line: number) => state.src.slice((state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0), state.eMarks[line]);
    if ((state.sCount[startLine] ?? 0) - state.blkIndent >= 4) return false;
    const condition = conditionOf(lineAt(startLine));
    if (condition === null) return false;
    if (silent) return true;
    const close = closeOf(lineAt, startLine, endLine);
    const open = state.push("conditional_open", "div", 1);
    open.block = true;
    open.map = [startLine, close];
    open.attrs = [
      ["class", "conditional"],
      ["data-show", condition.show ? "visible" : "hidden"],
      ...(condition.when === null ? [] : [["data-when", condition.when] as [string, string]]),
      ...(condition.unless === null ? [] : [["data-unless", condition.unless] as [string, string]]),
      ["data-label", labelOf(condition)],
    ];
    const parent = state.parentType;
    const limit = state.lineMax;
    state.parentType = "container" as typeof state.parentType;
    state.lineMax = close;
    state.md.block.tokenize(state, startLine + 1, close);
    state.parentType = parent;
    state.lineMax = limit;
    state.push("conditional_close", "div", -1).block = true;
    state.line = Math.min(close + 1, endLine);
    return true;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });
}

function conditionAt(element: Element): Condition {
  return { show: element.getAttribute("data-show") !== "hidden", when: element.getAttribute("data-when"), unless: element.getAttribute("data-unless") };
}

/** Leaves what `format` keeps: each section it keeps loses its div and label, and each other section goes. */
export function forFormat(root: Element, format: OutputFormat): void {
  for (const section of [...root.querySelectorAll(".conditional")]) {
    // A section inside one that went is gone with it.
    if (!root.contains(section)) continue;
    if (keeps(conditionAt(section), format)) section.replaceWith(...section.childNodes);
    else section.remove();
  }
}

/**
 * The note's source as `format` keeps it, for plain text: a kept section loses its fence lines, and
 * any other goes with the blank line after it when a blank line comes before it.
 */
export function textFor(source: string, format: OutputFormat): string {
  const lines = source.split("\n");
  const kept: string[] = [];
  const lineAt = (line: number) => lines[line] ?? "";
  const walk = (from: number, to: number): void => {
    let code: string | null = null;
    for (let line = from; line < to; line += 1) {
      const text = lineAt(line);
      const fence = codeFence.exec(text)?.[1];
      if (code !== null) {
        if (fence && fence[0] === code[0] && fence.length >= code.length) code = null;
        kept.push(text);
        continue;
      }
      if (fence) {
        code = fence;
        kept.push(text);
        continue;
      }
      const condition = conditionOf(text);
      if (condition === null) {
        kept.push(text);
        continue;
      }
      const close = closeOf(lineAt, line, to);
      if (keeps(condition, format)) {
        walk(line + 1, close);
      } else if ((kept.length === 0 || kept[kept.length - 1] === "") && close + 1 < to && lineAt(close + 1) === "") {
        line = close + 1;
        continue;
      }
      line = close;
    }
  };
  walk(0, lines.length);
  return kept.join("\n");
}
