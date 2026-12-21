import { expect, test } from "vitest";
import { expandSnippet } from "../snippets/expand";
import { emmetIn, emmetLanguage, emmetParts } from "./expand";
import { emmetFixtures } from "./fixtures";

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };

/**
 * What Tab gives for the abbreviation that ends `line` in a `fence` block, with `§` where the
 * caret lands and the number of stops Tab visits, or null when Tab finds nothing to expand.
 */
function tabbed(fence: string, line: string): { text: string; stops: number } | null {
  const language = emmetLanguage(fence);
  if (!language) return null;
  const found = emmetIn(line, line.length, language);
  const parts = found && emmetParts(found.abbreviation, language);
  if (!found || !parts) return null;
  const { text, stops } = expandSnippet(parts, values);
  const caret = stops[0]?.ranges[0]?.from ?? text.length;
  const placed = text.slice(0, caret) + "§" + text.slice(caret);
  return { text: line.slice(0, found.from) + placed + line.slice(found.to), stops: stops.length };
}

test.each(emmetFixtures.map(({ fence, abbreviation, gives }) => [abbreviation, fence, gives] as const))("%s in a %s block expands to the sheet's text", (abbreviation, fence, gives) => {
  expect(tabbed(fence, abbreviation)?.text.replace("§", "")).toBe(gives);
});

test("the owner's HTML examples expand with the caret in the first empty place, and Tab visits each one", () => {
  expect(tabbed("html", "ul>li*3")).toEqual({ text: "<ul>\n  <li>§</li>\n  <li></li>\n  <li></li>\n</ul>", stops: 4 });
  expect(tabbed("html", "div.card>h2+p")).toEqual({ text: '<div class="card">\n  <h2>§</h2>\n  <p></p>\n</div>', stops: 3 });
  expect(tabbed("html", "a[href=#]")).toEqual({ text: '<a href="#">§</a>', stops: 2 });
});

test("the owner's CSS examples expand with the caret after the semicolon", () => {
  expect(tabbed("css", "m10")).toEqual({ text: "margin: 10px;§", stops: 1 });
  expect(tabbed("css", "df")).toEqual({ text: "display: flex;§", stops: 1 });
  expect(tabbed("css", "  color")).toEqual({ text: "  color: §;", stops: 1 });
});

test("each language name a fence uses reads as markup or a stylesheet, and any other is no Emmet language", () => {
  const read = (fence: string) => {
    const language = emmetLanguage(fence);
    return language && `${language.type} ${language.syntax}${language.prefix ? ` ${language.prefix}` : ""}`;
  };
  expect(["html", "htm", "xml", "svg", "vue", "jsx", "tsx", "css", "scss", "less", "sass"].map(read)).toEqual([
    "markup html",
    "markup html",
    "markup xml",
    "markup xml",
    "markup html",
    "markup jsx <",
    "markup jsx <",
    "stylesheet css",
    "stylesheet scss",
    "stylesheet less",
    "stylesheet sass",
  ]);
  for (const fence of ["sql", "calc", "js", "ts", "python", "markdown", "mermaid", ""]) expect(read(fence), fence).toBeNull();
});

test("each syntax writes its own dialect", () => {
  expect(tabbed("sass", "m10")).toEqual({ text: "margin: 10px§", stops: 1 });
  expect(tabbed("scss", "c$brand")).toEqual({ text: "color: $brand;§", stops: 1 });
  expect(tabbed("xml", "item>name")).toEqual({ text: "<item>\n  <name>§</name>\n</item>", stops: 2 });
  expect(tabbed("tsx", "return <div.card")).toEqual({ text: 'return <div className="card">§</div>', stops: 2 });
});

test("a jsx or tsx block expands only what follows a <, so Tab after JavaScript finds nothing", () => {
  for (const line of ["return x", "const total = a < b", "div.card", "console.log"]) expect(tabbed("jsx", line), line).toBeNull();
});

test("Tab finds nothing after a tag, at a line's start, or after a word no element or property starts like", () => {
  for (const line of ["", "  ", "<div>", "</div>", "<p>Hi</p>", "ul>li*3 ", "10", "-", "$", "{{name}}"]) expect(tabbed("html", line), `html ${line}`).toBeNull();
  for (const line of ["a {", "  color: red;", "}", ".card", "10", "-"]) expect(tabbed("css", line), `css ${line}`).toBeNull();
  expect(emmetParts("p{\u{F0001}1\u{F0002}}", { type: "markup", syntax: "html" })).toBeNull();
});

test("an abbreviation is the run before the caret, and the text before it on the line stays", () => {
  expect(emmetIn("  <p>Some ul>li", 15, emmetLanguage("html") ?? { type: "markup", syntax: "html" })).toEqual({ from: 10, to: 15, abbreviation: "ul>li" });
  expect(tabbed("html", "<td>a")).toEqual({ text: '<td><a href="§"></a>', stops: 3 });
});
