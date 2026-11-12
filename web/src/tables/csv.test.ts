import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cellOf, endsInQuotes, parseDelimited, printCsv, rowsOfTable, tableOf, textOf } from "./csv";
import { randomRows, seeded } from "./random-rows";

const folder = join(import.meta.dirname, "fixtures");
/** A fixture's text without the one line end its file ends with. */
function fixture(name: string): string {
  const text = readFileSync(join(folder, name), "utf8");
  if (!text.endsWith("\n") || text.endsWith("\n\n")) throw new Error(`${name} must end with one line end`);
  return text.slice(0, -1);
}

const pairs = readdirSync(folder)
  .filter((name) => name.endsWith(".csv") && name !== "cells.csv")
  .map((name) => name.slice(0, -4))
  .sort();

test("the fixtures are six pairs of one table as CSV and as a pipe table, and one of tab-separated cells", () => {
  expect(pairs).toEqual(["empty", "lines", "pipes", "plain", "quoted", "unicode"]);
  expect(readdirSync(folder).sort()).toEqual([...pairs.flatMap((name) => [`${name}.csv`, `${name}.md`]), "cells.csv", "cells.md", "cells.tsv"].sort());
});

test.each(pairs)("the CSV of %s becomes its pipe table, byte for byte", (name) => {
  const rows = parseDelimited(fixture(`${name}.csv`));
  expect(rows && tableOf(rows)).toBe(fixture(`${name}.md`));
});

test.each(pairs)("the pipe table of %s becomes its CSV again, byte for byte", (name) => {
  const rows = rowsOfTable(fixture(`${name}.md`));
  expect(rows && printCsv(rows)).toBe(fixture(`${name}.csv`));
});

test("tab-separated cells become a table, and the table gives back CSV", () => {
  const rows = parseDelimited(fixture("cells.tsv"));
  expect(rows).toEqual([
    ["Name", "Note"],
    ["apples", "red, sweet"],
    ["pears", "green | soft"],
  ]);
  expect(rows && tableOf(rows)).toBe(fixture("cells.md"));
  const back = rowsOfTable(fixture("cells.md"));
  expect(back && printCsv(back)).toBe(fixture("cells.csv"));
});

test("a quoted field keeps its commas, its doubled quotes as one, and its line ends", () => {
  expect(parseDelimited('a,"b, c"\n"say ""hi""","two\nlines"')).toEqual([
    ["a", "b, c"],
    ['say "hi"', "two\nlines"],
  ]);
  expect(parseDelimited("a,b\r\nc,d\r\n")).toEqual([
    ["a", "b"],
    ["c", "d"],
  ]);
});

test("text whose first row has no comma and no tab is not a table", () => {
  expect(parseDelimited("just a sentence")).toBeNull();
  expect(parseDelimited("")).toBeNull();
  expect(parseDelimited("one\ntwo, three")).toBeNull();
});

test("tabs win over commas when the text has a tab", () => {
  expect(parseDelimited("a, b\tc\nd\te")).toEqual([
    ["a, b", "c"],
    ["d", "e"],
  ]);
});

test("a short row is filled out to the header's width, and a blank last line is not a row", () => {
  expect(tableOf([["a", "b", "c"], ["d"]])).toBe("| a | b | c |\n| --- | --- | --- |\n| d |  |  |");
  expect(parseDelimited("a,b\nc,d\n\n")).toEqual([
    ["a", "b"],
    ["c", "d"],
  ]);
  // A last line that is only a comma is a row of two empty fields.
  expect(parseDelimited("a,b\n,\n")).toEqual([
    ["a", "b"],
    ["", ""],
  ]);
});

test("a cell escapes a pipe, a backtick and a backslash before either, and reads back to the same text", () => {
  const texts = ["a|b", "`x`", "C:\\dir", "x\\|y", "\\\\", "end\\", "\\`", "two\nlines", "plain"];
  expect(texts.map(cellOf)).toEqual(["a\\|b", "\\`x\\`", "C:\\dir", "x\\\\\\|y", "\\\\\\", "end\\", "\\\\\\`", "two<br>lines", "plain"]);
  expect(texts.map((text) => textOf(cellOf(text)))).toEqual(texts);
});

test("a br tag the text spells out is escaped, so it is not read back as a line end", () => {
  const texts = ["a<br>b", "x\\<BR/>", "a < b", "\\<b>", "one\ntwo<br />three"];
  expect(texts.map(cellOf)).toEqual(["a\\<br>b", "x\\\\\\<BR/>", "a < b", "\\\\<b>", "one<br>two\\<br />three"]);
  expect(texts.map((text) => textOf(cellOf(text)))).toEqual(texts);
  expect(textOf("a<br>b<BR />c")).toBe("a\nb\nc");
});

