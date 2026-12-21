export const profileNames = ["commonmark", "github", "obsidian", "pandoc", "multimarkdown", "all"] as const;
export type ProfileName = (typeof profileNames)[number];

/** The extensions in the spec's matrix, in its order. */
export const extensionNames = [
  "core",
  "tables",
  "mmdTables",
  "strikethrough",
  "singleTildeStrikethrough",
  "taskLists",
  "autolinks",
  "rawHtml",
  "footnotes",
  "frontMatter",
  "math",
  "mermaid",
  "codeHighlight",
  "githubAlerts",
  "callouts",
  "admonitions",
  "wikilinks",
  "tags",
  "comments",
  "highlight",
  "superscript",
  "subscript",
  "definitionLists",
  "abbreviations",
  "inserted",
  "emoji",
  "attributes",
  "crossReferences",
  "conditional",
  "headingAnchors",
  "toc",
  "breaks",
  "typographer",
  "criticMarkup",
] as const;
export type ExtensionName = (typeof extensionNames)[number];

/** Which extensions each profile turns on, as the matrix in docs/SPEC.md marks them. */
export const profiles: Record<ProfileName, readonly ExtensionName[]> = {
  commonmark: ["core", "rawHtml", "codeHighlight"],
  github: [
    "core", "tables", "strikethrough", "singleTildeStrikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter",
    "math", "mermaid", "codeHighlight", "githubAlerts", "emoji", "headingAnchors",
  ],
  obsidian: [
    "core", "tables", "strikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter", "math", "mermaid",
    "codeHighlight", "callouts", "wikilinks", "tags", "comments", "highlight", "headingAnchors", "breaks",
  ],
  pandoc: [
    "core", "tables", "strikethrough", "taskLists", "rawHtml", "footnotes", "frontMatter", "math", "codeHighlight", "superscript",
    "subscript", "definitionLists", "attributes", "crossReferences", "conditional", "headingAnchors", "typographer",
  ],
  multimarkdown: [
    "core", "mmdTables", "strikethrough", "rawHtml", "footnotes", "frontMatter", "math", "codeHighlight", "highlight", "superscript",
    "subscript", "definitionLists", "abbreviations", "headingAnchors", "toc", "criticMarkup",
  ],
  all: [
    "core", "mmdTables", "strikethrough", "singleTildeStrikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter",
    "math", "mermaid", "codeHighlight", "githubAlerts", "callouts", "admonitions", "wikilinks", "tags", "comments", "highlight",
    "superscript", "definitionLists", "abbreviations", "inserted", "emoji", "attributes", "crossReferences", "conditional", "headingAnchors", "toc", "criticMarkup",
  ],
};
