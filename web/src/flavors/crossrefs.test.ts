import { expect, test } from "vitest";
import { createMarkdown } from "./profiles";

// M24.15: a labeled figure or equation is numbered, and @label in the text refers to it. The
// labels are pandoc-crossref's, fig:name and eq:name, and Quarto's, fig-name and eq-name.

const all = (text: string): string => createMarkdown("all").render(text);

test("a lone image with a figure label is numbered, in either spelling, and loses the label as its id", () => {
  expect(all('![A dot](a.png "The dot"){#fig:dot}\n\n![A line](b.png){#fig-line}\n')).toBe(
    '<p><img src="a.png" alt="A dot" title="The dot" data-figure="1" data-label="fig-dot" /></p>\n<p><img src="b.png" alt="A line" data-figure="2" data-label="fig-line" /></p>\n',
  );
});

test("a label after a space is the paragraph's, and still numbers the image that stands alone in it", () => {
  expect(all("![A dot](a.png) {#fig:dot}\n")).toBe('<p><img src="a.png" alt="A dot" data-figure="1" data-label="fig-dot" /></p>\n');
});

test("an image in a line of words is no figure, whatever its label", () => {
  expect(all("Words ![A dot](a.png){#fig:dot} and more, see @fig:dot.\n")).toBe('<p>Words <img src="a.png" alt="A dot" id="fig:dot" /> and more, see @fig:dot.</p>\n');
});

test("an image with words after it on its line is no figure either", () => {
  expect(all("![A dot](a.png){#fig:dot} then words, see @fig:dot.\n")).toBe('<p><img src="a.png" alt="A dot" id="fig:dot" /> then words, see @fig:dot.</p>\n');
});

test("an image with another id, or none, is not numbered and takes no number", () => {
  expect(all("![One](a.png){#first}\n\n![Two](b.png)\n\n![Three](c.png){#fig:three}\n")).toBe(
    '<p><img src="a.png" alt="One" id="first" /></p>\n<p><img src="b.png" alt="Two" /></p>\n<p><img src="c.png" alt="Three" data-figure="1" data-label="fig-three" /></p>\n',
  );
});

test("a displayed equation with a label after its closing dollars is numbered", () => {
  expect(all("$$ E = mc^2 $$ {#eq:energy}\n\n$$\na^2 + b^2 = c^2\n$$ {#eq-pythagoras}\n")).toBe(
    '<div class="math-display" id="eq-energy" data-number="1">E = mc^2</div>\n<div class="math-display" id="eq-pythagoras" data-number="2">a^2 + b^2 = c^2</div>\n',
  );
});

test("a label on an equation's opening line is TeX and no label, closed or not", () => {
  expect(all("$$ {#eq:x}\nx\n$$\n")).toBe('<div class="math-display">{#eq:x}\nx</div>\n');
  expect(all("$$ {#eq:x}\nx\n")).toBe('<div class="math-display">{#eq:x}\nx</div>\n');
});

test("an equation with no label has no number and takes none", () => {
  expect(all("$$ x $$\n\n$$ y $$ {#eq:y}\n")).toBe('<div class="math-display">x</div>\n<div class="math-display" id="eq-y" data-number="1">y</div>\n');
});

test("the text after a labeled equation's closing line is no longer math", () => {
  expect(all("$$\nx\n$$ {#eq:x}\n\nPlain words.\n")).toBe('<div class="math-display" id="eq-x" data-number="1">x</div>\n<p>Plain words.</p>\n');
});

test("an equation with its own tag keeps it, takes no number, and is referred to by it", () => {
  expect(all("$$ x \\tag{A} $$ {#eq:x}\n\n$$ y $$ {#eq:y}\n\nSee @eq:x and @eq:y.\n")).toBe(
    '<div class="math-display" id="eq-x">x \\tag{A}</div>\n<div class="math-display" id="eq-y" data-number="1">y</div>\n<p>See <a class="crossref" href="#eq-x">Equation A</a> and <a class="crossref" href="#eq-y">Equation 1</a>.</p>\n',
  );
});

