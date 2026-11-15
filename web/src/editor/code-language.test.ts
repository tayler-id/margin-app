import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { fenceAt, languageRows, setLanguage } from "./code-language";
import { editorLanguage } from "./syntax";

const doc = "Intro.\n\n```ts title=a\nconst a = 1;\n```\n\n```\nplain\n```\n\nAfter.\n";
const state = EditorState.create({ doc, extensions: [editorLanguage("all")] });

test("the fence at the caret gives where its language sits, in the code, on either fence, and none outside", () => {
  const ts = { from: doc.indexOf("ts title"), to: doc.indexOf("ts title") + 2, language: "ts" };
  expect(fenceAt(state, doc.indexOf("const"))).toEqual(ts);
  expect(fenceAt(state, doc.indexOf("```ts") + 1)).toEqual(ts);
  // At the start of the fence's line, the left side is the blank line above, so the right side finds the block.
  expect(fenceAt(state, doc.indexOf("```ts"))).toEqual(ts);
  expect(fenceAt(state, doc.indexOf("```\n\n```") + 2)).toEqual(ts);
  const bare = doc.indexOf("```\nplain") + 3;
  expect(fenceAt(state, doc.indexOf("plain"))).toEqual({ from: bare, to: bare, language: "" });
  expect(fenceAt(state, doc.indexOf("Intro"))).toBeNull();
  expect(fenceAt(state, doc.indexOf("After"))).toBeNull();
});

test("a language goes in place of the old one, keeping what follows it, or after a fence that had none", () => {
  const set = (pos: number, name: string) => {
    const fence = fenceAt(state, pos);
    if (!fence) throw new Error("no fence");
    return state.update(setLanguage(fence, name)).state.doc.toString();
  };
  expect(set(doc.indexOf("const"), "typescript")).toBe(doc.replace("```ts title=a", "```typescript title=a"));
  expect(set(doc.indexOf("plain"), "python")).toBe(doc.replace("```\nplain", "```python\nplain"));
});

test("each language is a row by its fence name, with its full name below, in order", () => {
  expect(languageRows([{ id: "ts", name: "TypeScript" }, { id: "c", name: "C" }, { id: "python", name: "Python" }])).toEqual([
    { text: "c", detail: "C" },
    { text: "python", detail: "Python" },
    { text: "ts", detail: "TypeScript" },
  ]);
});
