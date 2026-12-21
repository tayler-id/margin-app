// The first rows of Margin's fixture table, as M14.2 measures them, grouped into the examples they
// belong to so a variable declared on one line is there for the next.
import { calcTopics, type CalcExample } from "../../web/src/calc/fixtures.ts";

export const measured = 120;

export function firstExamples(count = measured): CalcExample[] {
  const out: CalcExample[] = [];
  let rows = 0;
  for (const topic of calcTopics) {
    for (const example of topic.examples) {
      if (rows >= count) return out;
      const lines = example.lines.slice(0, count - rows);
      out.push({ ...example, lines });
      rows += lines.length;
    }
  }
  return out;
}

/** A 500-line note made of the measured lines in order, repeated, as one sheet. */
export function longNote(lines = 500): string[] {
  const all = firstExamples().flatMap((example) => example.lines.map(([line]) => line));
  return Array.from({ length: lines }, (_, i) => all[i % all.length] as string);
}
