import { expect, test } from "vitest";
import { caretBeforeFocus } from "./first-click";

const block = (from: number, top: number) => ({ from, to: from + 50, top, bottom: top + 24 });
// The frame shows 24 to 96, so the lines at 200, 300 and 400 are whole and 100 and 500 are cut off.
const blocks = [block(100, 0), block(200, 24), block(300, 48), block(400, 72), block(500, 96)];
const away = block(0, -2000);

function view({ hasFocus = false, head = 0, anchor, lines = blocks }: { hasFocus?: boolean; head?: number; anchor?: number; lines?: typeof blocks } = {}) {
  const from = Math.min(anchor ?? head, head);
  const to = Math.max(anchor ?? head, head);
  return {
    hasFocus,
    documentTop: 0,
    scrollDOM: { getBoundingClientRect: () => ({ top: 24, bottom: 96 }) },
    state: { selection: { main: { head, anchor: anchor ?? head, from, to, empty: from === to } } },
    viewportLineBlocks: lines,
    lineBlockAt: (at: number) => blocks.find(({ from }) => from === at) ?? away,
    lineBlockAtHeight: (height: number) => blocks.find(({ top, bottom }) => top <= height && height < bottom) ?? away,
  } as unknown as Parameters<typeof caretBeforeFocus>[0];
}

const click = (clientY: number, extra: Partial<MouseEvent> = {}) => ({ button: 0, shiftKey: false, metaKey: false, altKey: false, ctrlKey: false, clientY, ...extra });

test("with the caret off screen, it goes to the last whole line in view", () => {
  expect(caretBeforeFocus(view(), click(30))).toBe(400);
});

test("it never goes to the clicked line", () => {
  expect(caretBeforeFocus(view(), click(80))).toBe(300);
});

// M13-P3-1: a press on a selection may start a drag of its text, which a caret moved first would end.
test("a press inside the selection leaves it, and a press outside it still brings the caret into view", () => {
  expect(caretBeforeFocus(view({ anchor: 300, head: 450 }), click(80))).toBeNull();
  expect(caretBeforeFocus(view({ anchor: 300, head: 450 }), click(30))).toBe(400);
});

test("a caret already in view stays", () => {
  expect(caretBeforeFocus(view({ head: 300 }), click(30))).toBeNull();
});

test("a focused editor has nothing to reveal", () => {
  expect(caretBeforeFocus(view({ hasFocus: true }), click(30))).toBeNull();
});

for (const extra of [{ shiftKey: true }, { metaKey: true }, { altKey: true }, { ctrlKey: true }, { button: 2 }]) {
  test(`a click with ${JSON.stringify(extra)} leaves the caret, which it uses`, () => {
    expect(caretBeforeFocus(view(), click(30, extra))).toBeNull();
  });
}

test("with no other whole line in view, the caret stays", () => {
  expect(caretBeforeFocus(view({ lines: [block(200, 24)] }), click(30))).toBeNull();
});
