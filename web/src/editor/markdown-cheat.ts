/**
 * The Markdown Cheat Sheet's rows (2026-11-15): what to type, what it does, and a piece of the HTML
 * Margin's own renderer must make from it, which markdown-cheat.test.ts checks for every row, so the
 * sheet lists only what Margin reads in the All flavor.
 */
export interface MarkdownRow {
  readonly said: string;
  readonly gives: string;
  readonly makes: string;
  /** The command that does the same, whose key the sheet reads from the command table. */
  readonly command?: string;
}

export const markdownSections: readonly { readonly title: string; readonly rows: readonly MarkdownRow[] }[] = [
  {
    title: "Text",
    rows: [
      { said: "**bold**", gives: "Bold", makes: "<strong>bold</strong>", command: "editor.bold" },
      { said: "*italic*", gives: "Italic", makes: "<em>italic</em>", command: "editor.italic" },
      { said: "~~struck~~", gives: "Strikethrough", makes: "<del>struck</del>", command: "editor.strikethrough" },
      { said: "==marked==", gives: "Highlight", makes: "<mark>marked</mark>" },
      { said: "`code`", gives: "Inline code", makes: "<code>code</code>", command: "editor.inlineCode" },
      { said: "x^2^", gives: "Superscript", makes: "x<sup>2</sup>" },
    ],
  },
  {
    title: "Headings",
    rows: [
      { said: "# Title", gives: "Heading 1", makes: "<h1", command: "editor.heading1" },
      { said: "## Part", gives: "Heading 2", makes: "<h2", command: "editor.heading2" },
      { said: "### Section", gives: "Heading 3, down to ###### for 6", makes: "<h3", command: "editor.heading3" },
    ],
  },
  {
    title: "Lists and tasks",
    rows: [
      { said: "- item", gives: "Bullet list. Return continues it, Tab nests", makes: "<ul>", command: "editor.bulletList" },
      { said: "1. item", gives: "Numbered list", makes: "<ol>", command: "editor.numberedList" },
      { said: "- [ ] task", gives: "Open task", makes: 'type="checkbox"', command: "editor.taskItem" },
      { said: "- [x] done", gives: "Done task", makes: "checked" },
    ],
  },
  {
    title: "Links",
    rows: [
      { said: "[text](https://example.com)", gives: "Web link", makes: '<a href="https://example.com">text</a>', command: "editor.link" },
      { said: "[[Other note]]", gives: "Link to a note. Type [[ for the list", makes: "Other note</a>" },
      { said: "[[Other note|shown text]]", gives: "Link with other text", makes: "shown text</a>" },
      { said: "![[Other note]]", gives: "Embed a note in the preview", makes: "Other note" },
      { said: "![alt text](image.png)", gives: "Image", makes: '<img src="image.png" alt="alt text"' },
      { said: "#tag", gives: "Tag", makes: "tag" },
    ],
  },
  {
    title: "Blocks",
    rows: [
      { said: "> quoted", gives: "Quote", makes: "<blockquote>" },
      { said: "> [!note] Title", gives: "Callout box, also tip, warning and others", makes: "callout" },
      { said: "```js\ncode\n```", gives: "Code block in a language", makes: "<pre" },
      { said: "---", gives: "Rule, with a blank line above it", makes: "<hr" },
      { said: "Text[^1]\n\n[^1]: Note", gives: "Footnote", makes: "footnote" },
    ],
  },
  {
    title: "Tables",
    rows: [{ said: "| A | B |\n| --- | --- |\n| 1 | 2 |", gives: "Table. Tab moves between cells", makes: "<table>" }],
  },
  {
    title: "Math and diagrams",
    rows: [
      { said: "$E = mc^2$", gives: "Math in a line, drawn in the preview", makes: '<span class="math-inline">E = mc^2</span>' },
      { said: "```mermaid\ngraph TD\nA-->B\n```", gives: "Diagram in the preview", makes: "mermaid" },
    ],
  },
];
