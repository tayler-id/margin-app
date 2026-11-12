/** A seeded generator (mulberry32), so a random run fails on the same table every time. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a field is built from: every character the escaping reads, a few it must leave alone, and a br tag in pieces. */
const pieces: readonly string[] = ["\\", "|", "`", "<", "br", ">", "<br>", "/", '"', ",", "\n", "\t", " ", "a", "é", "*"];

/**
 * Rows for the tests' random runs: one to four rows of two to four fields, each field up to six
 * pieces with no space at its edges, since a table's cell cannot hold one there.
 */
export function randomRows(next: () => number): string[][] {
  const pick = (count: number): number => Math.floor(next() * count);
  const field = (): string => Array.from({ length: pick(7) }, () => pieces[pick(pieces.length)] ?? "").join("").trim();
  const width = 2 + pick(3);
  return Array.from({ length: 1 + pick(4) }, () => Array.from({ length: width }, field));
}
