import { expect, test } from "vitest";
import spec from "../../../docs/SPEC.md?raw";
import { mixedNote } from "../../e2e/corpus";
import gfmSpec from "../../spec/cmark-gfm-extensions-0.29.0.gfm.13.txt?raw";
import commonmarkSpec from "../../spec/commonmark-0.31.2.txt?raw";
import { createMarkdown, extensions, profileNames, profiles, unbuilt } from "./profiles";
import { parseSpecExamples } from "./spec-examples";

/** The extension matrix in docs/SPEC.md: each row's syntax, source and the profiles marked yes, by label. */
function specMatrix(): Record<string, [string, string, string[]]> {
  const section = spec.split("### Extension matrix")[1]?.split("\n### ")[0];
  if (!section) throw new Error("docs/SPEC.md has no Extension matrix section");
  const rows = section.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| ---") && !line.startsWith("| Extension |"));
  if (rows.length === 0) throw new Error("the Extension matrix has no rows");
  return Object.fromEntries(
    rows.map((row) => {
      const cells = row.replaceAll("\\|", "\u0000").split("|").slice(1, -1).map((cell) => cell.trim().replaceAll("\u0000", "|"));
      return [cells[0] ?? "", [cells[1] ?? "", cells[2] ?? "", profileNames.filter((_, i) => cells[3 + i] === "yes")]];
    }),
  );
}

test("profiles.ts holds the spec's matrix row for row: syntax, source and the profiles each extension is on in", () => {
  const fromCode = Object.fromEntries(
    Object.entries(extensions).map(([name, info]) => [info.label, [info.syntax, info.source, profileNames.filter((p) => profiles[p].includes(name as keyof typeof extensions))]]),
  );
  expect(fromCode).toEqual(specMatrix());
});

test("every extension in the matrix is built", () => {
  expect(unbuilt()).toEqual([]);
});

/** Each blank-line-separated chunk of a fixture on its own, since the prechecks look at the whole note and one `{` anywhere turns the attributes rule on. */
const chunks = (text: string): string[] => text.split(/\n{2,}/).map((chunk) => `${chunk}\n`);

// A paragraph that critic markup opens holds no `{` in any text token, so only the
// paragraph-start check keeps markdown-it-attrs on for these.
const attributeEdges = ["| a |\n|---|\n| b |\n\n{++a++}\n", "- a\n- b\n\n{==x==}\n", "*** {>>c<<}\n"];

test("the table and attribute shortcuts render every spec example and fixture exactly as the plugins alone do, under every profile", () => {
  const files = import.meta.glob<string>("../../fixtures/flavors/**/*.md", { query: "?raw", import: "default", eager: true });
  const sources = [...parseSpecExamples(commonmarkSpec).map((e) => e.markdown), ...parseSpecExamples(gfmSpec).map((e) => e.markdown), ...Object.values(files), ...Object.values(files).flatMap(chunks), mixedNote(400), ...attributeEdges];
  const differences: string[] = [];
  for (const profile of profileNames) {
    const fast = createMarkdown(profile);
    const plain = createMarkdown(profile, { prechecks: false });
    for (const source of sources) if (fast.render(source) !== plain.render(source)) differences.push(`${profile}: ${JSON.stringify(source.slice(0, 80))}`);
  }
  expect(sources.length).toBeGreaterThan(700);
  expect(differences).toEqual([]);
});
