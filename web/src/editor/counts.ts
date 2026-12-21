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

/**
 * What countText says of these lines joined by newlines, a slice at a time, so a long note never
 * holds the page. Slices end before a space or a newline, where no word or character can split.
 * Null when `stale` turns true between slices.
 */
export async function countInSlices(
  lines: Iterable<string>,
  pause: () => Promise<void>,
  stale: () => boolean,
  size = 65536,
): Promise<TextCounts | null> {
  let words = 0;
  let characters = 0;
  const add = (text: string) => {
    const counted = countText(text);
    words += counted.words;
    characters += counted.characters;
  };
  let batch = "";
  let first = true;
  for (const line of lines) {
    batch += first ? line : `\n${line}`;
    first = false;
    while (batch.length >= size) {
      const edge = Math.max(batch.lastIndexOf(" ", size), batch.lastIndexOf("\n", size));
      const cut = edge > 0 ? edge : batch.length;
      add(batch.slice(0, cut));
      batch = batch.slice(cut);
      await pause();
      if (stale()) return null;
    }
  }
  add(batch);
  return { words, characters, readingMinutes: Math.ceil(words / wordsPerMinute) };
}
