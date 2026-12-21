// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { drawForFile, highlightCode, markEntities, renderMath, renderMermaid } from "./post-render";

function preview(markdown: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = createMarkdown("all").render(markdown);
  return root;
}

function counting<T>(load: () => Promise<T>): { load: () => Promise<T>; count: () => number } {
  let calls = 0;
  return {
    load: () => {
      calls += 1;
      return load();
    },
    count: () => calls,
  };
}

test("math renders through KaTeX, loaded once, with the TeX kept in the MathML annotation", async () => {
  const root = preview("Euler: $e^{i\\pi}+1=0$ and\n\n$$\n\\frac{1}{2}\n$$\n");
  const katex = counting(() => import("katex"));
  await renderMath(root, katex.load);
  expect(katex.count()).toBe(1);
  expect([...root.querySelectorAll("annotation")].map((a) => a.textContent)).toEqual(["e^{i\\pi}+1=0", "\\frac{1}{2}"]);
  expect(root.querySelector(".math-display .katex-display")).not.toBeNull();
});

test("a note without math never loads KaTeX, and dollar amounts stay text", async () => {
  const root = preview("Prices: $5 and $10.\n");
  const katex = counting(() => import("katex"));
  await renderMath(root, katex.load);
  expect(katex.count()).toBe(0);
  expect(root.textContent).toBe("Prices: $5 and $10.\n");
});

test("fenced code with a known language is highlighted by Shiki for light and dark, and other code stays plain", async () => {
  const root = preview("```js\nconst x = 1;\n```\n\n```nosuchlanguage\nplain\n```\n");
  const shiki = counting(() => import("shiki"));
  await highlightCode(root, shiki.load);
  expect(shiki.count()).toBe(1);
  const highlighted = root.querySelector("pre.shiki");
  expect(highlighted?.textContent).toBe("const x = 1;\n");
  expect(highlighted?.querySelector("span[style*='--shiki-dark']")).not.toBeNull();
  expect(root.querySelector("code.language-nosuchlanguage")?.textContent).toBe("plain\n");
});

test("a note without fenced code never loads Shiki", async () => {
  const shiki = counting(() => import("shiki"));
  await highlightCode(preview("Just words.\n"), shiki.load);
  expect(shiki.count()).toBe(0);
});

test("a mermaid block becomes the SVG Mermaid renders for its source, and other notes never load Mermaid", async () => {
  const rendered: string[] = [];
  const fake = { default: { initialize: () => {}, render: async (_id: string, source: string) => (rendered.push(source), { svg: `<svg data-source="${source}"></svg>` }) } };
  const mermaid = counting(async () => fake as unknown as typeof import("mermaid"));
  const root = preview("```mermaid\ngraph TD; A-->B\n```\n");
  await renderMermaid(root, mermaid.load);
  expect(rendered).toEqual(["graph TD; A-->B\n"]);
  expect(root.querySelector(".mermaid-diagram svg")?.getAttribute("data-source")).toBe("graph TD; A-->B\n");
  expect(root.querySelector("pre.mermaid")).toBeNull();
  await renderMermaid(preview("No diagrams.\n"), mermaid.load);
  expect(mermaid.count()).toBe(1);
});

const usersDiagram = 'erDiagram\n  "users" {\n    uuid id PK\n  }';

test("a sql block that holds a table gets its diagram under it, in every flavor, and a block of queries gets none", () => {
  const note = "```sql\nCREATE TABLE users (id uuid PRIMARY KEY);\n```\n\n```sql\nSELECT * FROM users;\n```\n\n```js\nCREATE TABLE no (id int);\n```\n";
  for (const profile of ["all", "commonmark", "github", "obsidian", "pandoc", "multimarkdown"] as const) {
    const root = document.createElement("div");
    root.innerHTML = createMarkdown(profile).render(note);
    const diagrams = [...root.querySelectorAll("pre.mermaid.schema-diagram")];
    expect(diagrams.map((pre) => pre.textContent), profile).toEqual([usersDiagram]);
    // It follows its own block, and the block's code is still there to read.
    expect(diagrams[0]?.previousElementSibling?.querySelector("code")?.textContent, profile).toBe("CREATE TABLE users (id uuid PRIMARY KEY);\n");
    expect(root.querySelectorAll("pre > code").length, profile).toBe(3);
  }
});

