import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { frontMatterPlace, removeProperty, setProperty, type TextEdit } from "./front-matter-writer";
import { propertiesOf, type PropertyValue } from "./properties";

const apply = (text: string, edit: TextEdit | null): string => (edit ? text.slice(0, edit.from) + edit.insert + text.slice(edit.to) : text);
const set = (text: string, key: string, value: PropertyValue) => apply(text, setProperty(text, key, value));
const remove = (text: string, key: string) => apply(text, removeProperty(text, key));

const odd = "---\n# lead comment\nstatus:   draft   # keep this\npriority: 3\ndone:\tfalse\n\"due date\": 2026-11-07\n---\nBody stays.\n";

describe("setting one property", () => {
  it("changes that value's bytes and nothing else, comments and odd spacing included", () => {
    expect(set(odd, "status", { text: "done" })).toBe("---\n# lead comment\nstatus:   done   # keep this\npriority: 3\ndone:\tfalse\n\"due date\": 2026-11-07\n---\nBody stays.\n");
    expect(set(odd, "priority", { number: 4.5 })).toBe(odd.replace("priority: 3", "priority: 4.5"));
    expect(set(odd, "done", { bool: true })).toBe(odd.replace("done:\tfalse", "done:\ttrue"));
    expect(set(odd, "due date", { date: "2026-12-01" })).toBe(odd.replace('"due date": 2026-11-07', '"due date": 2026-12-01'));
  });

  it("quotes text that YAML would read as something else", () => {
    for (const [value, written] of [
      ["a: b", '"a: b"'],
      ["true", '"true"'],
      ["42", '"42"'],
      ["#hash", '"#hash"'],
      ["two\nlines", '"two\\nlines"'],
      ["", '""'],
      [" padded", '" padded"'],
      ["- dash", '"- dash"'],
      ["see #3", '"see #3"'],
    ] as const) {
      expect(set(odd, "status", { text: value }), value).toBe(odd.replace("status:   draft", `status:   ${written}`));
    }
    expect(set(odd, "status", { text: "plain words" })).toBe(odd.replace("draft", "plain words"));
    // Quotes inside a plain value are plain YAML, and both readers read them back as written.
    expect(set(odd, "status", { text: 'say "hi"' })).toBe(odd.replace("draft", 'say "hi"'));
  });

  it("replaces a quoted value whole, leaving its comment", () => {
    const text = "---\ntitle: 'Old one' # note\n---\n";
    expect(set(text, "title", { text: "New" })).toBe("---\ntitle: New # note\n---\n");
  });

  it("keeps a list in the style it was written in", () => {
    const block = "---\nauthors:\n  - Ann\n  - Bo\nafter: 1\n---\n";
    expect(set(block, "authors", { list: [{ text: "Cy" }, { text: "Di, Jr" }] })).toBe('---\nauthors:\n  - Cy\n  - "Di, Jr"\nafter: 1\n---\n');
    const flow = "---\nsizes: [1, 2] # inline\n---\n";
    expect(set(flow, "sizes", { list: [{ number: 3 }, { text: "x]" }] })).toBe('---\nsizes: [3, "x]"] # inline\n---\n');
  });

  it("gives an empty value one space before it", () => {
    expect(set("---\nempty:\nnext: 1\n---\n", "empty", { text: "now" })).toBe("---\nempty: now\nnext: 1\n---\n");
  });

  it("adds a key the note lacks before the closing line", () => {
    expect(set(odd, "owner", { text: "Ann" })).toBe(odd.replace('"due date": 2026-11-07\n---', '"due date": 2026-11-07\nowner: Ann\n---'));
    expect(set(odd, "two words", { number: 1 })).toBe(odd.replace("\n---\nBody", '\n"two words": 1\n---\nBody'));
  });

  it("starts front matter in a note that has none", () => {
    expect(set("# Title\n", "status", { text: "draft" })).toBe("---\nstatus: draft\n---\n# Title\n");
  });

  it("keeps CRLF line ends", () => {
    const text = "---\r\nstatus: draft\r\n---\r\nBody\r\n";
    expect(set(text, "status", { text: "done" })).toBe("---\r\nstatus: done\r\n---\r\nBody\r\n");
    expect(set(text, "owner", { text: "Ann" })).toBe("---\r\nstatus: draft\r\nowner: Ann\r\n---\r\nBody\r\n");
  });

  // M28.F1: a value that runs onto more lines is one value, so it goes whole, and nothing of it stays behind.
  it("replaces a value that runs over several lines whole", () => {
    expect(set("---\ntags: [a,\n  b]\nnext: 1\n---\n", "tags", { list: [{ text: "job" }] })).toBe("---\ntags: [job]\nnext: 1\n---\n");
    expect(set('---\ntitle: "one\n  two"\nnext: 1\n---\n', "title", { text: "new" })).toBe("---\ntitle: new\nnext: 1\n---\n");
    expect(set("---\ndesc: one\n  two\nnext: 1\n---\n", "desc", { text: "new" })).toBe("---\ndesc: new\nnext: 1\n---\n");
  });

  it("finds a flow list's end by its brackets, so a comment after it stays", () => {
    expect(set("---\ntags: [a] # see [1]\n---\n", "tags", { list: [{ text: "b" }] })).toBe("---\ntags: [b] # see [1]\n---\n");
    expect(set("---\nx: [[a], 'b]', \"c]\"] # n\n---\n", "x", { number: 1 })).toBe("---\nx: 1 # n\n---\n");
    expect(set("---\nx: [it's, b] # n\n---\n", "x", { number: 1 })).toBe("---\nx: 1 # n\n---\n");
    expect(set("---\nm: {a: 1, b: '}'} # n\n---\n", "m", { text: "flat" })).toBe("---\nm: flat # n\n---\n");
  });

  it("leaves TOML front matter alone, and replaces a block value whole", () => {
    expect(setProperty("+++\nstatus = 'x'\n+++\n", "status", { text: "y" })).toBeNull();
    expect(setProperty("---\nkey: |\n  block\n---\n", "key", { text: "y" })).toEqual({ from: 9, to: 18, insert: "y" });
  });
});

