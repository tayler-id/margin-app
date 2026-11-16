---
title: Write and edit
section: Writing
order: 1
summary: Type, select and move text in Margin's Markdown editor, and keep track of words and headings as you go.
---

# Write and edit

Margin's editor is a Markdown editor that behaves like a Mac text view. ⌘A, ⌘C, ⌘X, ⌘V, ⌘Z and ⇧⌘Z work as usual, and so do Option-arrow word moves, ⌃A and ⌃E, spell check, dictation, the emoji picker, Writing Tools and input methods for Chinese, Japanese and Korean. Margin highlights the Markdown as you type, in the note's [flavor](flavors.md).

## Hide Markdown marks

Margin hides Markdown marks on every line except the one with the caret. Bold text shows bold without its asterisks, a heading shows without its `#` marks, and a link shows only its text, underlined. Move the caret onto a line and its marks come back, so you can edit them.

With marks hidden:

- A bullet `-`, `*` or `+` draws as •.
- A task's `[ ]` or `[x]` draws as a checkbox you can click.
- A quote's `>` draws as a bar at the left of the line.
- A `---` line draws as a rule across the text.
- A [wikilink](links.md#link-to-another-note) shows its alias or its title, without the brackets.

[Code fences](code-blocks.md), front matter, [tables](tables.md), math, HTML and footnote marks always show.

To show every mark, dimmed, press ⇧⌘M, or turn off Hide Markdown syntax in [Settings](settings.md#editor). Press ⇧⌘M again to hide them. Hiding marks never changes the file, so saving, undo, find, copy and every [export](export.md) see the same Markdown.

When you click at the very end of a link, a code span or bold text, the caret lands outside its hidden marks, so what you type next is not part of it.

To keep marks hidden even on the caret's line, see [Edit Without Marks](edit-without-marks.md).

## Undo and redo

Press ⌘Z to undo and ⇧⌘Z to redo. Each note keeps its own undo history while Margin runs, so you can switch to another note, come back, and still undo. Margin keeps history for the 20 notes you opened most recently, up to 4 million characters in all.

## Select more or less

Press ⌃⇧⌘→ to expand the selection to the next larger piece that holds it: the word, then its sentence, then the syntax around it such as bold text, a list item, its list, or a table's cell, row and table, then the section under its heading, the sections above that, and the whole note. Press ⌃⇧⌘← to shrink it back, step by step, to where you started.

## Type in several places at once

⌘-click in the text to add another caret. What you type goes in at every caret. ⌘-click on a link still opens the link.

## Move a block

Press ⌃⇧⌘↑ or ⌃⇧⌘↓ to move the block at the caret past the block above or below it. A block is a paragraph, a code block, a table, a quote or a whole list. Inside a list, the block is the item and whatever is nested under it, and it stays in its list. On a heading, the block is the heading's whole [section](outline-and-sections.md#move-a-section).

The blank lines between blocks stay where they were, numbered lists keep their numbers in order, and each move is one step of undo.

## Drag a block

When you point at a block, a handle of six dots appears at its left.

1. Drag the handle. A line shows where the block will land.
2. Let go. The block moves there, and the caret goes with it.

Press Esc during the drag to cancel. The drag does not scroll the note, so use ⌃⇧⌘↑ and ⌃⇧⌘↓ to move a block farther.

To move a block without dragging, click the handle without moving the pointer. A menu offers Move Up and Move Down.

## Indent several lines

Select lines that span a line break and press Tab to indent each one by a tab, or ⇧Tab to take one level of indent off each. Lines with no text stay as they are. In a list, Tab and ⇧Tab move list items instead. See [Lists and tasks](lists-and-tasks.md#nest-and-unnest-items).

Outside a list, Tab at the caret types a tab and ⇧Tab does nothing, so neither key moves you out of the editor.

## Tidy a note

Press ⇧⌘P and choose Format document. It removes:

- Spaces and tabs at the ends of lines.
- More than one blank line in a row.
- Blank lines before the first line, and extra newlines at the end.

It adds a final newline if the note has none. A line break made with two spaces keeps exactly two. Code, math, HTML, comments, front matter, tables and list numbers stay as written. One ⌘Z undoes the whole tidy.

Margin never runs Format document on its own. Opening, switching modes and saving leave a note exactly as you wrote it.

## See where lines break

A line that ends in a hard line break shows ↵ after its text. Point at the mark to see what makes the break, such as two spaces, and what happens without it.

To list every break in the note, press ⇧⌘P and choose Line breaks. The list shows three groups: hard breaks, lines the [preview](preview.md) joins into one paragraph, and lines that end in spaces that make no break. Choose a row to go to it. The last line says what one Return does in the note's flavor. Choose Line breaks again to close the list.

## Count words

The [footer](window-tour.md#the-footer) shows the note's word count, character count and reading time. Select text to count only the selection, under a Selection label. The counts update when you pause typing.

## Follow the heading path

The left end of the footer shows the headings the caret sits under, outermost first, joined by ›. Click a heading to go to it. The path is empty above the first heading and in preview mode.

## Change the text size

| Keys | What they do |
| --- | --- |
| ⌘+ or ⌘= | Make text one point bigger |
| ⌘- | Make text one point smaller |
| ⌘0 | Reset text to 15 points |

The size runs from 10 to 32 points, applies to the editor and the preview, and stays the same next time you open Margin.

## Type in any language

Margin works with the macOS input methods for Chinese, Japanese and Korean, with the emoji picker, with dictation and with Writing Tools. Emoji and letters written with combining marks save exactly as you typed them, with the same Unicode form. For Hebrew, Arabic and other right-to-left scripts, see [Themes and writing comfort](appearance.md#write-text-that-runs-right-to-left).

## Check spelling

Margin checks spelling as you type. To turn it off, open Settings and turn off Spell check.

## Type emoji by name

Type `:` and two letters in ordinary text to see a list of emoji whose names match, such as `:ta` for `:tada:`. Each row shows the emoji and its name. Press Return or Tab to put one in. In the GitHub and All flavors Margin writes the shortcode, which those flavors draw as an emoji. In the others it writes the emoji itself. Press Esc to close the list and keep what you typed.

The list does not open after a digit, inside a word, or in code, front matter or math, so `10:30` stays as typed.

## Start in an empty note

An empty note shows "Start writing, or type / to insert a block". Type `/` at the start of a line to open the [slash menu](slash-menu.md).

## See also

- [Format text](formatting.md), for the formatting keys, the format bar and paste
- [Find and replace](find-and-replace.md), to find and replace text in a note
- [Keyboard shortcuts](keyboard-shortcuts.md), for every editing key, and how to change one