test("a reference reads Figure or Equation and its number, before or after the place, in either spelling", () => {
  expect(all('As @fig-dot shows, and @eq:energy says.\n\n![A dot](a.png "The dot"){#fig:dot}\n\n$$ E = mc^2 $$ {#eq-energy}\n\nAgain: @fig:dot.\n')).toBe(
    '<p>As <a class="crossref" href="#fig-dot">Figure 1</a> shows, and <a class="crossref" href="#eq-energy">Equation 1</a> says.</p>\n' +
      '<p><img src="a.png" alt="A dot" title="The dot" data-figure="1" data-label="fig-dot" /></p>\n' +
      '<div class="math-display" id="eq-energy" data-number="1">E = mc^2</div>\n' +
      '<p>Again: <a class="crossref" href="#fig-dot">Figure 1</a>.</p>\n',
  );
});

test("figures and equations count apart", () => {
  expect(all("![a](a.png){#fig:a}\n\n$$ x $$ {#eq:x}\n\n![b](b.png){#fig:b}\n\n@fig:b and @eq:x\n")).toContain('<a class="crossref" href="#fig-b">Figure 2</a> and <a class="crossref" href="#eq-x">Equation 1</a>');
});

test("a reference to no label stays as written", () => {
  expect(all("See @fig:nowhere and @eq:nothing.\n")).toBe("<p>See @fig:nowhere and @eq:nothing.</p>\n");
});

test("a label used twice numbers both, and a reference goes to the first", () => {
  expect(all("![a](a.png){#fig:same}\n\n![b](b.png){#fig:same}\n\n@fig:same\n")).toBe(
    '<p><img src="a.png" alt="a" data-figure="1" data-label="fig-same" /></p>\n<p><img src="b.png" alt="b" data-figure="2" data-label="fig-same" /></p>\n<p><a class="crossref" href="#fig-same">Figure 1</a></p>\n',
  );
});

test("an at sign inside a word, an unknown kind and a bare kind are text", () => {
  expect(all("![a](a.png){#fig:a}\n\nmail me@fig:a, @sec:a, @fig: and @fig\n")).toContain("<p>mail me@fig:a, @sec:a, @fig: and @fig</p>");
});

test("a reference ends at its label, so the stop after it stays", () => {
  expect(all("![a](a.png){#fig:a-1}\n\n(@fig:a-1), @fig:a-1- and @fig:a-1.\n")).toContain(
    '<p>(<a class="crossref" href="#fig-a-1">Figure 1</a>), <a class="crossref" href="#fig-a-1">Figure 1</a>- and <a class="crossref" href="#fig-a-1">Figure 1</a>.</p>',
  );
});

test("a reference in code is code", () => {
  expect(all("![a](a.png){#fig:a}\n\n`@fig:a`\n")).toContain("<p><code>@fig:a</code></p>");
});

test("Pandoc reads the labels, and a flavor without them leaves the note as it was", () => {
  const note = "![a](a.png){#fig:a}\n\n$$ x $$ {#eq:x}\n\n@fig:a\n";
  expect(createMarkdown("pandoc").render(note)).toBe(
    '<p><img src="a.png" alt="a" data-figure="1" data-label="fig-a" /></p>\n<div class="math-display" id="eq-x" data-number="1">x</div>\n<p><a class="crossref" href="#fig-a">Figure 1</a></p>\n',
  );
  expect(createMarkdown("github").render(note)).toBe('<p><img src="a.png" alt="a" />{#fig:a}</p>\n<p><span class="math-display"> x </span> {#eq:x}</p>\n<p>@fig:a</p>\n');
});

test("an image labeled as an equation is no figure", () => {
  expect(all("![Four](d.png){#eq:four}\n\n@eq:four\n")).toBe('<p><img src="d.png" alt="Four" id="eq:four" /></p>\n<p>@eq:four</p>\n');
});

