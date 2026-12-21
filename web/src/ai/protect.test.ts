import { expect, test } from "vitest";
import { filledChanges, withoutProtected, maskProtected, onlyProtected, protectedChanges, protectedRanges, unmaskProtected, widenToPassages } from "./protect";

type Row = readonly [string, string, ReturnType<typeof protectedChanges>];

const rows: readonly Row[] = [
  // Numbers.
  ["420 dollars", "430 dollars", [{ kind: "number", before: "420", after: "430" }]],
  ["3.5 percent", "3.6 percent", [{ kind: "number", before: "3.5", after: "3.6" }]],
  ["1,200 users", "1,300 users", [{ kind: "number", before: "1,200", after: "1,300" }]],
  ["up 15%", "up 20%", [{ kind: "number", before: "15%", after: "20%" }]],
  ["took 3 days", "took some days", [{ kind: "number", before: "3", after: null }]],
  ["took days", "took 3 days", [{ kind: "number", before: "", after: "3" }]],
  ["420 dollars", "420 dollars exactly", []],
  ["1 2 3", "3 2 1", []],
  // Dates.
  ["on 2026-11-06", "on 2026-11-07", [{ kind: "date", before: "2026-11-06", after: "2026-11-07" }]],
  ["by 11/6/2026", "by 11/7/2026", [{ kind: "date", before: "11/6/2026", after: "11/7/2026" }]],
  ["on March 3", "on March 4", [{ kind: "date", before: "March 3", after: "March 4" }]],
  ["on Mar 3, 2026", "on Mar 3, 2027", [{ kind: "date", before: "Mar 3, 2026", after: "Mar 3, 2027" }]],
  ["on Friday", "on Monday", [{ kind: "date", before: "Friday", after: "Monday" }]],
  ["on friday", "on Friday", []],
  // URLs.
  ["see https://a.com/x", "see https://a.com/y", [{ kind: "url", before: "https://a.com/x", after: "https://a.com/y" }]],
  ["see http://a.com", "see the site", [{ kind: "url", before: "http://a.com", after: null }]],
  ["[a](https://a.com)", "[b](https://a.com)", []],
  // Inline code.
  ["run `make check`", "run `make test`", [{ kind: "code", before: "`make check`", after: "`make test`" }]],
  ["call `foo`", "call foo", [{ kind: "code", before: "`foo`", after: null }]],
  ["`a` and `b`", "`b` and `a`", []],
  // Names.
  ["ask Alice today", "ask Bob today", [{ kind: "name", before: "Alice", after: "Bob" }]],
  ["Alice", "Bob", [{ kind: "name", before: "Alice", after: "Bob" }]],
  ["for Acme Corp now", "for the firm now", [{ kind: "name", before: "Acme Corp", after: null }]],
  ["The plan", "A plan", []],
  ["This is it", "That is it", []],
  ["we leaves", "we leave", []],
  ["ok", "OK", []],
  // Requirements.
  ["you must sign", "you should sign", [{ kind: "requirement", before: "must", after: null }]],
  ["it shall run", "it will run", [{ kind: "requirement", before: "shall", after: null }]],
  ["a key is required", "a key helps", [{ kind: "requirement", before: "required", after: null }]],
  ["you should sign", "you must sign", [{ kind: "requirement", before: "", after: "must" }]],
  ["MUST run", "must run", []],
  // Nothing protected.
  ["teh note", "the note", []],
  ["a long sentence", "a short one", []],
];

for (const [before, after, changes] of rows) {
  test(`${JSON.stringify(before)} to ${JSON.stringify(after)}`, () => {
    expect(protectedChanges(before, after)).toEqual(changes);
  });
}

test("the table holds at least 30 pairs", () => {
  expect(rows.length).toBeGreaterThanOrEqual(30);
});

test("a number inside a date, a URL or inline code counts once, as that", () => {
  expect(protectedChanges("on 2026-11-06", "on 2026-11-06")).toEqual([]);
  expect(protectedChanges("`v2`", "`v3`").map(({ kind }) => kind)).toEqual(["code"]);
  expect(protectedChanges("https://a.com/2", "https://a.com/3").map(({ kind }) => kind)).toEqual(["url"]);
  expect(protectedChanges("2026-11-06", "2026-11-07").map(({ kind }) => kind)).toEqual(["date"]);
});

const open = "<!-- margin:protect -->";
const close = "<!-- /margin:protect -->";

