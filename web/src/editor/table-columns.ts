import { syntaxTree } from "@codemirror/language";
import { type EditorState, RangeSetBuilder, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, repositionTooltips, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

/** A drawn space after a cell's text, never part of the note. */
class Spacer extends WidgetType {
  constructor(readonly width: number) {
    super();
  }
  override eq(other: Spacer): boolean {
    return other.width === this.width;
  }
  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-table-spacer";
    span.style.width = `${this.width}px`;
    return span;
  }
  override ignoreEvent(): boolean {
    return false;
  }
}

/** The pipe that ends each of a row's cells, in order. A leading pipe ends none, and a last cell with no pipe after it has none. */
interface Row {
  ends: number[];
}

/** The positions of a delimiter row's pipes. The row is one node in the tree, and it holds only pipes, dashes, colons and spaces. */
function pipesOf(state: EditorState, from: number, to: number): number[] {
  const pipes: number[] = [];
  const text = state.sliceDoc(from, to);
  for (let i = 0; i < text.length; i += 1) if (text[i] === "|") pipes.push(from + i);
  return pipes;
}

function rowOf(state: EditorState, node: SyntaxNode): Row | null {
  const line = state.doc.lineAt(node.from);
  const pipes: number[] = [];
  if (node.name === "TableDelimiter") pipes.push(...pipesOf(state, line.from, line.to));
  else for (let child = node.firstChild; child; child = child.nextSibling) if (child.name === "TableDelimiter") pipes.push(child.from);
  if (pipes.length === 0) return null;
  const textStart = line.from + (/^\s*/.exec(line.text)?.[0].length ?? 0);
  return { ends: pipes[0] === textStart ? pipes.slice(1) : pipes };
}

/** Every table row on screen, grouped by table, in order. */
function tablesOnScreen(view: EditorView): Row[][] {
  const tables: Row[][] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "Table") return;
        if (seen.has(node.from)) return false;
        seen.add(node.from);
        const rows: Row[] = [];
        for (let child = node.node.firstChild; child; child = child.nextSibling) {
          if (child.name !== "TableHeader" && child.name !== "TableRow" && child.name !== "TableDelimiter") continue;
          const row = rowOf(view.state, child);
          if (row) rows.push(row);
        }
        tables.push(rows);
        return false;
      },
    });
  }
  return tables;
}

const refresh = StateEffect.define<null>();

/**
 * Lines a pipe table's columns up in the editor (M24.43). Each column is as wide as its widest
 * cell on screen, and a drawn space after each shorter cell's text fills it, so a column's pipes
 * sit at one place. The spaces are widgets, so the note's text never holds them.
 */
export const tableColumns = ViewPlugin.fromClass(
  class {
    spacers = new Map<number, number>();
    /** The spaces the view drew in its last update, which a measure takes off what it reads. */
    drawn = new Map<number, number>();
    decorations: DecorationSet = Decoration.none;
    constructor(readonly view: EditorView) {
      this.measure();
    }
    update(update: ViewUpdate): void {
      if (update.docChanged) {
        const moved = new Map<number, number>();
        for (const [pos, width] of this.spacers) moved.set(update.changes.mapPos(pos, 1), width);
        this.spacers = moved;
        this.decorations = this.build();
      }
      this.drawn = this.spacers;
      // An edit gives the tree a new object, so it is measured through the tree's check.
      if (update.viewportChanged || update.geometryChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.measure();
    }
    build(): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      for (const pos of [...this.spacers.keys()].sort((a, b) => a - b)) {
        const width = this.spacers.get(pos) ?? 0;
        if (width >= 0.25 && pos <= this.view.state.doc.length) builder.add(pos, pos, Decoration.widget({ widget: new Spacer(width), side: -1 }));
      }
      return builder.finish();
    }
    measure(): void {
      this.view.requestMeasure({
        key: this,
        read: (view) => {
          const next = new Map<number, number>();
          for (const rows of tablesOnScreen(view)) {
            // Where each cell's ending pipe sits now, which counts the spaces drawn before it.
            const lefts = rows.map((row) => row.ends.map((end) => view.coordsForChar(end)?.left ?? Number.NaN));
            if (lefts.some((row) => row.some(Number.isNaN))) continue;
            const offsets = rows.map(() => 0);
            const columns = Math.max(0, ...lefts.map((row) => row.length));
            for (let i = 0; i < columns; i += 1) {
              // Where the pipe would sit with no space of its own, after this pass's changes to the cells before it.
              const bare = rows.map((row, r) => {
                const left = lefts[r]?.[i];
                const end = row.ends[i];
                return left === undefined || end === undefined ? null : left + (offsets[r] ?? 0) - (this.drawn.get(end) ?? 0);
              });
              const target = Math.max(...bare.map((x) => x ?? Number.NEGATIVE_INFINITY));
              bare.forEach((x, r) => {
                const end = rows[r]?.ends[i];
                if (x === null || end === undefined) return;
                // WebKit gives a pipe's place in whole pixels, so a width in parts of one swung between two values on each measure.
                const width = Math.round(target - x);
                next.set(end, width);
                offsets[r] = (offsets[r] ?? 0) + width - (this.drawn.get(end) ?? 0);
              });
            }
          }
          return next;
        },
        write: (next, view) => {
          const same = next.size === this.spacers.size && [...next].every(([pos, width]) => Math.abs((this.spacers.get(pos) ?? -1) - width) < 0.25);
          if (same) return;
          this.spacers = next;
          this.decorations = this.build();
          // The drawn spaces move what sits after them, and no line's height changes, so a menu placed by the text, such as the paste menu, is told to place itself again.
          queueMicrotask(() => {
            view.dispatch({ effects: refresh.of(null) });
            repositionTooltips(view);
          });
        },
      });
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
