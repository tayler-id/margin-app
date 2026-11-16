import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { insertImageLink } from "./insert-image";

// M24.58: Insert Image… puts the saved image's link in at the caret, as a paste does.

test("the link goes in at the caret, relative to the note's folder with its spaces encoded, and the caret goes after it", () => {
  const state = EditorState.create({ doc: "Pier at dusk.\n", selection: { anchor: 13 } });
  const next = state.update(insertImageLink(state, "Trip/Pier.md", "attachments/2026-11-14 10.30.00.jpg")).state;
  expect(next.doc.toString()).toBe("Pier at dusk.![](../attachments/2026-11-14%2010.30.00.jpg)\n");
  expect(next.selection.main.head).toBe(13 + "![](../attachments/2026-11-14%2010.30.00.jpg)".length);
});

test("a selection is replaced by the link, as a paste replaces it", () => {
  const state = EditorState.create({ doc: "old picture here", selection: { anchor: 4, head: 11 } });
  expect(state.update(insertImageLink(state, "Pier.md", "attachments/a.png")).state.doc.toString()).toBe("old ![](attachments/a.png) here");
});
