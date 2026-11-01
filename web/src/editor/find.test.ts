import { expect, test } from "vitest";
import { findAll } from "./highlight";

test("find matches anywhere in a word, ignoring case and diacritics, without overlaps", () => {
  expect(findAll("Café cafe CAFE", "cafe")).toEqual([
    { from: 0, to: 4 },
    { from: 5, to: 9 },
    { from: 10, to: 14 },
  ]);
  expect(findAll("aaaa", "aa")).toEqual([
    { from: 0, to: 2 },
    { from: 2, to: 4 },
  ]);
  expect(findAll("one two", " two")).toEqual([{ from: 3, to: 7 }]);
  expect(findAll("décor", "deco")).toEqual([{ from: 0, to: 4 }]);
  expect(findAll("anything", "")).toEqual([]);
});
