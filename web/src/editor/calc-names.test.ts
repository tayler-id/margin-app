import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { calcNameSource } from "./calc-names";

const fence = (...lines: string[]) => ["```calc", ...lines, "```"].join("\n");

/** The labels the source offers with the caret where the text's `|` stands. */
function offered(marked: string): string[] {
  const caret = marked.indexOf("|");
  const state = EditorState.create({ doc: marked.replace("|", "") });
  const result = calcNameSource()(new CompletionContext(state, caret, false));
  return result?.options.map((option) => option.label) ?? [];
}

test("two letters of a name declared above, in a calc scope, offer it", () => {
  expect(offered(fence("monthly rent = $1,900", "rent = 5", "mo|"))).toEqual(["monthly rent"]);
  expect(offered(fence("monthly rent = $1,900", "monthly|"))).toEqual(["monthly rent"]);
});

test("one letter, a name declared below, a name forgotten at ---, and text outside a scope offer nothing", () => {
  expect(offered(fence("monthly rent = $1,900", "m|"))).toEqual([]);
  expect(offered(fence("mo|", "monthly rent = $1,900"))).toEqual([]);
  expect(offered(fence("monthly rent = $1,900", "---", "mo|"))).toEqual([]);
  expect(offered(`${fence("monthly rent = $1,900")}\nmo|`)).toEqual([]);
});

test("a calc: true note is one scope after its front matter", () => {
  expect(offered("---\ncalc: true\n---\nmonthly rent = 5\nmo|")).toEqual(["monthly rent"]);
});
