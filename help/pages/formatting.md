---
title: Format text
section: Writing
order: 2
summary: Apply bold, headings, lists and links with keys or the format bar, and choose how pasted text arrives.
---

# Format text

Margin writes formatting as [Markdown marks](editor.md#hide-markdown-marks), so `**bold**` is what lands in the file. Use the keys or the format bar to add marks, and the same keys again to take them off.

In Margin 0.1.6 and later, press ⇧⌘P and choose Markdown Cheat Sheet for every mark Margin reads, with the key that writes each one and a filter.

## Use the formatting keys

| Keys | Command |
| --- | --- |
| ⌘B | Bold |
| ⌘I | Italic |
| ⇧⌘X | Strikethrough |
| ⇧⌘C | Inline code |
| ⌘K | Link |
| ⌥⌘1 to ⌥⌘6 | Heading 1 to Heading 6 |
| ⌥⌘0 | Paragraph |
| ⇧⌘8 | Bullet list |
| ⇧⌘7 | Numbered list |
| ⇧⌘T | Task item |
| ⇧⌘L | Toggle the checkbox |
| ⇧⌘K | Fenced code block |

A key wraps the selection in marks, or puts the marks in at the caret. Press it on text that already has the marks to take them off. Spaces at the edges of a selection stay outside the marks.

The heading, list and task keys act on every line you select, and skip lines inside a [code block](code-blocks.md). A list key takes the list off when every selected line already has it. ⇧⌘K inside a fenced block takes the fences off.

## Use the format bar

When you select text in ordinary prose by dragging or double-clicking, the format bar appears above it. It holds Bold, Italic, Strikethrough, Code and Link, and an AI button when [AI](ai.md#run-an-ai-command) is on. A button looks pressed when the whole selection already has that format. Rest the pointer on a button to see its name and keys, such as "Bold ⌘B".

Each button runs the same command as its key, so one ⌘Z undoes it. The bar hides when you press a key, press Esc, scroll or click elsewhere. It does not appear over code, math or front matter, or for a selection made with the keys, unless [Edit Without Marks](edit-without-marks.md#change-a-block-from-the-format-bar) is on.

## Arrange the format bar

1. Press ⌘, and open the [Menus pane](settings.md#menus).
2. In the list of format bar buttons, select the checkbox of each button you want to show. Bold, Italic, Strikethrough, Code and Link show at first. Headings 1 to 6, Paragraph, Bullet list, Numbered list, Task item and Fenced code block are there to add.
3. Use Move Up and Move Down to change the order.

Click Restore Defaults to go back to the first five buttons. The bar shows each added button as a short glyph, such as H2, ¶, •, 1., ☐ or { }.

## Turn a heading back into text

Put the caret at the start of a heading's text and press Delete. Margin removes the heading's marks, so `## Title ##` becomes `Title`, in one step of undo. Delete works the same way at the start of a list item or a quote line.

## Paste formatted text

When you paste rich text from a web page or another app, Margin turns it into Markdown. A small menu then appears under the caret with three choices:

- Keep Formatting, the full conversion.
- Clean Markdown, which keeps headings, lists, task boxes, quotes, code, tables and links, and drops emphasis, strikethrough and images.
- Plain Text, the clipboard's own text.

Choose one to replace the paste with that version. The menu stays until your next edit or Esc, and one ⌘Z takes you back to the note before the paste.

A few kinds of paste get special handling:

- Markdown copied as plain text pastes as written, marks and all. So does Markdown that a page sets in plain paragraphs.
- A code block copied from a chat or a developer tool pastes as one fenced block with its language, without the copy button's text.
- Cells copied from Numbers or Excel paste as a table. See [Tables](tables.md#paste-cells-from-a-spreadsheet).
- Several lines pasted into a list item continue the list. See [Lists and tasks](lists-and-tasks.md#paste-into-a-list).
- An image that came only as embedded data is left out, and Margin says how many it left out.

## Paste plain text

Press ⌥⇧⌘V to paste the clipboard's plain text with no conversion.

## Turn a selection into a link

Select text and press ⌘K, or paste a web address over it. See [Links and wikilinks](links.md#add-a-link).

## See also

- [Keyboard shortcuts](keyboard-shortcuts.md), for every key, and how to change one
- [Slash menu, snippets and templates](slash-menu.md), to insert headings, lists and other blocks by name
- [Import notes and documents](import.md), to turn whole documents into notes
