---
title: Markdown flavors
section: Reading and sharing
order: 2
summary: Choose which Markdown flavor Margin reads a note in, and see what another flavor would read differently.
---

# Markdown flavors

A flavor is the set of Markdown extensions Margin reads in a note. The editor's highlighting and the [preview](preview.md) always use the same flavor, so what you see while typing matches what renders. Margin reads six flavors: CommonMark, GitHub, Obsidian, Pandoc, MultiMarkdown and All. All is the default.

## Set the default flavor

1. Press ⌘, to open [Settings](settings.md#editor).
2. Under Editor, choose a Default Markdown flavor.

Every note without a flavor of its own uses it.

## Set a note's flavor

Add a `flavor` property to the note's [front matter](properties-and-bases.md#edit-a-notes-properties):

```yaml
---
flavor: github
---
```

The values are `commonmark`, `github`, `obsidian`, `pandoc`, `multimarkdown` and `all`. The preview and highlighting switch as soon as you type it.

## What each flavor reads

Every flavor reads CommonMark 0.31.2: headings, lists, code, links and HTML blocks. Every flavor also highlights [fenced code](code-blocks.md) by its language, and shows raw HTML after removing anything unsafe.

| Extension | Syntax | CommonMark | GitHub | Obsidian | Pandoc | MultiMarkdown | All |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [Tables](tables.md) | pipe tables | | yes | yes | yes | | |
| Tables with merged cells and captions | MultiMarkdown tables | | | | | yes | yes |
| Strikethrough | `~~x~~` | | yes | yes | yes | yes | yes |
| Single-tilde strikethrough | `~x~` | | yes | | | | yes |
| Task lists | `- [ ]`, `- [x]` | | yes | yes | yes | | yes |
| Bare web addresses as links | `www.` and URLs, emails | | yes | yes | | | yes |
| Footnotes | `[^1]`, inline `^[x]` | | yes | yes | yes | yes | yes |
| Front matter | YAML `---`, TOML `+++` | | yes | yes | yes | yes | yes |
| Math | `$x$`, `$$x$$`, `\(x\)`, `\[x\]`, ` ```math ` | | yes | yes | yes | yes | yes |
| Mermaid diagrams | ` ```mermaid ` | | yes | yes | | | yes |
| GitHub alerts | `> [!NOTE]` | | yes | | | | yes |
| Callouts, foldable | `> [!tip]- Title` | | | yes | | | yes |
| Admonitions | `!!! note "Title"`, `??? note`, `:::note` | | | | | | yes |
| [Wikilinks and embeds](links.md) | `[[Note]]`, `[[Note\|alias]]`, `[[Note#Heading]]`, `![[image.png]]` | | | yes | | | yes |
| Tags | `#tag` | | | yes | | | yes |
| Comments | `%%hidden%%` | | | yes | | | yes |
| Highlight | `==x==` | | | yes | | yes | yes |
| Superscript | `^x^` | | | | yes | yes | yes |
| Subscript | `~x~` | | | | yes | yes | |
| Definition lists | `Term` then `: Definition` | | | | yes | yes | yes |
| Abbreviations | `*[HTML]: Hyper Text` | | | | | yes | yes |
| Inserted text | `++x++` | | | | | | yes |
| Emoji shortcodes | `:tada:` | | yes | | | | yes |
| Attributes | `{#id .class}` | | | | yes | | yes |
| Cross-references | `{#fig:id}`, `{#eq:id}`, `{#tbl:id}`, `@fig:id` | | | | yes | | yes |
| Heading anchors | automatic ids | | yes | yes | yes | yes | yes |
| [Table of contents](outline-and-sections.md#add-a-table-of-contents) | `[TOC]`, `[[_TOC_]]`, `{{TOC}}` | | | | | yes | yes |
| A single Return is a line break | | | | yes | | | |
| Smart quotes and dashes | | | | | yes | | |
| CriticMarkup | `{++ ++}`, `{-- --}`, `{~~ ~> ~~}`, `{== ==}`, `{>> <<}` | | | | | yes | yes |
| [Sections for one export format](export.md#keep-a-section-out-of-one-format) | `::: {.content-visible when-format="pdf"}` | | | | yes | | yes |

Attributes read only an id, a class, a width and a height.

## When flavors disagree

- `~x~` is strikethrough in GitHub and subscript in Pandoc and MultiMarkdown. All follows GitHub. Choose Pandoc or MultiMarkdown for subscript.
- `> [!type]` is a GitHub alert in GitHub and an Obsidian callout in Obsidian and All. Callouts take GitHub's five alert types too, so a GitHub note reads the same in All.
- A single Return makes a line break only in Obsidian.
- Smart quotes and dashes are on only in Pandoc, because they rewrite the quotes and dashes you typed.
- A `$$` block or a `%%` comment that never closes runs to the end of its container, the way an unclosed code fence does.
- A `---` at the top of a note with no closing line is a horizontal rule, not front matter.

## Compare flavors

To see what another flavor would read differently in the open note:

1. Press ⇧⌘P and choose Compare flavors.
2. The list shows each flavor the note is not read in, with how many places would render differently and the line of the first.
3. Choose a row to see which extensions cause the differences, each with a count and its first line.
4. Press Return to go to the first place, or press ⌘↩ to use that flavor for this note.

Use for this note sets `flavor:` in the note's front matter, and adds front matter if the note has none, in one step of undo. It is not offered for CommonMark, which shows front matter as text, for a note with TOML front matter, or for a read-only note. The list's last line names the flavor the note is read in now.

Margin does not compare a note over 100,000 characters.

## What Margin does not render

These show as plain code or text:

- Pandoc citations.
- MDX's JSX. The Markdown around it still renders.
- R Markdown and Quarto code, which Margin does not run.
- PlantUML and Graphviz diagrams, which need tools Margin does not include.

## See also

- [Read the preview](preview.md), for how math, diagrams, callouts and cross-references draw
- [Write and edit](editor.md), for highlighting and hidden marks as you type
- [Export, print and share](export.md), to export a note as HTML, PDF or Markdown
