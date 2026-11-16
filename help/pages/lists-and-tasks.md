---
title: Lists and tasks
section: Writing
order: 3
summary: Continue, nest and renumber lists as you type, and check off tasks in the editor or the preview.
---

# Lists and tasks

Margin continues lists as you type and keeps numbered lists in order when you move items around. Tasks are list items with a checkbox, `- [ ]` and `- [x]`, which you can check off with a click.

## Start a list

Type `- ` or `1. ` at the start of a line, or use a key:

| Keys | Makes |
| --- | --- |
| ⇧⌘8 | A bullet list |
| ⇧⌘7 | A numbered list |
| ⇧⌘T | A task list |

The keys act on every selected line. Press the same key again to take the list off.

## Continue a list

Press Return at the end of an item to start the next one. Return continues bullet lists, numbered lists, task lists and block quotes. A new task starts unchecked.

To end a list, press Return on an empty item. If the empty item is nested, Return moves it out one level instead.

In a quote, Return on an empty quote line keeps the quote, so a quote can hold several paragraphs. A second Return ends it.

## Nest and unnest items

- Press Tab to nest an item, with the items under it, beneath the item above.
- Press ⇧Tab to move an item out one level. The items that followed it nest under it.

Both keys renumber the numbered lists the item leaves and joins. A list numbered 1. 1. 1. keeps those numbers. Tab leaves a list's first item where it is, and each press is one step of undo.

To indent lines that are not list items, see [Write and edit](editor.md#indent-several-lines).

## Remove a list mark

Put the caret at the start of an item's text and press Delete. The list mark goes and the text stays, in one step of undo.

## Check off a task

Do any of these:

- Click the task's checkbox in the editor. The caret stays where it was.
- Put the caret on the task's line and press ⇧⌘L.
- Click the checkbox in the [preview](preview.md#click-in-the-preview).

A checked task's text turns grey. Each change is one step of undo. A right-click or Control-click on a checkbox opens the menu and leaves the task as it was. In a [read-only note](safety.md#notes-you-can-read-but-not-edit), the preview's checkboxes do nothing.

## Paste into a list

When you [paste](formatting.md#paste-formatted-text) several lines into a list item, Margin continues the list.

- Each pasted line becomes an item with the list's marker and indent, and an empty checkbox in a task list.
- A pasted list keeps its nesting and its own checkboxes, and takes your list's marker.
- In a numbered list, the pasted items number on from the item the caret is in, and the items after them renumber.
- Blank lines drop out.
- Pasted code, a heading, a quote or a table row stays one block, indented under the item.

One ⌘Z takes the whole paste back. A single plain line pastes as it is.

## Find open tasks in every note

To see every unchecked task in your notes in one list, with due dates and owners, see [Open tasks across notes](tasks.md).

## See also

- [Open tasks across notes](tasks.md), to list every open task with its due date and owner
- [Write and edit](editor.md), to move a list item with ⌃⇧⌘↑ and ⌃⇧⌘↓
- [Slash menu, snippets and templates](slash-menu.md), to insert a list or a task by name
- [Short forms](slash-menu.md#type-a-short-form), to put in three tasks with `;task3` and Tab