test("an image that is a heading's or a list item's whole text is no figure and takes no number", () => {
  expect(all("# ![a](a.png){#fig:a}\n\n- ![b](b.png){#fig:b}\n\n![c](c.png){#fig:c}\n\n@fig:a @fig:b @fig:c\n")).toBe(
    '<h1><img src="a.png" alt="a" id="fig:a" /></h1>\n<ul>\n<li><img src="b.png" alt="b" id="fig:b" /></li>\n</ul>\n' +
      '<p><img src="c.png" alt="c" data-figure="1" data-label="fig-c" /></p>\n<p>@fig:a @fig:b <a class="crossref" href="#fig-c">Figure 1</a></p>\n',
  );
});

test("an equation's label used twice numbers both, and a reference goes to the first", () => {
  expect(all("$$ x $$ {#eq:same}\n\n$$ y $$ {#eq:same}\n\n@eq:same\n")).toBe(
    '<div class="math-display" id="eq-same" data-number="1">x</div>\n<div class="math-display" id="eq-same" data-number="2">y</div>\n<p><a class="crossref" href="#eq-same">Equation 1</a></p>\n',
  );
});

test("a starred tag is a tag too, and a tag's own marks reach the page as text", () => {
  expect(all("$$ x \\tag*{B} $$ {#eq:x}\n\n$$ y \\tag{a<b} $$ {#eq:y}\n\n@eq:x and @eq:y\n")).toContain('<p><a class="crossref" href="#eq-x">Equation B</a> and <a class="crossref" href="#eq-y">Equation a&lt;b</a></p>');
});

// M24.151: a table's caption is Pandoc's, a paragraph beside the table that begins Table:, table:
// or a colon, and its label is in braces at the caption's end.

const sizes = "| Thing | Size |\n| --- | --- |\n| Pier | 40 m |\n";
const table = "<table>\n<thead>\n<tr>\n<th>Thing</th>\n<th>Size</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Pier</td>\n<td>40 m</td>\n</tr>\n</tbody>\n</table>\n";
/** A numbered table is a figure, with its caption above the table. */
const drawn = (caption: string, id: string): string => `<figure class="table" id="${id}">\n<figcaption>${caption}</figcaption>\n${table}</figure>\n`;
const numbered = (number: number, words = ""): string => `<span class="table-number">Table ${number}</span>${words === "" ? "" : `: ${words}`}`;

test("a labeled caption after a table numbers it, and the paragraph becomes the table's caption", () => {
  expect(all(`${sizes}\n: Sizes at the harbour {#tbl:sizes}\n`)).toBe(drawn(numbered(1, "Sizes at the harbour"), "tbl-sizes"));
});

test("a caption may begin Table: or table:, and its label may be spelled with a hyphen", () => {
  expect(all(`${sizes}\nTable: Sizes *here* {#tbl-sizes}\n`)).toBe(drawn(numbered(1, "Sizes <em>here</em>"), "tbl-sizes"));
  expect(all(`${sizes}\ntable: Sizes {#tbl:sizes}\n`)).toBe(drawn(numbered(1, "Sizes"), "tbl-sizes"));
});

test("a labeled caption before a table is its caption too", () => {
  expect(all(`Table: Sizes {#tbl:sizes}\n\n${sizes}`)).toBe(drawn(numbered(1, "Sizes"), "tbl-sizes"));
});

test("a caption with a label and no words is the number alone", () => {
  expect(all(`${sizes}\n: {#tbl:sizes}\n`)).toBe(drawn(numbered(1), "tbl-sizes"));
});