test("a schema's diagram is drawn by the Mermaid pass and stays marked as a schema's", async () => {
  const rendered: string[] = [];
  const fake = { default: { initialize: () => {}, render: async (_id: string, source: string) => (rendered.push(source), { svg: "<svg></svg>" }) } };
  // A source no other test here has drawn, since a diagram drawn once is not drawn again.
  const root = preview("```sql\nCREATE TABLE users (id uuid PRIMARY KEY);\n```\n\n```mermaid\ngraph LR; X-->Y\n```\n");
  await renderMermaid(root, async () => fake as unknown as typeof import("mermaid"));
  expect(rendered).toEqual([usersDiagram, "graph LR; X-->Y\n"]);
  expect([...root.querySelectorAll(".mermaid-diagram")].map((diagram) => diagram.className)).toEqual(["mermaid-diagram schema-diagram", "mermaid-diagram"]);
  expect(root.querySelector("pre.mermaid")).toBeNull();
});

test("a table's name is text in the diagram's source, never markup, and a note cannot mark its own text as a schema's diagram", () => {
  const root = document.createElement("div");
  root.innerHTML = createMarkdown("all").render('```sql\nCREATE TABLE "<img src=x>" ("<b>" int);\n```\n');
  expect(root.querySelector("img, b")).toBeNull();
  expect(root.querySelector("pre.schema-diagram")?.textContent).toBe('erDiagram\n  "#lt;img src=x#gt;" {\n    int `#lt;b#gt;`\n  }');
  const own = createMarkdown("all").render("# Title {.schema-diagram .mine}\n");
  expect(own).toContain('class="mine"');
  expect(own).not.toContain("schema-diagram");
});

/** An entity as Mermaid 12.2 draws it: a node group whose name is in a label group, with the columns in more of them. */
const entityGroup = (name: string, columns: readonly string[] = ["id"]): string =>
  `<g class="node default"><g class="label name"><foreignObject><div><span><p>${name}</p></span></div></foreignObject></g>${columns.map((column) => `<g class="label attribute-name"><foreignObject><div>${column}</div></foreignObject></g>`).join("")}</g>`;

test("each entity drawn in a schema's diagram is marked with the name on it, and nothing else is", async () => {
  const svg = `<svg><g class="root"><g class="edgeLabels"><g class="edgeLabel"><g class="label">user_id</g></g></g><g class="nodes">${entityGroup("users")}${entityGroup(" order\n items ", ["user_id", "n"])}<g class="node default"><g class="label"><foreignObject><div>teams</div></foreignObject></g></g></g></g></svg>`;
  const holder = document.createElement("div");
  holder.innerHTML = svg;
  expect(markEntities(holder)).toEqual(["users", "order items", "teams"]);
  expect([...holder.querySelectorAll("[data-entity]")].map((node) => [node.getAttribute("class"), node.getAttribute("data-entity")])).toEqual([
    ["node default", "users"],
    ["node default", "order items"],
    ["node default", "teams"],
  ]);
  // A diagram drawn some other way has nothing to mark, which the page test with the real Mermaid would show.
  const other = document.createElement("div");
  other.innerHTML = "<svg><g><text>users</text></g></svg>";
  expect(markEntities(other)).toEqual([]);

  // The Mermaid pass marks a schema's diagram as it places it, from a fresh draw and from the cache, and no other diagram.
  const fake = { default: { initialize: () => {}, render: async () => ({ svg }) } };
  const load = async () => fake as unknown as typeof import("mermaid");
  const root = preview("```sql\nCREATE TABLE marked (id int);\n```\n\n```mermaid\ngraph LR; P-->Q\n```\n");
  await renderMermaid(root, load);
  expect([...root.querySelectorAll(".schema-diagram [data-entity]")].map((node) => node.getAttribute("data-entity"))).toEqual(["users", "order items", "teams"]);
  expect(root.querySelectorAll(".mermaid-diagram:not(.schema-diagram) [data-entity]").length).toBe(0);
  const again = preview("```sql\nCREATE TABLE marked (id int);\n```\n");
  await renderMermaid(again, load);
  expect(again.querySelectorAll(".schema-diagram [data-entity]").length).toBe(3);
});

