---
title: Read the preview
section: Reading and sharing
order: 1
summary: Show the rendered note beside or instead of its source, with math, diagrams, numbered figures and slides.
---

# Read the preview

The preview shows the note as it reads when rendered, in the note's flavor. It updates as you type, and keeps its scroll position, images and diagrams in place while you do.

## Switch between the editor and the preview

| Keys | Mode |
| --- | --- |
| ⌘1 | Editor |
| ⌘2 | Editor and Preview, side by side |
| ⌘3 | Preview |

You can also click the Editor, Split and Preview buttons in the [editor header](window-tour.md#the-editor-header). In a panel narrower than 900 points, split mode puts the preview under the editor.

Switching modes keeps your caret, your selection, your [folded sections](outline-and-sections.md#fold-a-section) and your place in the note. If the editor had the keys when you left it, it has them again when it comes back.

## Scroll both panes together

In split mode, the editor and the preview scroll together, line for line. Scroll either one and the other follows.

The preview redraws as you type and leaves its scroll position, images and diagrams where they were.

## Click in the preview

- Click a [task's checkbox](lists-and-tasks.md#check-off-a-task) to check it off in the source. In a read-only note the checkboxes do nothing.
- Click a link to follow it, the same as ⌘-clicking it in the editor. See [Links and wikilinks](links.md#open-a-link).
- Click a `#heading` link to scroll the preview to that heading.

The preview never leaves the note. Links to other kinds of files, and addresses Margin does not open, do nothing.

## Jump from the preview to the source

Double-click a word in the preview. Margin puts the caret on that word in the source. In preview mode, the editor comes back to show it.

To go the other way, put the caret in a block, press ⇧⌘P and choose Show in preview. The preview scrolls to that block.

## Write math

Margin renders LaTeX math in every flavor except CommonMark.

- Inline math goes between single dollar signs, `$x^2$`, or in `\(` and `\)`.
- Displayed math goes between double dollar signs, `$$x^2$$`, in `\[` and `\]`, or in a ` ```math ` block.

A dollar sign that does not start math stays text, so `$5 and $10` reads as prices.

## Draw diagrams

Write a ` ```mermaid ` block to draw a Mermaid diagram in the GitHub, Obsidian and All flavors. Margin draws every diagram in greys. The slash menu has [diagram templates](slash-menu.md#insert-a-diagram-template) to start from.

A Mermaid block longer than 50,000 characters shows as code, with one line that says why. To save a diagram as an image file, see [Export, print and share](export.md#export-a-diagram).

## Use alerts and callouts

Write an alert or callout to set a passage apart:

- A GitHub alert, `> [!NOTE]`, in the GitHub and All flavors.
- An Obsidian callout, `> [!tip]- Title`, which can fold, in the Obsidian and All flavors.
- An admonition, `!!! note "Title"`, `??? note` or `:::note`, in the All flavor.

All three draw the same way, with a glyph and a word rather than a colored box, so they read the same in greyscale.

## Number figures, equations and tables

In the Pandoc and All flavors you can label a figure, an equation or a table, and refer to it by number.

| To number | Write |
| --- | --- |
| A figure | `{#fig:name}` after an image on its own line, as in `![alt](pier.png "The pier"){#fig:pier}` |
| An equation | `{#eq:name}` after the closing `$$` |
| A table | A caption line before or after the table, as in `Table: Sizes at the harbour {#tbl:sizes}` |

Then write `@fig:pier`, `@eq:name` or `@tbl:sizes` where you mention it. The preview shows the reference as a link that reads "Figure 1", "Equation 1" or "Table 1", and the caption starts with the number, such as "Figure 1: The pier". Figures, equations and tables each count from 1. A reference to a label that does not exist stays as you wrote it, so the slip shows.

Exports carry the same numbers.

## Read other Markdown extensions

Depending on the flavor, the preview also draws task lists, wikilinks, embeds, [tags](properties-and-bases.md#add-tags), `%%comments%%`, a `[TOC]` table of contents, footnotes, front matter, `==highlight==`, `^superscript^`, subscript, definition lists and abbreviations. See [Markdown flavors](flavors.md#what-each-flavor-reads) for which flavor reads what.

## Present a note as slides

1. Separate your slides with a line that holds only `---`, `***` or `___`.
2. Press ⇧⌘P and choose Start Presentation.

The slides fill the panel, starting at the slide that holds the caret. Each slide renders as the preview does, with its pictures and math, and shows its number in the corner.

| Keys | What they do |
| --- | --- |
| →, Space or Page Down | Next slide |
| ←, ⇧Space or Page Up | Previous slide |
| Home, End | First or last slide |
| Esc | Leave the presentation |

You can also click the close button at the panel's top right. The editor gets the keys back with its caret and scroll as they were. To start a slide at each heading too, add `headingDivider: 2` to the front matter, with the heading level you want from 1 to 6.

Front matter starts no slide, and Margin skips empty slides. A note with nothing to show says "This note has nothing to present."

## Good to know

- Margin strips scripts from ordinary HTML. [HTML blocks](html-blocks.md) marked `{=html}` run scripts inside their own [isolated frames](privacy.md#code-and-scripts-in-notes).
- The preview shows images from your notes folder. A path that climbs out of the notes folder does not load.
- The preview follows the system's [light or dark appearance](appearance.md).

## See also

- [Markdown flavors](flavors.md), for which flavor reads which extension
- [Export, print and share](export.md), to save or print what the preview shows
- [Math in notes](calc.md), to work out sums with an answer beside each line
- [Tabs, layouts and the reference note](tabs-and-layouts.md), to keep a rendered reference note beside your draft
