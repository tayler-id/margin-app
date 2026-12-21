export interface DiffHunk {
  from: number;
  to: number;
  insert: string;
}

interface Edit {
  a: number;
  aEnd: number;
  b: number;
  bEnd: number;
}

/** Past this many cells the table costs more than the hunks are worth, so the middle is one hunk. */
const limit = 4_000_000;

const tokens = (text: string): string[] => text.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];

/** The edits between two runs of tokens, by longest common subsequence. */
function edits(a: readonly string[], b: readonly string[], start: number, aEnd: number, bEnd: number): Edit[] {
  const [rows, columns] = [aEnd - start, bEnd - start];
  if (rows * columns > limit) return [{ a: start, aEnd, b: start, bEnd }];
  const width = columns + 1;
  const table = new Uint16Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      const same = a[start + row] === b[start + column];
      table[row * width + column] = same ? (table[(row + 1) * width + column + 1] ?? 0) + 1 : Math.max(table[(row + 1) * width + column] ?? 0, table[row * width + column + 1] ?? 0);
    }
  }
  const found: Edit[] = [];
  const add = (row: number, column: number, rowEnd: number, columnEnd: number) => {
    const last = found.at(-1);
    if (last && last.aEnd === start + row && last.bEnd === start + column) {
      last.aEnd = start + rowEnd;
      last.bEnd = start + columnEnd;
    } else {
      found.push({ a: start + row, aEnd: start + rowEnd, b: start + column, bEnd: start + columnEnd });
    }
  };
  let [row, column] = [0, 0];
  while (row < rows || column < columns) {
    if (row < rows && column < columns && a[start + row] === b[start + column]) {
      row += 1;
      column += 1;
    } else if (column < columns && (row === rows || (table[row * width + column + 1] ?? 0) >= (table[(row + 1) * width + column] ?? 0))) {
      add(row, column, row, column + 1);
      column += 1;
    } else {
      add(row, column, row + 1, column);
      row += 1;
    }
  }
  return found;
}

/** Word-level changes from `base` to `proposed`, in offsets into `base`. Neighbors with only space between them are one hunk. */
export function diffHunks(base: string, proposed: string): DiffHunk[] {
  if (base === proposed) return [];
  const [a, b] = [tokens(base), tokens(proposed)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let [aEnd, bEnd] = [a.length, b.length];
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd -= 1;
    bEnd -= 1;
  }
  const merged: Edit[] = [];
  for (const edit of edits(a, b, start, aEnd, bEnd)) {
    const last = merged.at(-1);
    if (last && a.slice(last.aEnd, edit.a).every((token) => token.trim() === "")) {
      last.aEnd = edit.aEnd;
      last.bEnd = edit.bEnd;
    } else {
      merged.push({ ...edit });
    }
  }
  const offsets = [0];
  for (const token of a) offsets.push((offsets.at(-1) ?? 0) + token.length);
  return merged.map((edit) => ({ from: offsets[edit.a] ?? 0, to: offsets[edit.aEnd] ?? 0, insert: b.slice(edit.b, edit.bEnd).join("") }));
}
