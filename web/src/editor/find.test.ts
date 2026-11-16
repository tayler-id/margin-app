import { expect, test } from "vitest";
import { ChangeSet, Text } from "@codemirror/state";
import { remapped } from "./find";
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

// M7-P2-4: with the bar open, each edit searched the whole note again, a million matches of "e" in 10 MB.
test("after an edit the matches are found again only on the lines it touched, and agree with a search of the whole note", () => {
  const before = Text.of(["one cat", "two dogs", "three cats", "four"]);
  const searched: string[] = [];
  const counted = (text: string, query: string) => {
    searched.push(text);
    return findAll(text, query);
  };
  const insert = ChangeSet.of([{ from: 8, insert: "cat " }], before.length);
  const inserted = insert.apply(before);
  expect(remapped(findAll(before.toString(), "cat"), insert, inserted, "cat", counted)).toEqual(findAll(inserted.toString(), "cat"));
  expect(searched).toEqual(["cat two dogs"]);
  searched.length = 0;
  const join = ChangeSet.of([{ from: 7, to: 8 }], before.length);
  const joined = join.apply(before);
  expect(remapped(findAll(before.toString(), "cat"), join, joined, "cat", counted)).toEqual(findAll(joined.toString(), "cat"));
  expect(searched).toEqual(["one cattwo dogs"]);
});
