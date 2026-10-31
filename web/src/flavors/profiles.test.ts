import { expect, test } from "vitest";
import spec from "../../../docs/SPEC.md?raw";
import { extensions, profileNames, profiles, unbuilt } from "./profiles";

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

test("each extension not built yet names the box that builds it", () => {
  expect(unbuilt()).toEqual([
    "mmdTables M5.6",
    "footnotes M5.6",
    "frontMatter M5.6",
    "math M5.3",
    "mermaid M5.3",
    "codeHighlight M5.3",
    "githubAlerts M5.4",
    "callouts M5.4",
    "admonitions M5.4",
    "wikilinks M5.5",
    "tags M5.5",
    "comments M5.5",
    "highlight M5.6",
    "superscript M5.6",
    "subscript M5.6",
    "definitionLists M5.6",
    "abbreviations M5.6",
    "inserted M5.6",
    "emoji M5.6",
    "attributes M5.6",
    "headingAnchors M5.5",
    "toc M5.5",
    "criticMarkup M5.5",
  ]);
});
