// @vitest-environment happy-dom
import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { diagramAt, diagramFile } from "./diagram-file";

/** The diagram taken with the caret where `§` stands. */
function taken(text: string) {
  const at = text.indexOf("§");
  if (at < 0) throw new Error("no caret mark");
  return diagramAt(EditorState.create({ doc: text.replace("§", ""), selection: { anchor: at }, extensions: [markdown()] }));
}

const flow = "```mermaid\ngraph TD\n  A --> B\n```";
const states = "```mermaid\nstateDiagram-v2\n  [*] --> Idle\n```";
const tables = "```sql\nCREATE TABLE users (id int PRIMARY KEY);\n```";

test("the caret's mermaid block is the diagram, with its place among the note's", () => {
  expect(taken(`Words\n\n${flow.replace("A -->", "A§ -->")}\n\n${states}\n`)).toEqual({ source: "graph TD\n  A --> B", index: 1, count: 2 });
  expect(taken(`Words\n\n${flow}\n\n${states.replace("Idle", "Id§le")}\n`)).toEqual({ source: "stateDiagram-v2\n  [*] --> Idle", index: 2, count: 2 });
});

test("the caret on a block's own fence lines is in the block", () => {
  expect(taken(`${flow.replace("```mermaid", "```mer§maid")}\n\n${states}\n`)).toEqual({ source: "graph TD\n  A --> B", index: 1, count: 2 });
  expect(taken(`${flow}\n\n${states}§\n`)).toEqual({ source: "stateDiagram-v2\n  [*] --> Idle", index: 2, count: 2 });
});

test("a sql block that holds a table gives its entity relationship diagram", () => {
  const found = taken(`${tables.replace("users", "us§ers")}\n\n${flow}\n`);
  expect(found).toEqual({ source: expect.stringMatching(/^erDiagram\n/), index: 1, count: 2 });
  expect("source" in found && found.source).toContain("users");
});

test("with the caret in no block, the note's one diagram is taken", () => {
  expect(taken(`Wo§rds\n\n${flow}\n\nMore words.\n`)).toEqual({ source: "graph TD\n  A --> B", index: 1, count: 1 });
  expect(taken(`${flow}\n\n\`\`\`js\nconst x§ = 1;\n\`\`\`\n`)).toEqual({ source: "graph TD\n  A --> B", index: 1, count: 1 });
});

test("with the caret in no block and several diagrams, none is taken", () => {
  expect(taken(`Wo§rds\n\n${flow}\n\n${states}\n`)).toEqual({ missing: "several" });
  expect(taken(`${flow}\n\nBetween§\n\n${tables}\n`)).toEqual({ missing: "several" });
});

test("a note with nothing to draw has no diagram", () => {
  expect(taken("Just wo§rds.\n")).toEqual({ missing: "none" });
  // An empty mermaid block and a sql block with no table draw nothing.
  expect(taken("```mermaid\n```\n\n§\n\n```sql\nSELECT 1;\n```\n")).toEqual({ missing: "none" });
  expect(taken("```sql\nSELECT§ 1;\n```\n")).toEqual({ missing: "none" });
  // A mermaid block of blank lines draws nothing either.
  expect(taken("```mermaid\n   \n\n```\n§")).toEqual({ missing: "none" });
});

test("a fence of tildes and a language in capitals count, and another language does not", () => {
  expect(taken("~~~Mermaid\ngraph LR\n  X§ --> Y\n~~~\n")).toEqual({ source: "graph LR\n  X --> Y", index: 1, count: 1 });
  expect(taken("```mermaidx\ngraph LR\n  X§ --> Y\n```\n")).toEqual({ missing: "none" });
});

/** A note with the caret where `§` stands. */
function note(text: string): EditorState {
  const at = text.indexOf("§");
  if (at < 0) throw new Error("no caret mark");
  return EditorState.create({ doc: text.replace("§", ""), selection: { anchor: at }, extensions: [markdown()] });
}

/** A Mermaid that draws `svg` for any source and records what it was asked to draw. */
function drawing(svg: string) {
  const asked: string[] = [];
  const fake = {
    default: {
      initialize: () => {},
      render: async (_id: string, source: string) => {
        asked.push(source);
        return { svg };
      },
    },
  };
  return { asked, load: async () => fake as unknown as typeof import("mermaid") };
}