test("a backslash before a line end is doubled, so the line end is still one and not the text of a br tag", () => {
  expect(cellOf("line one\\\nline two")).toBe("line one\\\\<br>line two");
  expect(textOf("line one\\\\<br>line two")).toBe("line one\\\nline two");
});

test("a field that holds a tab is quoted, and a quoted tab in the first row leaves the text comma-separated", () => {
  expect(printCsv([["a\tb", "c"]])).toBe('"a\tb",c');
  expect(parseDelimited('"a\tb",c\n1,2')).toEqual([
    ["a\tb", "c"],
    ["1", "2"],
  ]);
  expect(parseDelimited('x,"a ""q""\tb"\n1,2')).toEqual([
    ["x", 'a "q"\tb'],
    ["1", "2"],
  ]);
  // Only the first row decides. A bare tab in a later row is a character of its field.
  expect(parseDelimited("a,b\nc\td,e")).toEqual([
    ["a", "b"],
    ["c\td", "e"],
  ]);
  // A quote in the middle of a field opens nothing, so the tab after it is a bare one.
  expect(parseDelimited('5" nail\tx\na\tb')).toEqual([
    ['5" nail', "x"],
    ["a", "b"],
  ]);
  // Tab-separated text has no quoting, so a quote there is a character and the tab after it still splits.
  expect(parseDelimited('"Name"\tQty\na\tb')).toEqual([
    ['"Name"', "Qty"],
    ["a", "b"],
  ]);
});

test("2,000 random tables go to CSV and back, and to a pipe table and back, with every field as it was", () => {
  const next = seeded(19);
  for (let run = 0; run < 2000; run += 1) {
    const rows = randomRows(next);
    const csv = printCsv(rows);
    expect(parseDelimited(csv), `run ${run}, CSV ${JSON.stringify(csv)}`).toEqual(rows);
    expect(rowsOfTable(tableOf(rows)), `run ${run}, table ${JSON.stringify(tableOf(rows))}`).toEqual(rows);
  }
});

test("spaces at a field's edges go, since a table's cell cannot hold them", () => {
  expect(tableOf([["a ", " b"], [" c", "\td "]])).toBe("| a | b |\n| --- | --- |\n| c | d |");
  expect(tableOf([])).toBe("|  |\n| --- |");
});

test("a tab inside a quoted field under a comma-separated first line stays in its field", () => {
  expect(parseDelimited('a,b\n"c\td",e')).toEqual([
    ["a", "b"],
    ["c\td", "e"],
  ]);
});

test("CSV quotes a field only when it must", () => {
  expect(printCsv([["plain", "a,b", 'say "hi"', "two\nlines", " padded ", ""]])).toBe('plain,"a,b","say ""hi""","two\nlines"," padded ",');
});

test("a table's rows are read without its line of dashes, each cell as plain text", () => {
  expect(rowsOfTable("| a\\|b | c |\n|:--|--:|\n|  d  ||\n| e |")).toEqual([
    ["a|b", "c"],
    ["d", ""],
    ["e", ""],
  ]);
  expect(rowsOfTable("a | b\n--- | ---\nc | d")).toEqual([
    ["a", "b"],
    ["c", "d"],
  ]);
  expect(rowsOfTable("| a | b |")).toBeNull();
  expect(rowsOfTable("| a | b |\n| c | d |")).toBeNull();
  expect(rowsOfTable("not a table")).toBeNull();
});

test("a row with no pipe at its end keeps a last cell that ends in an escaped pipe", () => {
  expect(rowsOfTable("a | b\\|\n--- | ---\nc | d\\|")).toEqual([
    ["a", "b|"],
    ["c", "d|"],
  ]);
  expect(rowsOfTable("| a | b\\| |\n|---|---|\n| c |  |")).toEqual([
    ["a", "b|"],
    ["c", ""],
  ]);
});

test("text ends inside a quoted field when a quote that opens one has no partner", () => {
  expect(endsInQuotes('a,b\n"x')).toBe(true);
  expect(endsInQuotes('a,"b ""c""')).toBe(true);
  expect(endsInQuotes('a,b\n"x\n\ny",z')).toBe(false);
  expect(endsInQuotes('a,"b"\n"c",d')).toBe(false);
  expect(endsInQuotes('5" nail,b')).toBe(false);
  // Tab-separated text has no quoting, so a quote there opens nothing.
  expect(endsInQuotes('a\t"b\nc\td')).toBe(false);
});

test("a quote in the middle of an unquoted field is that character", () => {
  expect(parseDelimited('5" nail,2" pipe\na,b')).toEqual([
    ['5" nail', '2" pipe'],
    ["a", "b"],
  ]);
});

test("a row wider than the first widens the header", () => {
  expect(tableOf([["a"], ["b", "c"]])).toBe("| a |  |\n| --- | --- |\n| b | c |");
});