describe("removing one property", () => {
  it("takes its lines, list items and all, and nothing else", () => {
    expect(remove(odd, "priority")).toBe(odd.replace("priority: 3\n", ""));
    expect(remove("---\nauthors:\n  - Ann\n  - Bo\nafter: 1\n---\n", "authors")).toBe("---\nafter: 1\n---\n");
    expect(removeProperty(odd, "absent")).toBeNull();
  });
});

describe("what the writer writes, the reader reads back", () => {
  const values: PropertyValue[] = [
    { text: "done" },
    { text: "a: b" },
    { text: "true" },
    { text: "42" },
    { text: "#hash" },
    { text: "two\nlines" },
    { text: 'say "hi"' },
    { text: " padded" },
    { text: "" },
    { number: -2.5 },
    { bool: false },
    { date: "2026-12-01" },
    { list: [{ text: "Ann" }, { text: "x, y]" }, { number: 3 }] },
    // YAML takes none of these bare, and a front matter that does not parse loses every key.
    { text: "control \u0001 byte" },
    { text: "carriage \r return" },
    { text: "delete \u007f byte" },
    { text: "c1 \u0090 byte" },
    { text: "tab\there" },
  ];
  it.each(values.map((value) => [JSON.stringify(value), value] as const))("%s", (_name, value) => {
    for (const note of [odd, "---\nauthors:\n  - Ann\n---\n", "No front matter.\n"]) {
      const key = note.startsWith("---\nauthors") ? "authors" : "status";
      expect(propertiesOf(set(note, key, value)).properties[key]).toEqual(value);
    }
  });
});


// AppTests/FrontMatterWriterTests.swift reads the same file, so native's writer and the page's write the same bytes (M28.9).
describe("the writer fixtures native shares", () => {
  const { cases } = JSON.parse(readFileSync(new URL("./writer-fixtures.json", import.meta.url), "utf8")) as { cases: { name: string; text: string; op: "set" | "remove"; key: string; value?: PropertyValue; expected: string | null }[] };

  it("has cases to write", () => {
    expect(cases.length).toBeGreaterThanOrEqual(60);
  });

  it.each(cases)("$name", ({ text, op, key, value, expected }) => {
    const edit = op === "set" && value ? setProperty(text, key, value) : removeProperty(text, key);
    expect(edit ? apply(text, edit) : null).toBe(expected);
  });
});

// The owner typed --- at the top of a note on 2026-11-15 and got a rule, since one --- is a rule until
// its closing line is there. Add Front Matter writes both lines and leaves the caret between them.
it("Add Front Matter writes a block at the top with the caret inside, or goes to the end of the block a note has", () => {
  expect(frontMatterPlace("")).toEqual({ edit: { from: 0, to: 0, insert: "---\n\n---\n" }, caret: 4 });
  expect(frontMatterPlace("# Pancakes\n")).toEqual({ edit: { from: 0, to: 0, insert: "---\n\n---\n\n" }, caret: 4 });
  expect(frontMatterPlace("# Pancakes\r\n")).toEqual({ edit: { from: 0, to: 0, insert: "---\r\n\r\n---\r\n\r\n" }, caret: 5 });
  expect(frontMatterPlace("---\ntags: [a]\n---\n# X\n")).toEqual({ edit: null, caret: 13 });
  expect(frontMatterPlace("---\n---\n# X\n")).toEqual({ edit: { from: 4, to: 4, insert: "\n" }, caret: 4 });
  expect(frontMatterPlace("+++\ntitle = \"X\"\n+++\n")).toEqual({ edit: null, caret: 4 });
});