const drawn = '<svg id="m1" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 120.5px;" viewBox="0 0 120.5 80"><g><text>A</text></g></svg>';

/** What a file's SVG says of itself at its root. */
function rootOf(svg: string) {
  const holder = document.createElement("div");
  holder.innerHTML = svg;
  const root = holder.querySelector("svg");
  return {
    width: root?.getAttribute("width"),
    height: root?.getAttribute("height"),
    viewBox: root?.getAttribute("viewBox"),
    style: root?.getAttribute("style") ?? null,
    words: root?.querySelector("text")?.textContent,
  };
}

test("a note's one diagram becomes a file named for the note, with its size written on the SVG", async () => {
  const mermaid = drawing(drawn);
  const file = await diagramFile(note(`# Café\n\n${flow}\n§`), "Café", mermaid.load);
  expect(mermaid.asked).toEqual(["graph TD\n  A --> B"]);
  if ("problem" in file) throw new Error(file.problem);
  expect({ name: file.name, width: file.width, height: file.height }).toEqual({ name: "Café diagram", width: 120.5, height: 80 });
  // Mermaid sizes its drawing for a page: 100% wide, up to a maximum. A file says its size.
  // After the drawing comes one rule of Margin's, which makes the box under a line's words solid.
  expect(rootOf(file.svg)).toEqual({ width: "120.5", height: "80", viewBox: "0 0 120.5 80", style: null, words: "A" });
  expect(file.svg.endsWith("<style>.edgeLabel rect{opacity:1 !important;}</style></svg>")).toBe(true);
  expect(file.svg.startsWith("<svg")).toBe(true);
});

test("a note with several diagrams numbers the file by the diagram's place", async () => {
  const second = await diagramFile(note(`${flow}\n\n${states.replace("Idle", "Id§le")}\n`), "Plan", drawing(drawn).load);
  expect("name" in second && second.name).toBe("Plan diagram 2");
  const first = await diagramFile(note(`${flow.replace("A -->", "A§ -->")}\n\n${states}\n`), "Plan", drawing(drawn).load);
  expect("name" in first && first.name).toBe("Plan diagram 1");
});

test("a style Mermaid sets besides the maximum width stays on the file's SVG", async () => {
  const styled = drawn.replace('style="max-width: 120.5px;"', 'style="max-width: 120.5px; background-color: white;"');
  const file = await diagramFile(note(`${flow}\n§`), "Café", drawing(styled).load);
  expect("svg" in file && rootOf(file.svg).style).toBe("background-color: white;");
});

test("with no diagram to take, the user is told why and Mermaid is not asked", async () => {
  const mermaid = drawing(drawn);
  expect(await diagramFile(note("Just wo§rds.\n"), "Café", mermaid.load)).toEqual({ problem: "This note has no diagram to export." });
  expect(await diagramFile(note(`Wo§rds\n\n${flow}\n\n${states}\n`), "Café", mermaid.load)).toEqual({ problem: "Put the caret in the diagram's block, then export it." });
  expect(mermaid.asked).toEqual([]);
});

test("a diagram Mermaid cannot read gives the first line of its reason", async () => {
  const failing = async () =>
    ({ default: { initialize: () => {}, render: async () => Promise.reject(new Error("Parse error on line 2:\n...A --\n-----^\nExpecting 'AMP', got 'EOF'")) } }) as unknown as typeof import("mermaid");
  expect(await diagramFile(note(`${flow}\n§`), "Café", failing)).toEqual({ problem: "Mermaid could not draw this diagram. Parse error on line 2." });
  const terse = async () => ({ default: { initialize: () => {}, render: async () => Promise.reject(new Error("No diagram type detected.")) } }) as unknown as typeof import("mermaid");
  expect(await diagramFile(note(`${flow}\n§`), "Café", terse)).toEqual({ problem: "Mermaid could not draw this diagram. No diagram type detected." });
});

test("a drawing with no size is not made a file", async () => {
  for (const sizeless of ["<svg><g></g></svg>", '<svg viewBox="0 0 0 80"></svg>', '<svg viewBox="0 0 120"></svg>', "<p>not a drawing</p>"]) {
    expect(await diagramFile(note(`${flow}\n§`), "Café", drawing(sizeless).load), sizeless).toEqual({ problem: "Mermaid drew this diagram with no size, so there is nothing to export." });
  }
});
