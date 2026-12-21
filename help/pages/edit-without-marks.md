---
title: Edit Without Marks
section: Writing
order: 10
summary: Keep Markdown marks hidden on the line you are typing, edit tables as a grid, and change blocks from a menu.
---

# Edit Without Marks

Margin normally [hides Markdown marks](editor.md#hide-markdown-marks) on every line except the caret's. Edit Without Marks hides them on the caret's line too, so you write formatted text without seeing asterisks or pound signs. The file still holds every mark, and any Markdown app reads it as before.

## Turn on Edit Without Marks

Edit Without Marks works on top of hidden marks. If Hide Markdown Syntax is off, press ⇧⌘M first.

- Press ⇧⌘P and choose Edit Without Marks.
- Or open [Settings](settings.md#editor) and turn on "Hide it on the caret's line too".

It is off at first. While hidden marks are off, the command is dimmed and the switch is grey.

## Move the caret over hidden marks

Each hidden mark counts as one step for the arrow keys, so you never have to press an arrow key through a run of asterisks.

- From the line above a heading, list item, task or quote, one press of ↓ lands on its text. Home goes to the start of the text, never before the marks.
- Delete at the start of the text removes the leading marks and turns the block into a plain line.
- Elsewhere, Delete and Forward Delete remove the visible character next to a hidden mark and leave the mark alone.
- At the end of bold or linked text, what you type goes inside it. Press → once more to step out.

The lines that hold find matches show their marks while the [find bar](find-and-replace.md#find-text-in-a-note) is open.

## Edit a table as a grid

With Edit Without Marks on, a table draws as a grid of cells with thin lines between them and a heavier header row. The caret goes only into cells.

- Press → at the end of a cell to go to the start of the next.
- Tab, ⇧Tab, Return and the table commands work as usual, so Tab past the last cell adds a row.
- A `|` you type goes into the cell as text.
- Delete at the start of a cell, and Forward Delete at its end, do nothing, so two cells never merge.
- Press ↑ from the header row or ↓ from the last row to leave the table.

See [Tables](tables.md) for the table commands.

## Work with an image line

A line that holds only an image shows the image and no Markdown, even with the caret on it. The whole line is one place for the caret, and the image under the caret sits on a light neutral fill.

- Press Delete or Forward Delete to remove the image's line, in one step of undo.
- Press Return to start a line under it.
- Double-click the image to edit its alt text and caption. See [Images and attachments](images.md#add-alt-text-and-a-caption).

## Change a block from the format bar

With Edit Without Marks on, the [format bar](formatting.md#use-the-format-bar) also appears when you select text with the keys, such as Shift and an arrow, or with Expand selection. It does not appear for Select All.

At the bar's left, a block menu names the block the caret is in: Text, Heading 1, Heading 2, Heading 3, Bullet list, Numbered list, Task, Quote or Code block. Choose another kind to change every block the selection touches, in one step of undo. A numbered list counts from 1.

With Edit Without Marks off, the format bar appears only after you select with the pointer.

## See also

- [Write and edit](editor.md), for hidden marks and the key that shows them
- [Tables](tables.md), for every table key and command
- [Themes and writing comfort](appearance.md), for Focus Mode, typewriter scrolling and line spacing