test("a caption between two tables is the first one's, and tables count apart from figures", () => {
  const html = all(`![a](a.png){#fig:a}\n\n${sizes}\nTable: First {#tbl:one}\n\n${sizes}\nTable: Second {#tbl:two}\n\n@tbl:two, @tbl-one and @fig:a\n`);
  expect(html).toBe(
    '<p><img src="a.png" alt="a" data-figure="1" data-label="fig-a" /></p>\n' +
      drawn(numbered(1, "First"), "tbl-one") +
      drawn(numbered(2, "Second"), "tbl-two") +
      '<p><a class="crossref" href="#tbl-two">Table 2</a>, <a class="crossref" href="#tbl-one">Table 1</a> and <a class="crossref" href="#fig-a">Figure 1</a></p>\n',
  );
});

test("a paragraph beside a table with no table label, or with no caption's beginning, stays a paragraph", () => {
  const plain = table;
  expect(all(`${sizes}\n: Sizes at the harbour\n`)).toBe(`${plain}<p>: Sizes at the harbour</p>\n`);
  expect(all(`${sizes}\nSizes at the harbour {#tbl:sizes}\n`)).toBe(`${plain}<p id="tbl:sizes">Sizes at the harbour</p>\n`);
  expect(all(`${sizes}\n: Sizes {#fig:sizes}\n`)).toBe(`${plain}<p id="fig:sizes">: Sizes</p>\n`);
});

test("a labeled caption with no table beside it stays a paragraph, and a reference to it stays as written", () => {
  expect(all("Words.\n\nTable: Sizes {#tbl:sizes}\n\nMore words, @tbl:sizes.\n")).toBe('<p>Words.</p>\n<p id="tbl:sizes">Table: Sizes</p>\n<p>More words, @tbl:sizes.</p>\n');
});

test("a table takes one caption, so a second labeled paragraph beside it stays a paragraph", () => {
  expect(all(`Table: Before {#tbl:before}\n\n${sizes}\nTable: After {#tbl:after}\n\n@tbl:after @tbl:before\n`)).toBe(
    `<p id="tbl:before">Table: Before</p>\n${drawn(numbered(1, "After"), "tbl-after")}<p><a class="crossref" href="#tbl-after">Table 1</a> @tbl:before</p>\n`,
  );
});

test("one caption between two tables is the first one's alone", () => {
  expect(all(`${sizes}\nTable: Only {#tbl:only}\n\n${sizes}`)).toBe(`${drawn(numbered(1, "Only"), "tbl-only")}${table}`);
});

test("a table's label used twice numbers both, and a reference goes to the first", () => {
  expect(all(`${sizes}\n: One {#tbl:same}\n\n${sizes}\n: Two {#tbl:same}\n\n@tbl:same\n`)).toBe(
    `${drawn(numbered(1, "One"), "tbl-same")}${drawn(numbered(2, "Two"), "tbl-same")}<p><a class="crossref" href="#tbl-same">Table 1</a></p>\n`,
  );
});

test("a table in a list item takes the caption beside it there", () => {
  expect(all(`- Item\n\n  ${sizes.trimEnd().split("\n").join("\n  ")}\n\n  Table: Inside {#tbl:inside}\n`)).toContain(
    '<figure class="table" id="tbl-inside">\n<figcaption><span class="table-number">Table 1</span>: Inside</figcaption>\n<table>',
  );
});

test("a flavor that reads no labels leaves a table's caption paragraph as it was", () => {
  expect(createMarkdown("github").render(`${sizes}\nTable: Sizes {#tbl:sizes}\n\n@tbl:sizes\n`)).toContain("<p>Table: Sizes {#tbl:sizes}</p>\n<p>@tbl:sizes</p>\n");
  expect(createMarkdown("pandoc").render(`${sizes}\nTable: Sizes {#tbl:sizes}\n\n@tbl:sizes\n`)).toContain('<figcaption><span class="table-number">Table 1</span>: Sizes</figcaption>');
});

test("a label may touch the closing dollars or stand off from them, with spaces after it", () => {
  expect(all("$$ x $${#eq:x}\n\n$$\ny\n$$   {#eq:y}   \n")).toBe('<div class="math-display" id="eq-x" data-number="1">x</div>\n<div class="math-display" id="eq-y" data-number="2">y</div>\n');
});