test("a marked passage goes out as a placeholder, and nothing of it is sent", () => {
  const { text, passages } = maskProtected(`Before\n${open}\nSecret 42\n${close}\nAfter`);
  expect(text).toBe("Before\n⟦margin-protected-1⟧\nAfter");
  expect(passages).toEqual([`${open}\nSecret 42\n${close}`]);
});

test("two passages each get their own placeholder", () => {
  expect(maskProtected(`${open}a${close} and ${open}b${close}`).text).toBe("⟦margin-protected-1⟧ and ⟦margin-protected-2⟧");
});

test("a passage comes back byte for byte", () => {
  const original = `Before\n${open}\nSecret 42  \n\n${close}\nAfter`;
  const { text, passages } = maskProtected(original);
  expect(unmaskProtected(text, passages)).toBe(original);
});

test("ranges name each passage in the text", () => {
  const text = `ab${open}x${close}cd`;
  expect(protectedRanges(text)).toEqual([{ from: 2, to: text.length - 2 }]);
});

// M25-P1-1: a slice that starts inside a passage holds no marker, so looking at the slice alone sent the text.
const note = `before ${open}\nsecret line\n${close} after`;
const passageFrom = note.indexOf(open);
const passageTo = note.indexOf(close) + close.length;

for (const [name, from, to, widened] of [
  ["a range outside every passage", 0, 3, [0, 3]],
  ["a range inside a passage", note.indexOf("secret"), note.indexOf("secret") + 6, [passageFrom, passageTo]],
  ["a range that starts inside and ends after", note.indexOf("secret"), note.length, [passageFrom, note.length]],
  ["a range that starts before and ends inside", 0, note.indexOf("secret") + 3, [0, passageTo]],
  ["a range around the whole passage", 0, note.length, [0, note.length]],
] as const) {
  test(`${name} widens to whole passages`, () => {
    expect(widenToPassages(note, from, to)).toEqual({ from: widened[0], to: widened[1] });
  });
}

test("a range touching only a passage's edge stays as it is", () => {
  expect(widenToPassages(note, 0, passageFrom)).toEqual({ from: 0, to: passageFrom });
});

test("a widened slice masks, so none of the passage goes out", () => {
  const { from, to } = widenToPassages(note, note.indexOf("secret"), note.indexOf("secret") + 6);
  expect(maskProtected(note.slice(from, to)).text).toBe("⟦margin-protected-1⟧");
});

test("text that is only placeholders has nothing to send", () => {
  expect(onlyProtected("⟦margin-protected-1⟧")).toBe(true);
  expect(onlyProtected("  ⟦margin-protected-1⟧\n⟦margin-protected-2⟧ ")).toBe(true);
  expect(onlyProtected("word ⟦margin-protected-1⟧")).toBe(false);
  expect(onlyProtected("word")).toBe(false);
});

test("a mark with no end protects to the end of the text, since the user asked for it to stay", () => {
  expect(maskProtected("open <!-- margin:protect -->secret and more").text).toBe("open ⟦margin-protected-1⟧");
  expect(protectedRanges("a <!-- margin:protect -->b")).toEqual([{ from: 2, to: 26 }]);
});

test("text that goes along with a run has its marked passages taken out", () => {
  expect(withoutProtected("a <!-- margin:protect -->secret<!-- /margin:protect --> b <!-- margin:protect -->more")).toBe("a (protected) b (protected)");
});

// M18.6: a draft poured into a template. The template's own text is not an invention.
const roughNotes = "Ada ships on 2026-11-20 for $40.";
const planTemplate = "# Plan\n\n- Date: 2026-11-12\n- Owner: name\n";
const both = `${roughNotes}\n${planTemplate}`;

test("a draft that keeps the notes' details and the template's own flags nothing", () => {
  expect(filledChanges(roughNotes, "# Plan\n\n- Date: 2026-11-12\n- Owner: Ada\n\nShips on 2026-11-20 for $40.", both)).toEqual([]);
});

test("a draft is flagged for each detail of the notes it lost, and for one that is in neither the notes nor the template", () => {
  expect(filledChanges(roughNotes, "# Plan\n\n- Date: 2026-11-12\n\nShips for $45.", both)).toEqual([
    { kind: "date", before: "2026-11-20", after: null },
    { kind: "number", before: "40", after: null },
    { kind: "name", before: "Ada", after: null },
    { kind: "number", before: "", after: "45" },
  ]);
});

test("a new capitalized word in a draft is a heading or a sentence's start, not a name it made up", () => {
  expect(filledChanges("ada: api is slow", "## Problem\n\nThe api is slow, says ada.", "ada: api is slow\n## Problem\n")).toEqual([]);
});
