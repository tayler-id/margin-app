---
title: Tables
section: Writing
order: 6
summary: Move around Markdown tables with Tab and Return, change rows and columns from the palette, and convert CSV.
---

# Tables

Margin edits Markdown pipe tables as text and gives you the keys and commands to work with them like a spreadsheet. Every command changes only the lines it needs to, and each is one step of undo.

## Move between cells

| Keys | What they do |
| --- | --- |
| Tab | Go to the next cell and select what it holds |
| ⇧Tab | Go to the cell before |
| Return | Go down a row, in the same column |

From a row's last cell, Tab goes to the first cell of the next row. From the table's last cell, Tab adds a row. Return in the last row adds a row too, and Return on an empty last row takes it away and puts the caret on a blank line under the table, the way Return [ends a list](lists-and-tasks.md#continue-a-list).

These keys work in every [flavor](flavors.md#what-each-flavor-reads) except CommonMark, which has no tables.

## Add, delete and move rows and columns

Put the caret in a table, press ⇧⌘P, and choose a command. Every table command has Table in its name, so typing "table" lists them all.

| Command | What it does |
| --- | --- |
| Add Table Row Above, Add Table Row Below | Puts in an empty row |
| Delete Table Row | Removes the caret's row |
| Duplicate Table Row | Copies the row under itself |
| Move Table Row Up, Move Table Row Down | Swaps the row with its neighbor |
| Add Table Column Before, Add Table Column After | Puts in an empty column |
| Delete Table Column | Removes the caret's column |
| Duplicate Table Column | Copies the caret's column |
| Move Table Column Left, Move Table Column Right | Swaps the column with its neighbor |

The header row stays the header. Nothing goes above it, and it cannot be deleted or moved. A table's only column stays.

## Align a column

Put the caret in a column and choose Align Table Column Left, Align Table Column Center or Align Table Column Right. Choose Clear Table Column Alignment to go back to the default. Margin changes only the line of dashes under the header.

## Sort rows

Put the caret in a column and choose Sort Table by Column, Ascending or Sort Table by Column, Descending. Margin sorts the body rows by that column:

- Numbers come first, by value, ignoring currency signs, thousands commas and percent signs.
- Text comes next, with numbers inside it read as numbers, so "item 9" comes before "item 10".
- Empty cells go last either way, and rows that compare equal keep their order.

## Convert CSV to a table

1. Paste comma-separated or tab-separated lines into the note.
2. Select them, or put the caret in them.
3. Press ⇧⌘P and choose Convert CSV or TSV to Table.

The first row becomes the header. If the first line holds a tab, Margin reads tab-separated text. Otherwise it reads CSV, where a field in quotes can hold commas and line breaks. Margin selects the first header cell when it is done.

If the first line has no comma or tab, Margin says "Margin needs a comma or a tab in the first line to make a table."

## Convert a table to CSV

Put the caret in a table and choose Convert Table to CSV. Margin replaces the table with CSV and selects it, so you can press ⌘C to copy it. CSV cannot hold column alignment, so alignment is lost.

## Paste cells from a spreadsheet

Copy cells in Numbers or Excel and paste them into a note. Margin pastes them as a table whose first row is the header. To paste the cells as tab-separated text instead, choose Plain Text from the [menu that appears after the paste](formatting.md#paste-formatted-text).

## Paste a table from a web page

A Markdown table has no merged cells and keeps each cell on one line. When you paste a table that has them, Margin keeps every value in its column:

- A merged cell's text goes in its first row and column, and the cells it covered come out empty.
- Lists, paragraphs and line breaks inside a cell become lines joined with `<br>`.

A notice tells you what the table needed HTML for, such as "This table needs HTML to keep its merged cells, so Margin split them."

## Work with wide tables

In the editor, each row of a table stays on one line and the editor scrolls sideways to follow the caret. In the preview, a wide table scrolls sideways in its own box. [Exports and print](export.md) lay tables out on the page as usual.

The editor also lines up each table's columns on screen, so every pipe sits under the one above it. It does this without adding spaces to the file, so the Markdown stays exactly as you typed it.

## Number a table

To give a table a number and a caption, such as "Table 1: Sizes", see [Read the preview](preview.md#number-figures-equations-and-tables).

## Edit a table as a grid

With Edit Without Marks on, a table draws as a grid of cells and the caret moves only between cells. See [Edit Without Marks](edit-without-marks.md#edit-a-table-as-a-grid).

## Good to know

- A line right under a table with no blank line before it is not a row, even though some flavors draw it as one. Table keys and commands leave it alone.
- On the line of dashes, the table keys do what they do outside a table.

## See also

- [Slash menu, snippets and templates](slash-menu.md#type-a-short-form), to put in a table of any size by typing `;table3x4` and Tab
- [Tags, properties and bases](properties-and-bases.md), to see notes as a table and edit its cells in place
- [Database connections](databases.md), to put a query's results in a note as a table
- [Edit Without Marks](edit-without-marks.md), to edit a table as a grid of cells
