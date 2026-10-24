export interface TextCounts {
  words: number;
  characters: number;
  readingMinutes: number;
}

const wordsPerMinute = 200;
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function countText(text: string): TextCounts {
  let words = 0;
  for (const segment of wordSegmenter.segment(text)) if (segment.isWordLike) words += 1;
  let characters = 0;
  for (const _ of graphemeSegmenter.segment(text)) characters += 1;
  return { words, characters, readingMinutes: Math.ceil(words / wordsPerMinute) };
}
