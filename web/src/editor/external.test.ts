import { describe, expect, test } from "vitest";
import { minimalChange } from "./external";

describe("minimalChange", () => {
  test.each([
    ["equal text", "same\n", "same\n", null],
    ["a line added at the top", "one\ntwo\n", "zero\none\ntwo\n", { from: 0, to: 0, insert: "zero\n" }],
    ["a word changed in the middle", "buy oat milk\n", "buy soy milk\n", { from: 4, to: 7, insert: "soy" }],
    ["text removed at the end", "keep this\ndrop this\n", "keep this\n", { from: 10, to: 20, insert: "" }],
    ["a repeated letter added", "aaa", "aaaa", { from: 3, to: 3, insert: "a" }],
    ["everything replaced", "abc", "xyz", { from: 0, to: 3, insert: "xyz" }],
    ["an emoji kept whole", "a😀b", "a😀cb", { from: 3, to: 3, insert: "c" }],
    ["an emoji swapped for one that shares its first half", "x😀", "x😁", { from: 1, to: 3, insert: "😁" }],
    ["an emoji swapped for one that shares its second half", "a\u{1F600}", "a\u{1F200}", { from: 1, to: 3, insert: "\u{1F200}" }],
  ])("%s", (_, before, after, expected) => {
    expect(minimalChange(before, after)).toEqual(expected);
  });
});
