import { expect, test } from "vitest";
import { alertRows, proseOf, rulesFor } from "./style-check";
import { editorParser } from "./syntax";

// M24.531: the prose Check Style reads, the rules a note's Vale settings give, and the list's rows.

test("the prose leaves out front matter, code, math, comments and links' addresses and titles, and keeps every place", () => {
  const text = '---\ntitle: very\n---\nA very `very` $very$ <b>very</b> [very](https://very.example "very") <!-- very -->\n\n```\nvery\n```\n![very](v.png)\n';
  const prose = proseOf(text, editorParser("all").parse(text));
  expect(prose.length).toBe(text.length);
  expect(prose.split("\n").length).toBe(text.split("\n").length);
  expect([...prose.matchAll(/very/g)].map((found) => found.index)).toEqual([22, 44, 54, 119]);
});

test("the note's styles give their rules at the levels the ini sets, a rule turned off and another style's left out, the vocabulary's rules after, and what was not run", () => {
  const found = {
    ini: { text: "StylesPath = styles\nVocab = Docs\n[*.md]\nBasedOnStyles = Vale, House\nHouse.Off = NO\nHouse.Hedges = error\n", path: "Trip/Pier.md" },
    files: [
      { path: "House/Hedges.yml", text: "extends: existence\nmessage: '%s'\ntokens: [arguably]\n" },
      { path: "House/Off.yml", text: "extends: existence\nmessage: '%s'\ntokens: [very]\n" },
      { path: "House/Caps.yaml", text: "extends: capitalization\nmessage: x\n" },
      { path: "House/Bad.yml", text: "extends: substitution\nswap: { a: b }\n" },
      { path: "Other/Thing.yml", text: "extends: existence\nmessage: '%s'\ntokens: [thing]\n" },
      { path: "config/vocabularies/Docs/accept.txt", text: "Margin\n" },
      { path: "config/vocabularies/Docs/reject.txt", text: "obviously\n" },
    ],
  };
  const read = rulesFor(found);
  expect(read.rules.map((rule) => [rule.check, rule.level])).toEqual([
    ["House.Hedges", "error"],
    ["Vale.Terms", "error"],
    ["Vale.Avoid", "error"],
  ]);
  expect({ accepted: read.accepted, skipped: read.skipped, problems: read.problems, styles: read.styles, minLevel: read.minLevel }).toEqual({
    accepted: ["Margin"],
    skipped: ["capitalization"],
    problems: ["House.Bad has no message."],
    styles: ["Vale", "House"],
    minLevel: "suggestion",
  });
});

test("a row leads with the level, shows the match on one line with its rule above and its message below, and keeps its place", () => {
  expect(alertRows([{ from: 3, to: 16, level: "warning", check: "House.Hedges", message: "Remove it.", match: "appears\nto be" }])).toEqual([
    { lead: "Warning", text: "appears to be", kicker: "House.Hedges", detail: "Remove it.", from: 3, to: 16 },
  ]);
});
