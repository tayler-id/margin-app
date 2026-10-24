import { describe, expect, test } from "vitest";
import { countText } from "./counts";

describe("countText", () => {
  test("an empty note has nothing to read", () => {
    expect(countText("")).toEqual({ words: 0, characters: 0, readingMinutes: 0 });
  });

  test("punctuation and Markdown marks are characters but not words", () => {
    expect(countText("# Hello, **world**!")).toEqual({ words: 2, characters: 19, readingMinutes: 1 });
  });

  test("a family emoji and a decomposed accent each count as one character", () => {
    expect(countText("👩‍👩‍👧 café")).toEqual({ words: 1, characters: 6, readingMinutes: 1 });
  });

  test("reading time rounds up at 200 words a minute", () => {
    expect(countText("word ".repeat(400)).readingMinutes).toBe(2);
    expect(countText("word ".repeat(401)).readingMinutes).toBe(3);
  });
});
