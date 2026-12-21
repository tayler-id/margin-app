import { expect, test } from "vitest";
import { accessibilityIssues, noteLanguage } from "./a11y-check";
import { editorParser } from "./syntax";

// M24.59: what an export would miss, as WCAG 2.2's techniques and Word's Accessibility Checker name it.

test("the note's language comes from its lang property in YAML or TOML when it reads as a language tag, and else from the fallback", () => {
  expect(noteLanguage("---\nlang: fr-CA\n---\n# Quai\n", "en-US")).toBe("fr-CA");
  expect(noteLanguage('+++\nlang = "de"\n+++\n', "en-US")).toBe("de");
  expect(noteLanguage("---\nlang: not a language\n---\n", "en-US")).toBe("en-US");
  expect(noteLanguage("# No front matter\n", "en-GB")).toBe("en-GB");
});

const issues = (text: string) => accessibilityIssues(text, editorParser("all").parse(text));

test("an image with no description is an error at its line, and one with words is fine", () => {
  expect(issues("# Pier\n\n![](pier.png) and ![A pier at dusk](dusk.png)\n\n![  ](blank.png)\n")).toEqual([
    { kind: "image", level: "Error", line: 3, from: 8, text: "Image with no description", detail: "pier.png" },
    { kind: "image", level: "Error", line: 5, from: 55, text: "Image with no description", detail: "blank.png" },
  ]);
});

test("a heading that skips a level is a warning, a heading that steps back up is fine, and a Setext heading counts", () => {
  expect(issues("# Harbour\n\n### Boats\n\n# Prices\n\nHours\n-----\n\n#### Late\n")).toEqual([
    { kind: "heading", level: "Warning", line: 3, from: 11, text: "Skips from level 1 to level 3", detail: "Boats" },
    { kind: "heading", level: "Warning", line: 10, from: 45, text: "Skips from level 2 to level 4", detail: "Late" },
  ]);
  expect(issues("## Starts at two\n\n### Then three\n")).toEqual([]);
});
