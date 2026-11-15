import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { escapePattern, expand, patternMatches, spanOf } from "./pattern";

const spans = (text: string, source: string) => patternMatches(text, source)?.map(spanOf) ?? null;

test("a pattern ignores case, reads ^ and $ at each line's ends, and keeps diacritics", () => {
  expect(spans("Cat cat CAT", "cat")).toEqual([
    { from: 0, to: 3 },
    { from: 4, to: 7 },
    { from: 8, to: 11 },
  ]);
  expect(spans("2026-11-13 and 1999-01-02", "\\d{4}-\\d{2}-\\d{2}")).toEqual([
    { from: 0, to: 10 },
    { from: 15, to: 25 },
  ]);
  expect(spans("one\ntwo one\none", "^one$")).toEqual([
    { from: 0, to: 3 },
    { from: 12, to: 15 },
  ]);
  expect(spans("Café cafe", "cafe")).toEqual([{ from: 5, to: 9 }]);
  expect(spans("a 😀 b", "\\p{Extended_Pictographic}")).toEqual([{ from: 2, to: 4 }]);
});

test("a pattern skips matches of no length, finds nothing when empty, and is null when it does not compile", () => {
  expect(spans("bab", "a*")).toEqual([{ from: 1, to: 2 }]);
  expect(spans("one\ntwo", "^")).toEqual([]);
  expect(spans("anything", "")).toEqual([]);
  expect(spans("anything", "(")).toBeNull();
  expect(spans("anything", "a{2,1}")).toBeNull();
});

test("an empty pattern reads nothing, so turning the toggle on before typing costs nothing", () => {
  const read = vi.spyOn(String.prototype, "matchAll");
  expect(patternMatches("x".repeat(1000), "")).toEqual([]);
  expect(read).not.toHaveBeenCalled();
  read.mockRestore();
});

test("a replacement reads $ as JavaScript's replace does", () => {
  const match = /(?<year>\d{4})-(\d{2})-(\d{2})/u.exec("before 2026-11-13 after");
  if (!match) throw new Error("the test's own pattern found nothing");
  expect(expand("$3/$2/$1", match)).toBe("13/11/2026");
  expect(expand("$<year>!", match)).toBe("2026!");
  expect(expand("[$&]", match)).toBe("[2026-11-13]");
  expect(expand("$$1 $", match)).toBe("$1 $");
  expect(expand("$0 $4 $10 $01", match)).toBe("$0 $4 20260 2026");
  expect(expand("$<nope> $<year", match)).toBe(" $<year");
  expect(expand("$`|$'", match)).toBe("before | after");
});

test("each match's replacement is what String.prototype.replace gives the same pattern", () => {
  const text = "Ada 1815, Grace 1906; ada again 2024.\nLast line 7";
  const sources = ["(\\w+) (\\d+)", "(?<name>[a-z]+)(\\s)", "^(\\w)", "\\d", "(x)?y?\\d"];
  const templates = ["$2 $1", "<$&>", "$<name>-$2", "$$-$`-$'", "$1$1$01$10$11", "$<missing>|$<name", "$"];
  for (const source of sources) {
    for (const template of templates) {
      const matches = patternMatches(text, source) ?? [];
      let built = "";
      let at = 0;
      for (const match of matches) {
        built += text.slice(at, match.index) + expand(template, match);
        at = match.index + match[0].length;
      }
      built += text.slice(at);
      expect(built, `${source} with ${template}`).toBe(text.replace(new RegExp(source, "gimu"), template));
    }
  }
});

test("escaping a text makes a pattern that finds the text itself", () => {
  const text = "a.b*c (d) [e] {f} g|h ^i$ j+k? l\\m /n/";
  expect(escapePattern(text)).toBe("a\\.b\\*c \\(d\\) \\[e\\] \\{f\\} g\\|h \\^i\\$ j\\+k\\? l\\\\m \\/n\\/");
  expect(spans(`x ${text} y`, escapePattern(text))).toEqual([{ from: 2, to: 2 + text.length }]);
});

test("each shared fixture's replacement, built from expand, is what JavaScript's replace gives, and native's port reads the same file", () => {
  const { cases } = JSON.parse(readFileSync(new URL("./pattern-fixtures.json", import.meta.url), "utf8")) as { cases: { text: string; source: string; template: string; expected: string }[] };
  expect(cases.length).toBe(42);
  for (const { text, source, template, expected } of cases) {
    expect(text.replace(new RegExp(source, "gimu"), template), `${source} with ${template}`).toBe(expected);
    let built = "";
    let at = 0;
    for (const match of patternMatches(text, source) ?? []) {
      built += text.slice(at, match.index) + expand(template, match);
      at = match.index + match[0].length;
    }
    expect(built + text.slice(at), `${source} with ${template}`).toBe(expected);
  }
});
