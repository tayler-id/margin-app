import { expect, test } from "vitest";
import { parses } from "./check";

test.each([
  ["| a | b |\n| - | - |\n| 1 | 2 |\n", true],
  ["# Team\n\n| a | b |\n| - | - |\n| 1 | 2 |", true],
  ["| a | b |", false],
  ["a table", false],
  ["", false],
  ["| a | b |\n| - | - |\n\nThat is the table.", false],
  ["Here is the table.\n\n| a | b |\n| - | - |", false],
])("table %j is %s", async (reply, good) => {
  expect(await parses("table", reply)).toBe(good);
});

test.each([
  ["- [ ] one\n- [x] two\n", true],
  ["* [ ] one\n  - [ ] nested", true],
  ["- one", false],
  ["- [ ] one\nmore", false],
  ["- [ ] ", false],
  ["", false],
])("checklist %j is %s", async (reply, good) => {
  expect(await parses("checklist", reply)).toBe(good);
});

const mermaid = (ok: boolean) => async () => ({
  default: {
    parse: async (text: string) => {
      if (!ok) throw new Error(`bad ${text}`);
      return { text };
    },
  },
});

test("a fence Mermaid reads is good, and Mermaid gets only the inside", async () => {
  let seen = "";
  const load = async () => ({ default: { parse: async (text: string) => (seen = text) } });
  expect(await parses("mermaid", "```mermaid\ngraph TD\n  A --> B\n```\n", load)).toBe(true);
  expect(seen).toBe("graph TD\n  A --> B");
});

test("what Mermaid refuses is bad", async () => {
  expect(await parses("mermaid", "```mermaid\ngraph\n```", mermaid(false))).toBe(false);
});

test.each([["graph TD\n  A --> B"], ["```js\nlet a\n```"], ["Here it is:\n\n```mermaid\ngraph TD\n```"]])("%j is not a Mermaid fence", async (reply) => {
  expect(await parses("mermaid", reply, mermaid(true))).toBe(false);
});
