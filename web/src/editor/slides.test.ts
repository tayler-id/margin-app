import { describe, expect, test } from "vitest";
import { headingDividerOf } from "../flavors/front-matter";
import { slideAt, slidesOf } from "./slides";

const texts = (text: string) => slidesOf(text, "all").map(({ from, to }) => text.slice(from, to));

describe("slidesOf", () => {
  test("each thematic break on a line of its own starts a slide", () => {
    expect(texts("# A\n\nOne\n\n---\n\n# B\n\nTwo\n\n***\n\nThree\n\n___\n\n- - -\n\nFour\n")).toEqual(["# A\n\nOne", "# B\n\nTwo", "Three", "Four"]);
  });

  test("the front matter's closing fence starts no slide", () => {
    expect(texts("---\ntitle: Harbour\n---\n# A\n\n---\n\nB\n")).toEqual(["# A", "B"]);
  });

  test("a fence inside code, a setext underline and a break inside a quote split nothing", () => {
    expect(texts("Title\n---\n\n```\n---\n```\n\n> ---\n> quoted\n")).toEqual(["Title\n---\n\n```\n---\n```\n\n> ---\n> quoted"]);
  });

  // A note that opens with --- and closes it lower down holds front matter, as the preview reads it.
  test("an empty slide is passed over, and a note without breaks is one slide", () => {
    expect(texts("A\n\n---\n\n   \n\n---\n\nB\n\n---\n")).toEqual(["A", "B"]);
    expect(texts("\n---\n\nA\n")).toEqual(["A"]);
    expect(texts("Just one\n")).toEqual(["Just one"]);
    expect(texts("---\ntitle: Empty\n---\n\n")).toEqual([]);
  });

  test("headingDivider also starts a slide before each heading at that level or above", () => {
    const note = "---\nheadingDivider: 2\n---\n# A\n\nx\n\n## B\n\ny\n\n### C\n\nz\n\nD\n=\n\nw\n";
    expect(texts(note)).toEqual(["# A\n\nx", "## B\n\ny\n\n### C\n\nz", "D\n=\n\nw"]);
  });

  test("a heading right after a break starts one slide, not two", () => {
    expect(texts("---\nheadingDivider: 1\n---\nIntro\n\n---\n\n# A\n\nx\n")).toEqual(["Intro", "# A\n\nx"]);
  });
});

describe("headingDividerOf", () => {
  test("a level from 1 to 6 in YAML or TOML, and nothing else", () => {
    expect(headingDividerOf("---\nheadingDivider: 2\n---\n")).toBe(2);
    expect(headingDividerOf("+++\nheadingDivider = 3\n+++\n")).toBe(3);
    expect(headingDividerOf("---\nheadingDivider: 7\n---\n")).toBeUndefined();
    expect(headingDividerOf("---\nheadingDivider: two\n---\n")).toBeUndefined();
    expect(headingDividerOf("# No front matter\n")).toBeUndefined();
  });
});

describe("slideAt", () => {
  const note = "# A\n\nOne\n\n---\n\n# B\n\nTwo\n";
  const slides = slidesOf(note, "all");

  test("the slide that holds the caret, and the next one for a caret on a break", () => {
    expect(slideAt(slides, note.indexOf("One"))).toBe(0);
    expect(slideAt(slides, note.indexOf("Two"))).toBe(1);
    expect(slideAt(slides, note.indexOf("---") + 1)).toBe(1);
    expect(slideAt(slides, note.length)).toBe(1);
  });
});
