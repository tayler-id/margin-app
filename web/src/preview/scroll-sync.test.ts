import { expect, test } from "vitest";
import { lineAt, offsetAt } from "./scroll-sync";

const anchors = [
  { line: 0, top: 0 },
  { line: 10, top: 100 },
  { line: 20, top: 400 },
];

test("an offset between two anchors maps to the line the same fraction of the way between them", () => {
  expect([lineAt(anchors, 50), lineAt(anchors, 250), lineAt(anchors, 100)]).toEqual([5, 15, 10]);
  expect([lineAt(anchors, -5), lineAt(anchors, 1000)]).toEqual([0, 20]);
});

test("a line maps back to the offset the same fraction of the way between its anchors", () => {
  expect([offsetAt(anchors, 5), offsetAt(anchors, 15), offsetAt(anchors, 30)]).toEqual([50, 250, 400]);
  expect([lineAt([], 10), offsetAt([], 10)]).toEqual([undefined, undefined]);
});
