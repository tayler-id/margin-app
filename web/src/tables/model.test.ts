import { expect, test } from "vitest";
import { alignOf, columnsOf, printDashes, printRow, sortedOrder, withColumn } from "./model";

test("a row prints with a space each side of a cell, and an empty cell as two spaces", () => {
  expect(printRow(["a", "b"])).toBe("| a | b |");
  expect(printRow(["", "x", ""])).toBe("|  | x |  |");
  expect(printRow(["one"])).toBe("| one |");
});

test("the line of dashes says how each column is aligned", () => {
  expect([":--", ":---:", "--:", "---", "-", ":-:", " :-- ", ":"].map(alignOf)).toEqual(["left", "center", "right", "none", "none", "center", "left", "none"]);
  expect(printDashes(["none", "left", "center", "right"])).toBe("| --- | :--- | :---: | ---: |");
});

test("a row shorter than the table is filled out with empty cells, and a longer one keeps its extra cells", () => {
  expect(columnsOf(["a"], 3)).toEqual(["a", "", ""]);
  expect(columnsOf(["a", "b", "c", "d"], 3)).toEqual(["a", "b", "c", "d"]);
  expect(columnsOf([], 2)).toEqual(["", ""]);
});

const grid = [
  ["Name", "Qty", "Note"],
  ["apples", "3", "red"],
  ["pears", "5", ""],
];

test("a column is put in, taken out, copied and moved in every row alike", () => {
  expect(withColumn(grid, { insert: 1 })).toEqual([
    ["Name", "", "Qty", "Note"],
    ["apples", "", "3", "red"],
    ["pears", "", "5", ""],
  ]);
  expect(withColumn(grid, { insert: 3 })).toEqual([
    ["Name", "Qty", "Note", ""],
    ["apples", "3", "red", ""],
    ["pears", "5", "", ""],
  ]);
  expect(withColumn(grid, { remove: 0 })).toEqual([
    ["Qty", "Note"],
    ["3", "red"],
    ["5", ""],
  ]);
  expect(withColumn(grid, { copy: 1 })).toEqual([
    ["Name", "Qty", "Qty", "Note"],
    ["apples", "3", "3", "red"],
    ["pears", "5", "5", ""],
  ]);
  expect(withColumn(grid, { move: 0, to: 2 })).toEqual([
    ["Qty", "Note", "Name"],
    ["3", "red", "apples"],
    ["5", "", "pears"],
  ]);
  expect(withColumn(grid, { move: 2, to: 1 })).toEqual([
    ["Name", "Note", "Qty"],
    ["apples", "red", "3"],
    ["pears", "", "5"],
  ]);
});

const order = (cells: string[], descending = false): string[] => sortedOrder(cells, descending).map((at) => cells[at] ?? "");

test("a column sorts numbers by value, then text by its letters, with empty cells last either way", () => {
  expect(order(["10", "9", "100", "2.5"])).toEqual(["2.5", "9", "10", "100"]);
  expect(order(["pear", "Apple", "banana"])).toEqual(["Apple", "banana", "pear"]);
  expect(order(["b", "", "a", "3", ""])).toEqual(["3", "a", "b", "", ""]);
  expect(order(["b", "", "a", "3"], true)).toEqual(["b", "a", "3", ""]);
  expect(order(["$1,850.00", "$920", "-5", "12%"])).toEqual(["-5", "12%", "$920", "$1,850.00"]);
  // A number with a comma sits between the plain numbers around it, which it could not as text.
  expect(order(["1,200", "5000", "900"])).toEqual(["900", "1,200", "5000"]);
  expect(order(["item 10", "item 9", "item 1"])).toEqual(["item 1", "item 9", "item 10"]);
});

test("a capital and its small letter compare equal, so they keep their order", () => {
  expect(sortedOrder(["B", "b", "a"], false)).toEqual([2, 0, 1]);
  expect(sortedOrder(["b", "B", "a"], false)).toEqual([2, 0, 1]);
});

test("rows that compare equal keep the order they had, up or down", () => {
  expect(sortedOrder(["b", "a", "b", "a"], false)).toEqual([1, 3, 0, 2]);
  expect(sortedOrder(["b", "a", "b", "a"], true)).toEqual([0, 2, 1, 3]);
  expect(sortedOrder([], false)).toEqual([]);
});
