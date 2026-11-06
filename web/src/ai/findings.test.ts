import { describe, expect, test } from "vitest";
import { locate, readFindings } from "./findings";

const doc = "We ship in May.\nThe bridge is fast\nand safe.\n";
const finding = (quote: string, kind = "needsEvidence") => ({ kind, title: "Needs a number", quote, explanation: "Fast how?", sure: "high" });
const reply = (...findings: unknown[]) => JSON.stringify({ findings });

describe("readFindings", () => {
  test("a finding whose quote is in the note stays", () => {
    expect(readFindings(reply(finding("We ship in May")), doc)).toEqual({ kept: [finding("We ship in May")], dropped: 0 });
  });

  test("a finding whose quote is not in the note is dropped and counted", () => {
    expect(readFindings(reply(finding("We ship in June"), finding("We ship in May")), doc)).toEqual({ kept: [finding("We ship in May")], dropped: 1 });
  });

  test("a quote across a line break still counts", () => {
    expect(readFindings(reply(finding("bridge is fast and safe")), doc)?.kept).toHaveLength(1);
  });

  test("a kind Margin does not know is dropped", () => {
    expect(readFindings(reply(finding("We ship in May", "vibes")), doc)).toEqual({ kept: [], dropped: 1 });
  });

  test("an empty quote is dropped", () => {
    expect(readFindings(reply(finding("")), doc)).toEqual({ kept: [], dropped: 1 });
  });

  test("a finding missing a field is dropped", () => {
    expect(readFindings(reply({ kind: "duplicate", quote: "We ship in May" }), doc)).toEqual({ kept: [], dropped: 1 });
  });

  test("a finding with a field of the wrong type is dropped", () => {
    expect(readFindings(reply({ ...finding("We ship in May"), title: 5 }), doc)).toEqual({ kept: [], dropped: 1 });
  });

  test("no findings is a good reply", () => {
    expect(readFindings(reply(), doc)).toEqual({ kept: [], dropped: 0 });
  });

  test.each([["not json"], ['{"other": []}'], ["[]"], ["null"], ['{"findings": "none"}']])("%j did not parse", (text) => {
    expect(readFindings(text, doc)).toBeNull();
  });
});

describe("locate", () => {
  test("an exact quote sits where it is", () => {
    expect(locate(doc, "ship in")).toEqual({ from: 3, to: 10 });
  });

  test("a quote that crosses a line break covers the break", () => {
    expect(locate(doc, "fast and safe")).toEqual({ from: 30, to: 43 });
  });

  test("runs of space in the note count as one", () => {
    expect(locate("one   two\n\n\nthree", "one two three")).toEqual({ from: 0, to: 17 });
  });

  test("a quote that is gone is null", () => {
    expect(locate(doc, "nowhere")).toBeNull();
  });

  test("characters a pattern would read as special stay plain", () => {
    expect(locate("cost (in $) is 5+5", "(in $) is 5+5")).toEqual({ from: 5, to: 18 });
  });
});
