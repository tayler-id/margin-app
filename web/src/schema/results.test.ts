import { describe, expect, test } from "vitest";
import type { QueryReply } from "../bridge/protocol";
import { resultCSV, resultLine, resultTable } from "./results";

const reply = (over: Partial<QueryReply>): QueryReply => ({ columns: [], rows: [], truncated: false, ...over });

describe("resultTable", () => {
  test("writes a Markdown table", () => {
    expect(resultTable(reply({ columns: ["id", "title"], rows: [["1", "First"], ["2", "Second"]] }))).toBe("| id | title |\n| --- | --- |\n| 1 | First |\n| 2 | Second |\n");
  });

  test("a NULL reads as NULL, and an empty string stays empty", () => {
    expect(resultTable(reply({ columns: ["a", "b"], rows: [[null, ""]] }))).toBe("| a | b |\n| --- | --- |\n| NULL |  |\n");
  });

  test("a pipe in a value cannot break a row", () => {
    expect(resultTable(reply({ columns: ["a|b"], rows: [["x|y"]] }))).toBe("| a\\|b |\n| --- |\n| x\\|y |\n");
  });

  test("a line break in a value cannot break a row", () => {
    expect(resultTable(reply({ columns: ["a"], rows: [["one\ntwo\r\nthree"]] }))).toBe("| a |\n| --- |\n| one two three |\n");
  });

  test("a backslash before a pipe stays literal", () => {
    expect(resultTable(reply({ columns: ["a"], rows: [["x\\|y"]] }))).toBe("| a |\n| --- |\n| x\\\\\\|y |\n");
  });

  test("a truncated result says so under the table", () => {
    expect(resultTable(reply({ columns: ["a"], rows: [["1"]], truncated: true }))).toBe("| a |\n| --- |\n| 1 |\n\nFirst 1 row of more.\n");
  });
});

describe("resultCSV", () => {
  test("writes a header and rows", () => {
    expect(resultCSV(reply({ columns: ["id", "title"], rows: [["1", "First"]] }))).toBe("id,title\r\n1,First\r\n");
  });

  test("quotes what would break a field, and doubles a quote", () => {
    expect(resultCSV(reply({ columns: ["a"], rows: [["x,y"], ['say "hi"'], ["one\ntwo"], ["line\rend"]] }))).toBe('a\r\n"x,y"\r\n"say ""hi"""\r\n"one\ntwo"\r\n"line\rend"\r\n');
  });

  test("a NULL is an empty field, and an empty string is quoted so the two differ", () => {
    expect(resultCSV(reply({ columns: ["a", "b"], rows: [[null, ""]] }))).toBe('a,b\r\n,""\r\n');
  });

  test("a value a spreadsheet would run as a formula keeps its text and cannot run", () => {
    expect(resultCSV(reply({ columns: ["a"], rows: [["=1+1"], ["+1"], ["-1"], ["@x"], ["\tx"]] }))).toBe("a\r\n'=1+1\r\n'+1\r\n'-1\r\n'@x\r\n\"'\tx\"\r\n");
  });
});

describe("resultLine", () => {
  test("counts rows", () => {
    expect(resultLine(reply({ columns: ["a"], rows: [["1"]] }))).toBe("1 row");
    expect(resultLine(reply({ columns: ["a"], rows: [["1"], ["2"]] }))).toBe("2 rows");
    expect(resultLine(reply({ columns: ["a"], rows: [] }))).toBe("0 rows");
  });

  test("a capped result says more wait", () => {
    expect(resultLine(reply({ columns: ["a"], rows: Array.from({ length: 1000 }, () => ["1"]), truncated: true }))).toBe("First 1,000 rows of more");
  });

  test("a statement that returns nothing says what it changed", () => {
    expect(resultLine(reply({ affected: 3 }))).toBe("3 rows changed");
    expect(resultLine(reply({ affected: 1 }))).toBe("1 row changed");
  });

  test("a failure is its own line", () => {
    expect(resultLine(reply({ failure: "no such table: nowhere" }))).toBe("no such table: nowhere");
  });
});

// M27-P3-9: a cell from the database is text, so Markdown that would make it a link, a tag or math is escaped.
test("Insert as Table escapes a wikilink, a tag, a dollar sign and a backtick in a cell", () => {
  expect(resultTable({ columns: ["note"], rows: [["[[Plan]] #todo $5 `x`"]], truncated: false })).toBe("| note |\n| --- |\n| \\[\\[Plan]] \\#todo \\$5 \\`x\\` |\n");
});
