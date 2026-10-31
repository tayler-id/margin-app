/** One example from a spec file in the CommonMark format. */
export interface SpecExample {
  number: number;
  section: string;
  /** The nearest heading of level 1 or 2, which groups a GFM extension with its subsections. */
  chapter: string;
  markdown: string;
  html: string;
}

const fence = "`".repeat(32);

const block = (lines: string[]) => lines.map((line) => `${line}\n`).join("").replaceAll("→", "\t");

/**
 * The examples in a CommonMark-format spec file: a fence of 32 backticks and "example", the
 * Markdown, a line holding only ".", the HTML, and a closing fence. "→" stands for a tab.
 * `section` is the nearest heading above the example, as the spec's own test runner reads it.
 */
export function parseSpecExamples(text: string): SpecExample[] {
  const examples: SpecExample[] = [];
  let section = "";
  let chapter = "";
  let part: "outside" | "markdown" | "html" = "outside";
  let markdown: string[] = [];
  let html: string[] = [];
  for (const line of text.split("\n")) {
    if (part === "outside") {
      if (line.startsWith(`${fence} example`)) {
        part = "markdown";
        markdown = [];
        html = [];
      } else {
        const heading = /^(#{1,6}) +(.*?)\s*$/.exec(line);
        if (heading) {
          section = heading[2] ?? "";
          if ((heading[1] ?? "").length <= 2) chapter = section;
        }
      }
    } else if (line === fence) {
      examples.push({ number: examples.length + 1, section, chapter, markdown: block(markdown), html: block(html) });
      part = "outside";
    } else if (part === "markdown" && line === ".") {
      part = "html";
    } else {
      (part === "markdown" ? markdown : html).push(line);
    }
  }
  return examples;
}
