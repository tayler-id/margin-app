import { expect, test } from "vitest";
import { acceptedText, acceptNote } from "./across-state";
import { filledValue, fillReview } from "./fill";

// M41.12: each row's reply becomes one hunk on its note's front matter line for the property.

const review = (base: string, reply: string, key = "summary") => fillReview("Pier.md", base, "d1", reply, key);
/** The note once its hunk is accepted, or why there is no hunk. */
function filled(base: string, reply: string, key = "summary"): string {
  const found = review(base, reply, key);
  return typeof found === "string" ? found : acceptedText(acceptNote(found));
}

test("one hunk on the property's line, with the value the reply gave", () => {
  const base = "---\nstatus: draft\nsummary: Old words\n---\nThe pier runs forty metres.\n";
  expect(review(base, "A pier forty metres long.\n")).toEqual({
    id: "Pier.md",
    base,
    digest: "d1",
    hunks: [{ id: 1, from: 27, to: 36, insert: "A pier forty metres long.", choice: "pending", flags: [] }],
  });
  expect(filled(base, "A pier forty metres long.\n")).toBe("---\nstatus: draft\nsummary: A pier forty metres long.\n---\nThe pier runs forty metres.\n");
});

test("a note without the property gains its line, and a note without front matter gains that too", () => {
  expect(filled("---\nstatus: draft\n---\nThe pier.\n", "A short pier.")).toBe("---\nstatus: draft\nsummary: A short pier.\n---\nThe pier.\n");
  expect(filled("The pier runs forty metres.\n", "A short pier.")).toBe("---\nsummary: A short pier.\n---\nThe pier runs forty metres.\n");
  expect(filled("---\r\nstatus: draft\r\n---\r\nThe pier.\r\n", "A short pier.")).toBe("---\r\nstatus: draft\r\nsummary: A short pier.\r\n---\r\nThe pier.\r\n");
});

test("the value is the reply's first line, without the key or quotes a model adds", () => {
  expect(filledValue("  A short pier.  \n\nIt runs forty metres.", "summary")).toBe("A short pier.");
  expect(filledValue("\n\nA short pier.", "summary")).toBe("A short pier.");
  expect(filledValue("summary: A short pier.", "summary")).toBe("A short pier.");
  expect(filledValue("Summary: A short pier.", "summary")).toBe("A short pier.");
  expect(filledValue('"A short pier."', "summary")).toBe("A short pier.");
  expect(filledValue("'A short pier.'", "summary")).toBe("A short pier.");
  expect(filledValue("`A short pier.`", "summary")).toBe("A short pier.");
  expect(filledValue("summary: \"A short pier.\"", "summary")).toBe("A short pier.");
  expect(filledValue("Status: A short pier.", "summary")).toBe("Status: A short pier.");
  expect(filledValue("   \n", "summary")).toBe("");
});

test("a value is written as the kind the note already holds, or as it reads", () => {
  expect(filled("---\nlength: 12\n---\n", "40", "length")).toBe("---\nlength: 40\n---\n");
  expect(filled("---\n---\n", "1905-06-01", "built")).toBe("---\nbuilt: 1905-06-01\n---\n");
  expect(filled("---\nplaces: [pier, harbour]\n---\n", "pier, lamps", "places")).toBe("---\nplaces: [pier, lamps]\n---\n");
  expect(filled("---\nplaces:\n  - pier\n  - harbour\n---\n", "[pier, lamps]", "places")).toBe("---\nplaces:\n  - pier\n  - lamps\n---\n");
  expect(filled("---\ntags: [pier]\n---\n", "pier, lamps", "tags")).toBe("---\ntags: [pier, lamps]\n---\n");
  expect(filled("---\nsummary: Old words\n---\n", "Pier: forty metres", "summary")).toBe('---\nsummary: "Pier: forty metres"\n---\n');
});

test("no hunk when the value is already there, and a reason when there can be none", () => {
  expect(review("---\nsummary: A short pier.\n---\nThe pier.\n", "A short pier.")).toEqual({ id: "Pier.md", base: "---\nsummary: A short pier.\n---\nThe pier.\n", digest: "d1", hunks: [] });
  expect(review("The pier.\n", "  \n")).toBe("No value came back.");
  expect(review('+++\nsummary = "Old"\n+++\nThe pier.\n', "A short pier.")).toBe("This note's front matter is TOML, which Fill Property leaves alone.");
  expect(review("The pier.\n", "⟦margin-protected-1⟧")).toBe("The reply held a protected passage, so it was left out.");
});
