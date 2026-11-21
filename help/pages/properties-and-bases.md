---
title: Tags, properties and bases
section: Organize
order: 1
summary: Tag notes, give them properties, filter by both, and see your notes as a table or a board with bases.
---

# Tags, properties and bases

Your notes are a database already. A note's properties are the keys in its front matter, and its tags come from its front matter and its text. Margin reads them from every note into its index and keeps no copy of its own, so nothing drifts from your files. A base shows the notes you choose as a table or a board, and every edit you make there writes one key in one note.

## Add tags

Write a tag in a note's text as `#tag`, or list tags in its front matter:

```yaml
---
tags: [work, work/launch]
---
```

A tag can hold others under it with a slash, such as `#work/launch`. The Obsidian and All [flavors](flavors.md#what-each-flavor-reads) draw tags in the text.

## Write front matter

Front matter is a block of settings at the very top of a note, between two `---` lines, one `key: value` per line:

```
---
calc: true
status: draft
---
```

Nothing may come before the first `---`, not even an empty line, and the block needs both lines. One `---` on its own is a [rule](formatting.md), not front matter.

In Margin 0.1.6 and later, press ⇧⌘P and choose Add Front Matter. Margin writes both lines at the top of the note and puts the caret between them, or puts it at the end of the front matter the note has. Type a key, a colon, a space and the value.

Margin reads these keys itself:

| Key | What it does |
| --- | --- |
| `calc: true` | Works out every line of the note as [math](calc.md#start-a-calculation) |
| `sql: postgresql 16` | Sets the dialect of the note's [SQL blocks](schema-blocks.md#choose-the-dialect) |
| `connection: staging` | Names the [database](databases.md) the note's SQL runs against |
| `flavor: github` | Sets the [Markdown flavor](flavors.md) |
| `ai: false` | Keeps the note out of [AI](ai.md) |
| `tags: [recipes, home]` | Tags the note |
| `cover: true` | Starts a PDF [export](export.md) with a cover page |
| `$schema: schemas/post.yaml` | Names the schema [Check Front Matter](checks.md#check-front-matter-against-a-schema) uses |

Any other key, such as `status: draft`, is a property of your own, which search, bases and the Properties panel read.

## Edit a note's properties

1. Open the note.
2. Press ⇧⌘P and choose Properties.

The Properties panel shows each front matter key with a control for its type. A change writes that one key, as one step of undo, and leaves every other byte of the file as it was.

## Filter by tag or property

Type these in the [search field](find-and-create.md#search-your-notes):

| Type this | To find notes |
| --- | --- |
| `tag:work` or `tag:#work` | Tagged work, or with a tag under it such as work/launch |
| `status:draft` | Whose `status` property is draft |
| `owner:"Ada Lovelace"` | Whose `owner` property is Ada Lovelace. Quotes keep the spaces. |

A property filter ignores case and accents, and matches any item of a list. It filters only when some note has that property, so text such as `http://x` still searches as words. Words beside a filter rank the notes it lets through.

## Show notes as a table with a base

In Margin 0.1.7 and later, press ⇧⌘P and choose Bases Cheat Sheet for every piece of base syntax Margin reads, by where it goes.

A base is a set of filters, columns and views written in YAML, in a subset of Obsidian's Bases syntax. Put it in a ` ```base ` block in any note, or in a `.base` file of its own. Margin draws it as a `table` or a `board` view over the notes its filters match. A `.base` file appears in the [note list](notes-folder.md#which-files-margin-lists) like a note.

Margin keeps the parts of a base it does not read, such as `formulas`, `summaries` and other view types, exactly as written, and marks them Not supported. A filter it cannot read shows no notes and names the filter, rather than showing every note.

## Edit cells in a table

Click a cell in a base's table and type. Margin writes the change to that one key in that one note's front matter, whether or not the note is open. Each edit is one step of undo, so ⌘Z takes back typing and cell edits in the order you made them, and puts back the other note's exact bytes unless something changed it since.

## Fill a column with AI

With [AI](ai.md#turn-on-ai) on, each property's column in a base table has a ⌄ button after its name.

1. Click ⌄ and choose Fill Property with AI….
2. Type what to write, such as "a one-line summary", and press Return.
3. Margin asks once for each note the table shows, then lists one change for each note, on that property's line in its front matter.
4. Accept the changes you want and click Apply.

Nothing is written before Apply. A note kept out of AI is listed as skipped, with the reason. Margin writes the value as the kind the note already holds, so a list stays a list, and adds the property to a note that lacks it. With Claude chosen, the sheet first shows how many notes go and what they should cost. To put the set back later, press ⌘J and choose Undo Change Across Notes.

## Use a board

A board view groups notes into columns by one property, named by `groupBy`. Each value gets a column, and notes without the property go in a No status column, named for the property.

To move a card, drag it to another column, or open its ⋯ menu and choose Move. Margin sets the property in that card's note, as one step of undo. Press Esc during a drag to cancel. A card cannot move into the No column, since a move sets a key and never removes one.

## Use a base as a saved search

Each `.base` file in your notes folder appears in the [folder menu](manage-notes.md#scope-the-list-to-a-folder) above the note list, under Saved Searches. Choose one to scope the list to the notes its first view matches. The list follows your notes as they change. Choose a folder or All Notes to leave the saved search.

## Rename a tag or property across notes

1. Press ⇧⌘P and choose Rename Tag… or Rename Property….
2. Type the old name and the new one. The sheet counts the notes that will change before anything is written.
3. Confirm.

Rename Tag changes the tag and every tag under it, so `#work/launch` becomes `#job/launch`, in front matter and in text outside code. Rename Property changes the key's name and keeps its value, and skips a note that already has the new name.

## Set a property on many notes

1. Search, or choose a saved search, so the list shows the notes you want.
2. Press ⇧⌘P and choose Set Property on Listed Notes….
3. Type the property and its value, check the count, and confirm.

## Undo a change across notes

After Rename Tag, Rename Property or Set Property, click Undo in the notice or press ⌘Z to put every note back, except a note changed since.

Each of these commands changes only the one key in each note. Margin holds back a note that [changed on disk](safety.md#when-another-app-changes-a-note) meanwhile, or whose front matter is TOML, and says why.

## Check properties against a schema

To check that notes have the properties they should, see [Check a note](checks.md#check-front-matter-against-a-schema).

## See also

- [Open tasks across notes](tasks.md), to list open tasks with their owners and due dates
- [Find and create notes](find-and-create.md), for every filter the search field takes
- [Check a note](checks.md), to check front matter against a JSON Schema
