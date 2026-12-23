import { evaluate } from "../src/calc/evaluate";
import rates from "../src/calc/rates.json";
import { emmetIn, emmetLanguage, emmetParts } from "../src/emmet/expand";
import { longestAbbrev, previewAbbrev } from "../src/schema/abbrev";
import { defaultSchemaConfig } from "../src/schema/config";
import { expandSnippet } from "../src/snippets/expand";

// A short abbreviation can multiply into a large page while the browser is handling a keystroke.
function fitsPreview(text: string): boolean {
  if (text.length > 200) return false;
  let repeats = 1;
  for (const [, count] of text.matchAll(/\*(\d+)/g)) {
    repeats *= Math.max(1, Number(count));
    if (repeats > 50) return false;
  }
  return !/lorem/i.test(text.replaceAll("\\", "")) || /^lorem\d{0,2}$/i.test(text);
}

export function expand(language: string, input: string): { text: string } | { error: string } {
  const text = input.trim();
  if (!text) return { error: "Type an abbreviation." };
  if (language === "sql") {
    if (text.length > longestAbbrev) return { error: "Use a shorter SQL abbreviation." };
    const result = previewAbbrev(text, defaultSchemaConfig);
    return "error" in result ? { error: result.error } : { text: result.lines.join("\n") };
  }

  const syntax = emmetLanguage(language);
  if (!syntax) return { error: "Choose SQL, HTML or CSS." };
  if (!fitsPreview(text)) return { error: "Try a smaller example in this preview." };
  const found = emmetIn(text, text.length, syntax);
  const parts = found?.from === 0 ? emmetParts(found.abbreviation, syntax) : null;
  if (!parts?.length) return { error: "Enter one complete Emmet abbreviation." };
  const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };
  return { text: expandSnippet(parts, values).text };
}

export function calculate(lines: readonly string[]): string[] {
  const answers = evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], { locale: "en_US", format: { notation: true }, rates });
  return answers.map((result) => (result.kind === "none" ? "" : result.shown));
}
