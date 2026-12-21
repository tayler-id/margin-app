// @vitest-environment happy-dom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test, vi } from "vitest";
import type { WebToNative } from "../bridge/protocol";
import { proposal } from "./proposal";
import { connectAI, openAIMenu, runAI } from "./run";

let view: EditorView;
afterEach(() => view.destroy());

function host() {
  const posted: WebToNative[] = [];
  let menus = 0;
  connectAI({
    post: (message) => posted.push(message),
    prepare: () => Promise.resolve({ context: [] }),
    openMenu: () => (menus += 1),
    ask: () => {},
    notes: () => Promise.resolve([]),
    askRead: () => Promise.resolve({ passages: [], context: [] }),
    dependsRead: () => Promise.resolve([]),
    showNote: () => {},
    openNote: () => "",
    templates: () => [],
    readAcross: () => Promise.resolve({ notes: [], context: [] }),
    applyAcross: () => Promise.resolve({ applied: [], held: [] }),
    undoAcross: () => Promise.resolve({ applied: [], held: [] }),
    focus: () => {},
  });
  return { posted, menus: () => menus };
}

function open(readOnly: boolean): void {
  view = new EditorView({ state: EditorState.create({ doc: "one two", extensions: [proposal, EditorState.readOnly.of(readOnly)] }), parent: document.body });
}

// A key the user bound to an AI command reaches runAI with no list in between.
test("a read-only note runs nothing and opens no list, whatever key asked", () => {
  const { posted, menus } = host();
  open(true);
  runAI(view, "ai.rewrite");
  openAIMenu(view);
  expect(posted).toEqual([]);
  expect(menus()).toBe(0);
});

test("a note that can change runs", async () => {
  const { posted } = host();
  open(false);
  runAI(view, "ai.rewrite");
  await vi.waitFor(() => expect(posted.map(({ type }) => type)).toEqual(["aiRun"]));
});
