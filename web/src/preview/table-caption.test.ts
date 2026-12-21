// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { tableCaptions } from "./table-caption";

// M24.59: WCAG 2.2's H39 names a data table by its own caption, which a figure's caption is not.

const sizes = "| Thing | Size |\n| --- | --- |\n| Pier | 40 m |\n";

const exported = (text: string): HTMLElement => {
  const holder = document.createElement("div");
  holder.innerHTML = createMarkdown("all").render(text);
  tableCaptions(holder);
  return holder;
};

test("a numbered table's caption becomes the table's first child as its caption, and the figure keeps its label as its id", () => {
  const holder = exported(`${sizes}\nTable: Sizes *here* {#tbl-sizes}\n`);
  const figure = holder.querySelector("figure.table");
  expect({ id: figure?.id, figcaptions: holder.querySelectorAll("figcaption").length, first: figure?.querySelector("table")?.firstElementChild?.outerHTML }).toEqual({
    id: "tbl-sizes",
    figcaptions: 0,
    first: '<caption><span class="table-number">Table 1</span>: Sizes <em>here</em></caption>',
  });
});

test("a table with no caption gets none", () => {
  expect(exported(sizes).querySelectorAll("caption, figcaption").length).toBe(0);
});