/** A Mermaid that takes two turns of the event loop to draw, and writes on the drawing the settings it started with and whether they were still the ones in force at the end. */
function slowMermaid() {
  let current: { theme?: string; htmlLabels?: boolean } = {};
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const fake = {
    default: {
      initialize: (settings: { theme?: string; htmlLabels?: boolean }) => {
        current = settings;
      },
      render: async (_id: string, source: string) => {
        const began = current;
        await tick();
        await tick();
        return { svg: `<svg viewBox="0 0 10 10" data-source="${source}" data-theme="${began.theme}" data-html="${began.htmlLabels}" data-kept="${began === current}"></svg>` };
      },
    },
  };
  return async () => fake as unknown as typeof import("mermaid");
}

test("a diagram for a file is drawn in the neutral theme with labels as SVG text", async () => {
  expect(await drawForFile("graph TD; F1-->G1", slowMermaid())).toEqual({
    svg: '<svg viewBox="0 0 10 10" data-source="graph TD; F1-->G1" data-theme="neutral" data-html="false" data-kept="true"></svg>',
  });
});

test("the preview's drawings and a file's each keep their own Mermaid settings from start to end", async () => {
  const load = slowMermaid();
  const root = preview("```mermaid\ngraph TD; L1-->M1\n```\n\n```mermaid\ngraph TD; N1-->O1\n```\n");
  const [, file, again] = await Promise.all([renderMermaid(root, load), drawForFile("graph TD; F2-->G2", load), drawForFile("graph TD; F3-->G3", load)]);
  const read = (svg: Element | null) => [svg?.getAttribute("data-theme"), svg?.getAttribute("data-html"), svg?.getAttribute("data-kept")];
  expect([...root.querySelectorAll(".mermaid-diagram svg")].map(read)).toEqual([
    ["neutral", "true", "true"],
    ["neutral", "true", "true"],
  ]);
  const drawn = (made: { svg: string } | { error: string }) => {
    const holder = document.createElement("div");
    holder.innerHTML = "svg" in made ? made.svg : "";
    return read(holder.querySelector("svg"));
  };
  expect([drawn(file), drawn(again)]).toEqual([
    ["neutral", "false", "true"],
    ["neutral", "false", "true"],
  ]);
});

test("a diagram Mermaid cannot read gives its reason and no drawing", async () => {
  const failing = async () => ({ default: { initialize: () => {}, render: async () => Promise.reject(new Error("Parse error on line 2")) } }) as unknown as typeof import("mermaid");
  expect(await drawForFile("graph TD; F4--", failing)).toEqual({ error: "Parse error on line 2" });
  // The next drawing is not held up by the one that failed.
  expect(await drawForFile("graph TD; F5-->G5", slowMermaid())).toEqual({
    svg: '<svg viewBox="0 0 10 10" data-source="graph TD; F5-->G5" data-theme="neutral" data-html="false" data-kept="true"></svg>',
  });
});

test("a numbered equation is drawn with its number as KaTeX's tag, and again when the number changes", async () => {
  const root = preview("$$ a = b $$ {#eq:first}\n\n$$ c = d $$\n");
  await renderMath(root);
  const tags = () => [...root.querySelectorAll(".math-display")].map((element) => element.querySelector(".katex-html .katex-tag")?.textContent ?? null);
  expect(tags()).toEqual(["(1)", null]);
  // The same equation with another number is another drawing.
  const moved = preview("$$ z $$ {#eq:zero}\n\n$$ a = b $$ {#eq:first}\n");
  await renderMath(moved);
  expect([...moved.querySelectorAll(".math-display")].map((element) => element.querySelector(".katex-html .katex-tag")?.textContent ?? null)).toEqual(["(1)", "(2)"]);
  expect([...moved.querySelectorAll(".math-display")].map((element) => element.id)).toEqual(["eq-zero", "eq-first"]);
});

test("an equation with a tag of its own is drawn with that tag and no second one", async () => {
  const root = preview("$$ x \\tag{A} $$ {#eq:x}\n");
  await renderMath(root);
  expect(root.querySelector(".math-display .katex-html .katex-tag")?.textContent).toBe("(A)");
  expect(root.querySelector(".katex-error")).toBeNull();
});
