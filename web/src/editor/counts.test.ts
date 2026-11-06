import { describe, expect, test } from "vitest";
import { countInSlices, countText } from "./counts";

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

describe("countInSlices", () => {
  const whole = (text: string, size?: number, stale?: () => boolean) =>
    countInSlices(text.split("\n"), () => Promise.resolve(), stale ?? (() => false), size);

  test.each([
    ["an empty note", ""],
    ["one word", "word"],
    ["words across lines", "one two\nthree\n\nfour five six"],
    ["a trailing newline", "one\n"],
    ["an emoji with a joiner", "family 👩‍👩‍👧 here\nnext 👩‍👩‍👧"],
    ["accents and marks", "café cafe\u0301 naïve"],
    ["Chinese", "你好世界\n今天天气很好"],
  ])("gives countText's answer for %s, at any slice size", async (_, text) => {
    for (const size of [1, 2, 3, 7, 64, 65536]) expect(await whole(text, size)).toEqual(countText(text));
  });

  test("a long line with no break still splits, at a space", async () => {
    const text = "word ".repeat(1000).trimEnd();
    let pauses = 0;
    const result = await countInSlices([text], () => { pauses += 1; return Promise.resolve(); }, () => false, 100);
    expect(result).toEqual(countText(text));
    expect(pauses).toBeGreaterThan(30);
  });

  test("yields between slices, so a long note never holds the page", async () => {
    const lines = Array.from({ length: 100 }, () => "x".repeat(50));
    let pauses = 0;
    await countInSlices(lines, () => { pauses += 1; return Promise.resolve(); }, () => false, 500);
    expect(pauses).toBeGreaterThanOrEqual(10);
  });

  test("stops and answers null once the count is stale", async () => {
    let pauses = 0;
    const result = await countInSlices(["one", "two", "three"], () => { pauses += 1; return Promise.resolve(); }, () => pauses >= 1, 1);
    expect(result).toBeNull();
    expect(pauses).toBe(1);
  });
});
