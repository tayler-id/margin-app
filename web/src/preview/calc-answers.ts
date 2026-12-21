import type { MarkdownIt } from "markdown-it";
import type { Answer, Sheet } from "../editor/answers";
import { previewBlocks } from "./blocks";
import { sanitize } from "./sanitize";

/** The note rendered as blocks into `root`, each element's `data-source-line` counted from the note's top. */
export function renderWithLines(md: MarkdownIt, text: string, root: Element, clean: (html: string) => string = sanitize): void {
  for (const block of previewBlocks(md, text)) {
    const holder = document.createElement("div");
    holder.innerHTML = clean(block.html);
    if (block.line !== undefined) {
      for (const element of holder.querySelectorAll("[data-source-line]")) {
        element.setAttribute("data-source-line", String(block.line + Number(element.getAttribute("data-source-line"))));
      }
    }
    root.append(...holder.childNodes);
  }
}

const absolute = (element: Element): number | undefined => {
  const line = element.getAttribute("data-source-line");
  return line === null ? undefined : Number(line);
};

/** One source line and its answer, in a row whose answer column sits at the right. */
function row(tag: "div" | "span", nodes: readonly Node[], line: number): HTMLElement {
  const made = document.createElement(tag);
  made.className = "calc-row";
  made.dataset.calcLine = String(line);
  const source = document.createElement("span");
  source.className = "calc-text";
  source.append(...nodes);
  const answer = document.createElement("span");
  answer.className = "calc-answer";
  made.append(source, answer);
  return made;
}

function show(made: HTMLElement, answer: Answer | undefined): void {
  const cell = made.querySelector(".calc-answer");
  if (cell === null) return;
  cell.textContent = answer?.text ?? "";
  cell.classList.toggle("calc-reason", answer?.reason === true);
  if (answer === undefined) cell.removeAttribute("title");
  else cell.setAttribute("title", answer.title);
}

/**
 * A paragraph's or list item's own lines as rows, split where a soft break ended each source line.
 * A nested list or other block after them stays where it is, to be read as lines of its own.
 */
function splitLines(element: HTMLElement, first: number): void {
  const children = [...element.childNodes];
  const edge = children.findIndex((node) => node instanceof Element && node.matches(blockInside));
  const own = edge === -1 ? children : children.slice(0, edge);
  if (own.every((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() === "")) return;
  const lines: Node[][] = [[]];
  for (const node of own) {
    const text = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
    if (!text.includes("\n")) {
      lines.at(-1)?.push(node);
      continue;
    }
    text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") lines.at(-1)?.push(document.createTextNode(part));
    });
  }
  // The line break before a nested block ends the item's own lines.
  while (edge !== -1 && lines.length > 1 && lines.at(-1)?.length === 0) lines.pop();
  element.replaceChildren(...lines.map((nodes, index) => row("span", nodes, first + index)), ...(edge === -1 ? [] : children.slice(edge)));
  element.dataset.calcSplit = "";
}

const blockInside = "p, ul, ol, div, pre, blockquote, table";

/**
 * An element's 0-based source line in the live preview, where each block's elements count from the
 * line of the block mark before them, as scroll sync reads them.
 */
export function previewLineOf(root: Element, isMark: (node: Node) => boolean, lineOfMark: (node: Node) => number | undefined): (element: Element) => number | undefined {
  const bases = new Map<Node, number>();
  let base: number | undefined;
  for (const node of root.childNodes) {
    if (isMark(node)) base = lineOfMark(node);
    else if (base !== undefined) bases.set(node, base);
  }
  return (element) => {
    let top: Node = element;
    while (top.parentNode !== null && top.parentNode !== root) top = top.parentNode;
    const offset = element.getAttribute("data-source-line");
    const from = bases.get(top);
    return offset === null || from === undefined ? undefined : from + Number(offset);
  };
}

/**
 * Writes each answer of `sheet` into the rendered note under `root` (M14.16). A calc fence becomes
 * its lines with answers in a second column, and in a calc note each paragraph and list item line
 * shows its answer at its right. A second pass brings every answer up to date. `lineOf` gives an
 * element's 0-based source line, which the export writes on each element.
 */
export function annotateAnswers(root: Element, sheet: Sheet, lineOf: (element: Element) => number | undefined = absolute): void {
  // A fence's source line sits on its code element, where the fence opens.
  for (const code of root.querySelectorAll("pre > code.language-calc")) {
    const pre = code.parentElement;
    const start = lineOf(code);
    if (pre === null || start === undefined) continue;
    const block = document.createElement("div");
    block.className = "calc-block";
    const line = code.getAttribute("data-source-line");
    if (line !== null) block.setAttribute("data-source-line", line);
    const lines = (code.textContent ?? "").replace(/\n$/, "").split("\n");
    block.append(...lines.map((text, index) => row("div", [document.createTextNode(text)], start + 1 + index)));
    pre.replaceWith(block);
  }
  const inNote = (line: number) => sheet.scopes.some((scope) => scope.kind === "note" && line >= scope.from && line < scope.to);
  for (const element of root.querySelectorAll<HTMLElement>("p[data-source-line], li[data-source-line]")) {
    const first = lineOf(element);
    if (first === undefined || "calcSplit" in element.dataset || !inNote(first)) continue;
    splitLines(element, first);
  }
  for (const made of root.querySelectorAll<HTMLElement>(".calc-row")) show(made, sheet.answers.get(Number(made.dataset.calcLine)));
}
