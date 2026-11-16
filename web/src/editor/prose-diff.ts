// M24.54: a note against an older version, block by block and word by word, with a moved block or
// section shown as moved. git's --color-moved calls lines moved when a block of at least 20
// letters and digits left one place and arrived at another, per its docs read on 2026-11-14, and
// Margin keeps that floor for blocks of prose.

/** A block of a note: a paragraph, a heading, a list or a whole fenced block, with where it sits. */
export interface Block {
  text: string;
  from: number;
  to: number;
}

export interface Piece {
  kind: "same" | "added" | "removed";
  text: string;
}

export interface DiffRow {
  kind: "same" | "changed" | "added" | "removed" | "moved" | "movedAway";
  pieces: Piece[];
  /** For a moved group that starts at a heading, the heading's words. */
  section?: string;
  /** For a moved block and the place its group left, the group's number. */
  group?: number;
  /** Where the block starts in the newer text, for a row the newer text holds. */
  at?: number;
}

const heading = /^ {0,3}#{1,6}(?:\s|$)/;
const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;

/** The note's blocks: runs of lines between blank lines, each heading on its own, and a fenced block whole. */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let start = -1;
  let end = 0;
  let fence: string | null = null;
  const close = () => {
    if (start !== -1) blocks.push({ text: text.slice(start, end), from: start, to: end });
    start = -1;
  };
  let at = 0;
  for (const line of text.split("\n")) {
    const from = at;
    const to = at + line.length;
    at = to + 1;
    if (fence !== null) {
      end = to;
      if (new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`).test(line)) {
        fence = null;
        close();
      }
      continue;
    }
    if (line.trim() === "") {
      close();
      continue;
    }
    const opened = fenceOpen.exec(line);
    if (opened || heading.test(line)) close();
    if (start === -1) start = from;
    end = to;
    if (opened) fence = opened[1] ?? "```";
    else if (heading.test(line)) close();
  }
  close();
  return blocks;
}

const tokenPattern = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

/** The pieces in order, each run of changes as what went and then what came, with same pieces joined. */
function tidy(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  let removed = "";
  let added = "";
  const flush = () => {
    if (removed !== "") out.push({ kind: "removed", text: removed });
    if (added !== "") out.push({ kind: "added", text: added });
    removed = "";
    added = "";
  };
  for (const piece of pieces) {
    if (piece.kind === "removed") removed += piece.text;
    else if (piece.kind === "added") added += piece.text;
    else {
      flush();
      const last = out[out.length - 1];
      if (last?.kind === "same") last.text += piece.text;
      else out.push({ ...piece });
    }
  }
  flush();
  return out;
}

/**
 * The words two texts share and what went and came, from the longest run of tokens they share,
 * read from the start so a change ends at a word. A shared piece of white space alone between two
 * changes joins them.
 */
export function wordDiff(old: string, now: string): Piece[] {
  const a = old.match(tokenPattern) ?? [];
  const b = now.match(tokenPattern) ?? [];
  if (a.length * b.length > 4_000_000) return tidy([{ kind: "removed", text: old }, { kind: "added", text: now }]);
  const width = b.length + 1;
  const lengths = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] = a[i] === b[j] ? (lengths[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0);
    }
  }
  const raw: Piece[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      raw.push({ kind: "same", text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if (j < b.length && (i === a.length || (lengths[i * width + j + 1] ?? 0) >= (lengths[(i + 1) * width + j] ?? 0))) {
      raw.push({ kind: "added", text: b[j] ?? "" });
      j += 1;
    } else {
      raw.push({ kind: "removed", text: a[i] ?? "" });
      i += 1;
    }
  }
  const pieces = tidy(raw);
  const joined = pieces.flatMap((piece, at): Piece[] => {
    const lone = piece.kind === "same" && piece.text.trim() === "" && pieces[at - 1] !== undefined && pieces[at - 1]?.kind !== "same" && pieces[at + 1] !== undefined && pieces[at + 1]?.kind !== "same";
    return lone ? [{ kind: "removed", text: piece.text }, { kind: "added", text: piece.text }] : [piece];
  });
  return tidy(joined).filter((piece) => piece.text !== "");
}

const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** How alike two blocks' words are, as twice the words they share over all their words. */
function likeness(a: string, b: string): number {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const left = words(a);
  const right = words(b);
  if (left.length + right.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1);
  let shared = 0;
  for (const word of right) {
    const count = counts.get(word) ?? 0;
    if (count > 0) {
      shared += 1;
      counts.set(word, count - 1);
    }
  }
  return (2 * shared) / (left.length + right.length);
}

const sectionOf = (text: string) => (heading.test(text) ? text.replace(/^ {0,3}#{1,6}\s*/, "").replace(/\s#+\s*$/, "").trim() : undefined);

/**
 * The newer text's blocks against the older's, in the newer order, with each older block that
 * went or moved away where it was. Equal blocks pair first, then the rest by likeness of half or
 * more. The pairs in order with the most letters and digits stay in place, and the others moved,
 * in groups of blocks next to each other in both texts. A group under 20 letters and digits is
 * shown as removed and added.
 */
export function compareVersions(old: string, now: string): { rows: DiffRow[]; counts: { changed: number; added: number; removed: number; moved: number } } {
  const a = blocksOf(old);
  const b = blocksOf(now);
  const partnerOfB = new Array<number>(b.length).fill(-1);
  const takenA = new Set<number>();
  for (let j = 0; j < b.length; j += 1) {
    const i = a.findIndex((block, index) => !takenA.has(index) && block.text === b[j]?.text);
    if (i !== -1) {
      partnerOfB[j] = i;
      takenA.add(i);
    }
  }
  for (let j = 0; j < b.length; j += 1) {
    if (partnerOfB[j] !== -1) continue;
    let best = -1;
    let bestScore = 0.5;
    for (let i = 0; i < a.length; i += 1) {
      if (takenA.has(i)) continue;
      const score = likeness(a[i]?.text ?? "", b[j]?.text ?? "");
      if (score > bestScore || (score === bestScore && best !== -1 && Math.abs(i - j) < Math.abs(best - j)) || (score === bestScore && best === -1)) {
        best = i;
        bestScore = score;
      }
    }
    if (best !== -1) {
      partnerOfB[j] = best;
      takenA.add(best);
    }
  }
  const pairs = partnerOfB.flatMap((i, j) => (i === -1 ? [] : [{ i, j }]));
  const inPlace = new Set<number>();
  if (pairs.length <= 3_000) {
    const best = pairs.map(({ j }) => letters(b[j]?.text ?? "") + 1);
    const before = pairs.map(() => -1);
    for (let k = 0; k < pairs.length; k += 1) {
      for (let p = 0; p < k; p += 1) {
        const weight = letters(b[pairs[k]?.j ?? 0]?.text ?? "") + 1;
        if ((pairs[p]?.i ?? 0) < (pairs[k]?.i ?? 0) && (best[p] ?? 0) + weight > (best[k] ?? 0)) {
          best[k] = (best[p] ?? 0) + weight;
          before[k] = p;
        }
      }
    }
    let end = best.indexOf(Math.max(...best));
    while (end !== -1) {
      inPlace.add(pairs[end]?.j ?? -1);
      end = before[end] ?? -1;
    }
  } else for (const { j } of pairs) inPlace.add(j);
  const groupOfB = new Map<number, number>();
  const groups: { js: number[]; is: number[] }[] = [];
  for (const { i, j } of pairs) {
    if (inPlace.has(j)) continue;
    const last = groups[groups.length - 1];
    if (last && last.js[last.js.length - 1] === j - 1 && last.is[last.is.length - 1] === i - 1) {
      last.js.push(j);
      last.is.push(i);
    } else groups.push({ js: [j], is: [i] });
  }
  const movedGroups = groups.filter((group) => group.js.reduce((sum, j) => sum + letters(b[j]?.text ?? ""), 0) >= 20);
  for (const group of groups) {
    if (movedGroups.includes(group)) continue;
    for (const j of group.js) partnerOfB[j] = -1;
    for (const i of group.is) takenA.delete(i);
  }
  movedGroups.forEach((group, index) => {
    for (const j of group.js) groupOfB.set(j, index);
  });
  const groupOfA = new Map<number, number>();
  movedGroups.forEach((group, index) => {
    for (const i of group.is) groupOfA.set(i, index);
  });
  const sections = movedGroups.map((group) => sectionOf(b[group.js[0] ?? 0]?.text ?? ""));
  const withSection = (row: DiffRow, index: number): DiffRow => {
    const section = sections[index];
    return section === undefined ? { ...row, group: index } : { ...row, section, group: index };
  };
  const rowOfB = (j: number): DiffRow => {
    const block = b[j] ?? { text: "", from: 0, to: 0 };
    const i = partnerOfB[j] ?? -1;
    const group = groupOfB.get(j);
    if (i === -1) return { kind: "added", pieces: [{ kind: "added", text: block.text }], at: block.from };
    const pieces = a[i]?.text === block.text ? [{ kind: "same" as const, text: block.text }] : wordDiff(a[i]?.text ?? "", block.text);
    if (group !== undefined) return withSection({ kind: "moved", pieces, at: block.from }, group);
    return { kind: a[i]?.text === block.text ? "same" : "changed", pieces, at: block.from };
  };
  const rows: DiffRow[] = [];
  let nextA = 0;
  const flushA = (upTo: number) => {
    for (; nextA < upTo; nextA += 1) {
      if (inPlace.has(partnerOfB.indexOf(nextA))) continue;
      const group = groupOfA.get(nextA);
      if (group !== undefined) {
        if (movedGroups[group]?.is[0] === nextA) rows.push(withSection({ kind: "movedAway", pieces: [] }, group));
      } else if (!takenA.has(nextA)) rows.push({ kind: "removed", pieces: [{ kind: "removed", text: a[nextA]?.text ?? "" }] });
    }
  };
  let pending: DiffRow[] = [];
  for (let j = 0; j < b.length; j += 1) {
    const i = partnerOfB[j] ?? -1;
    if (i !== -1 && inPlace.has(j) && groupOfB.get(j) === undefined) {
      flushA(i);
      rows.push(...pending);
      pending = [];
      rows.push(rowOfB(j));
      nextA = Math.max(nextA, i + 1);
    } else pending.push(rowOfB(j));
  }
  flushA(a.length);
  rows.push(...pending);
  const counts = {
    changed: rows.filter((row) => row.kind === "changed").length,
    added: rows.filter((row) => row.kind === "added").length,
    removed: rows.filter((row) => row.kind === "removed").length,
    moved: movedGroups.length,
  };
  return { rows, counts };
}
