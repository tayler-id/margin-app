---
title: Slash menu, snippets and templates
section: Writing
order: 9
summary: Insert blocks from the slash menu, type short forms such as ;table3x4, expand your own snippets with Tab, and start notes from templates.
---

# Slash menu, snippets and templates

Type `/` to put in a block without remembering its Markdown. Short forms such as `;table3x4` put in a table, a list or a block from a few letters and Tab. Snippets put in text you type often, with fields you fill in by pressing Tab. Templates give a new note its starting text.

In Margin 0.1.7 and later, press ⇧⌘P and choose Slash Menu Cheat Sheet for every row and what it puts in.

## Insert a block from the slash menu

1. Type `/` at the start of a line, or after a space, in ordinary text.
2. Type to narrow the list, such as `/tab` for Table.
3. Press Return. Margin replaces the slash and what you typed with the block, and puts the caret where you type next.

Press Esc to close the menu and keep what you typed. The menu does not open in code, front matter or math.

The menu lists Heading 1, Heading 2, Heading 3, Bullet list, Numbered list, Task, Quote, Code block, Table, Divider, Image, Math block, [Calc block](calc.md#start-a-calculation), SQL block, [HTML block](html-blocks.md#add-an-html-block), [Mermaid diagram](preview.md#draw-diagrams) and Callout. Rows with a key show it at the right. Callout and Mermaid diagram appear only in [flavors](flavors.md) that draw them. Under them come diagram templates, then your snippets, then templates, and rows that [plugins](plugins.md#use-a-plugin) add. With AI on, the menu also has a row for the AI commands.

## Insert a diagram template

In a flavor that draws Mermaid diagrams, the slash menu has four diagram templates under Diagrams:

- Flowchart, with a start, a Yes or No decision and a way back.
- Sequence diagram, with two participants, a message and its answer.
- State diagram, with two states between a start and an end.
- Entity relationship diagram, with two tables, their keys and the line between them.

Type `/diagram` to list all four with the empty Mermaid block. Each goes in as a working diagram with its names as fields. Type over the first name, press Tab to go to the next, and so on. A name used in more than one place changes everywhere at once.

## Fill in a snippet's fields

Snippets and templates can hold fields, places you fill in.

- The first field is selected when the snippet goes in. Type to replace it.
- Press Tab to go to the next field, and ⇧Tab to go back.
- A field that appears in several places changes in all of them as you type.
- A field with choices opens a list. Press Return to pick one.

The snippet ends at its last stop, or when you press Esc or move the caret out of a field. Press ⌘Z right after Tab to take the whole snippet out and get back the word you typed.

## Type a short form

In Margin 0.1.7 and later, a word that starts with `;` puts in a table, a list or a block. Type the short form in ordinary text and press Tab.

| Type | Margin puts in |
| --- | --- |
| `;table` | A table of two columns and two rows |
| `;table3x4` | A table of 3 columns and 4 rows, up to 12 by 50. `;table3` has 3 columns and two rows |
| `;task` or `;task3` | One open task, or 3, up to 50 |
| `;ul3` or `;ol3` | A bullet list or a numbered list of 3 items, up to 50 |
| `;link` or `;img` | A link or an image, with the text selected first and the address next |
| `;code` | A code block, with a list of languages |
| `;callout` | A [callout](preview.md#use-alerts-and-callouts), with a list of kinds |
| `;math` | A math block |
| `;fm` | [Front matter](properties-and-bases.md#write-front-matter), on the first line of a note only |
| `;date` or `;time` | Today's date or the time now |

Tab then steps through the places to fill, as in a snippet. In a table, Tab goes from heading to heading and ends in the first cell, and from there Tab moves from cell to cell. In a list, Tab goes down the items. A short form does nothing after a letter or a digit, or in code, front matter or math. A snippet of yours with the same trigger takes its place.

Press ⇧⌘P and choose Short Forms Cheat Sheet for each short form with the text it puts in.

## Write your own snippets

Put your snippets in `.margin/snippets.json` in your [notes folder](notes-folder.md#files-margin-keeps-in-the-margin-folder):

```json
{
  "version": 1,
  "snippets": [
    { "name": "Signature", "trigger": "sig", "body": "Best,\n${1:Tayler}" }
  ]
}
```

| Key | What it holds |
| --- | --- |
| `name` | The snippet's name, shown in the slash menu. Required. |
| `body` | The text to put in, in the syntax below. Required. |
| `trigger` | A word with no spaces. Type it and press Tab to put the snippet in. Optional. |
| `scope` | `"prose"`, the default, for ordinary text, or `{"fence": "sql"}` for a ` ```sql ` block. Optional. |

A body can hold these:

| Write | To get |
| --- | --- |
| `$1` or `${1}` | A field |
| `${1:text}` | A field with default text |
| `${1\|a,b\|}` | A field with choices |
| `$0` | The last stop |
| `$TITLE` | The note's title |
| `$DATE` | Today's date, such as 2026-11-12 |
| `$TIME` | The time, such as 09:05 |
| `$CLIPBOARD` | The clipboard's text |

Write a backslash before `$`, `}` or another backslash to keep it as text.

Your prose snippets also appear in the slash menu under Snippets. A trigger takes Tab before [list nesting](lists-and-tasks.md#nest-and-unnest-items) does, so pick one that is not a common word, such as `;sig`. Margin reads the file again whenever it changes. If it cannot use the file, it keeps the built-in snippets and says why in a notice, such as "Margin could not use .margin/snippets.json. Snippet 2 needs a name."

For the snippets Margin has in SQL blocks, see [SQL schema blocks](schema-blocks.md#use-sql-snippets).

## Insert a template

Margin has nine templates: Meeting notes, Spec, Research, Journal, Article, Schema, Data dictionary, Migration plan and Decision record. In the slash menu they appear under Templates.

Choose one to put its text in at the caret, with variables such as `$TITLE` and `$DATE` filled in and the first field selected. A template after text on the same line starts on a line of its own.

## Start a note from a template

1. Press ⇧⌘P and choose New Note from Template….
2. Choose a template, such as New Spec. The search field reads "Title for new Spec".
3. Type a title and press Return. With no title, Margin names the note for the template.

Press Esc instead to drop the template, so the next ⌘N [makes a plain note](find-and-create.md#create-a-note). Each template is also a command of its own, such as New Spec, so you can find it by name in the palette or give it a [key in Settings](keyboard-shortcuts.md#change-a-shortcut).

## Add your own templates

Put a Markdown file for each template in `.margin/templates/` in your notes folder. The template takes the file's name, and follows the built-in ones in the list. A file with a built-in template's name, such as `Spec.md`, replaces that template.

Templates use the same syntax as snippet bodies. Write `\$5` for a price, since `$5` is a field.

Margin passes over hidden files, folders, files over 1 MB and files that are not UTF-8 text.

## Draft from a template with AI

With AI on, Draft from Template… pours your rough notes into a template's shape as a proposal. See [AI in a note](ai.md#draft-from-a-template).

## See also

- [Format text](formatting.md), for the keys that make the same blocks
- [SQL schema blocks](schema-blocks.md), for the snippets and one-line abbreviations in a sql block
- [AI in a note](ai.md), to draft a note from a template with AI
