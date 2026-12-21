import type { SpecExample } from "./spec-examples";

export interface SpecFailure {
  example: SpecExample;
  actual: string;
}

export interface SpecResult {
  total: number;
  passed: number;
  failures: SpecFailure[];
}

/**
 * Renders every example and compares the HTML byte for byte with the spec's. An example whose
 * HTML is <IGNORE> only has to render without throwing, as in cmark-gfm's spec_tests.py.
 */
export function runSpec(examples: SpecExample[], render: (markdown: string) => string): SpecResult {
  const failures: SpecFailure[] = [];
  for (const example of examples) {
    const actual = render(example.markdown);
    if (example.html.trim() === "<IGNORE>") continue;
    if (actual !== example.html) failures.push({ example, actual });
  }
  return { total: examples.length, passed: examples.length - failures.length, failures };
}

export function countsLine(name: string, result: SpecResult): string {
  return `${name}: ${result.passed} of ${result.total} examples pass`;
}
