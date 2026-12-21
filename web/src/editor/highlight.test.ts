import { expect, test } from "vitest";
import { findTerms } from "./highlight";

test("a term matches the start of a word, in any case", () => {
  expect(findTerms("Groceries and grocery lists", ["groc"])).toEqual([
    { from: 0, to: 4 },
    { from: 14, to: 18 },
  ]);
  expect(findTerms("progress", ["gre"])).toEqual([]);
});

test("a term matches without diacritics, and the span covers a decomposed accent", () => {
  expect(findTerms("Café au lait", ["cafe"])).toEqual([{ from: 0, to: 4 }]);
  expect(findTerms("Café au lait", ["cafe"])).toEqual([{ from: 0, to: 5 }]);
});

test("a phrase matches as written, and offsets count UTF-16 units after an emoji", () => {
  expect(findTerms("📝 the light roast", ["light roast"])).toEqual([{ from: 7, to: 18 }]);
});

test("matches come back in order without overlaps, and blank terms match nothing", () => {
  expect(findTerms("oat oatmeal", ["oatm", "oat", " "])).toEqual([
    { from: 0, to: 3 },
    { from: 4, to: 8 },
  ]);
});
