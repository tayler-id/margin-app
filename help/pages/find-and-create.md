---
title: Find and create notes
section: Notes
order: 1
summary: Search every note as you type, filter by date, tag or kind, and create a note from the same field.
---

# Find and create notes

One field both searches and creates. Type a few letters to find a note. If no note has that title, press Return and Margin creates it.

## Search your notes

In Margin 0.1.7 and later, press ⇧⌘P and choose Search Filters Cheat Sheet for every filter with what it finds.

1. Press ⌃⌥N to open [Margin's window](panel.md#open-the-window). The search field has the keys. If you are in the editor, press ⌘L to go back to the field.
2. Type. The list filters with every key you press.

Search looks at file names, folder paths and the full text of every note. It works this way:

- Case and accents do not matter, so `cafe` finds "Café".
- Several words must all match, in any order.
- A phrase in quotes must match exactly.
- A single word matches the start of a word, so `gro` finds "Groceries".

Notes whose title matches the words exactly come first, then titles that start with them, then titles that hold every word, then headings, then body text. Among equals, the newest note wins. Each row shows the text around the first match, with the matched words in heavier type.

Search answers within 10 ms a keystroke on a folder of 5,000 notes.

## Open a note from the list

1. Press ↓ and ↑ to move through the list. The editor shows each note as you reach it.
2. Press Return to put the caret in the note.

A note you open from a search highlights the words you searched for and scrolls to the first one. Press Esc to clear the search. Esc never closes the window.

## Create a note

Do one of these:

- Type a title. When no note has exactly that title, the list ends with a `Create "your title"` row. Select it and press Return. If nothing matches at all, the list says "No notes match" above that row.
- Type a title and press ⌘↩. Margin creates the note even when other notes match.
- Press ⌘N, or click the New Note button under the list. The search field reads "Title for new note". Type a title and press Return. Press Return with no title to make "Untitled".
- Choose New Note from the status item's menu.
- ⌘-click a wikilink to a note that does not exist yet. See [Links and wikilinks](links.md#open-a-link).

The new note opens empty, with the caret in the editor. Margin [names the file](notes-folder.md#which-files-margin-lists) for the title. It writes `/` and `:` as `-`, and adds a number when the name is taken, as in "Groceries 2.md". If the list is [scoped to a folder](manage-notes.md#scope-the-list-to-a-folder), the note goes in that folder. Otherwise it goes at the top of the notes folder.

To start a note from a template, see [Slash menu, snippets and templates](slash-menu.md#start-a-note-from-a-template).

## Search with a pattern

Put a regular expression between slashes to match it anywhere in a note. `/ar/` finds "Harbour", and `/\d{4}-\d{2}/` finds a year and a month.

- A pattern ignores case and accents, and `^` and `$` match at the start and end of each line.
- A pattern may hold spaces. Write a slash inside one as `\/`.
- Until you type the closing slash, Margin reads the term as a word.
- A pattern that does not compile matches nothing, and the list says Invalid pattern.
- A search that runs longer than one second stops, and the list says Pattern took too long.

You can mix patterns with words, phrases and filters.

## Filter by date

Type `modified:` or `created:` followed by a date.

| Type this | To find notes |
| --- | --- |
| `modified:today` | Changed today |
| `modified:yesterday` | Changed yesterday |
| `modified:7d` | Changed in the last 7 days, today included |
| `created:2026-11-13` | Created on that day |
| `created:2026-11` | Created that month |
| `modified:2026` | Changed that year |
| `created:<2026-06` | Created before June 2026 |
| `created:<=2026-06` | Created up to the end of June 2026 |
| `modified:>2026-06-29` | Changed after that day |
| `modified:>=2026` | Changed from the start of 2026 |
| `created:2026-06-29..2026-07-25` | Created between those days, both included |

When a note's front matter has a `created` or `modified` property that holds a date, Margin uses it. Otherwise it uses the file's own dates. A value that is not a real date, such as `2026-02-30`, is read as an ordinary word.

## Filter by what a note holds

Type `kind:` and one of these words, singular or plural.

| Type this | To find notes that |
| --- | --- |
| `kind:images` | Show an image |
| `kind:files` | Link to or embed a file that is neither a note nor a shown image, such as a PDF |
| `kind:attachments` | Do either of those |
| `kind:tasks` | Have a task |
| `kind:todo` | Have an open task |
| `kind:done` | Have tasks, none of them open |
| `kind:code` | Have a code block or inline code |
| `kind:links` | Link to another note |

Images, files, tasks and links inside a code block do not count.

## Filter by tag or property

Type `tag:` and a tag to find notes with that tag or a tag under it. Type a property's name, a colon and a value, such as `status:draft`, to find notes whose property has that value. See [Tags, properties and bases](properties-and-bases.md#filter-by-tag-or-property).

## Search headings

Start the search with `#` to search headings alone, across every note. Margin lists a heading that equals your words first, then one that starts with them, then one that holds them all. A note you open from this search opens at the matching heading. Type `#` alone to list every note that has a heading.

## Search by meaning

Start the search with `?` to search by meaning instead of by words. This needs Find by meaning turned on. See [AI across notes](ai-across-notes.md#search-by-meaning).

## Use Shortcuts and Spotlight

Margin offers five actions to the Shortcuts app and to Spotlight, with no setup:

- **New Note** makes a note at the top of the notes folder with a title and text, and leaves the note you have open alone.
- **Append to Note** adds text on a line of its own at the end of a note. If the note is open with changes you have not saved, Margin saves them first and adds the text after them.
- **Find Notes** finds the notes that hold some words, as the search field does.
- **Open Note** opens a note in the panel.
- **Ask About Notes** answers a question from your notes with AI, as [Ask About Notes](ai-across-notes.md#ask-about-your-notes) does, and needs AI turned on. With Claude or another provider chosen, the passages it finds leave your Mac with no bar to review them first, since a shortcut runs on its own.

Spotlight also lists your notes by title. It holds each note's title and path, not its text.

## See also

- [Find and replace](find-and-replace.md), to find text inside a note, or replace it across notes
- [Tags, properties and bases](properties-and-bases.md), to tag notes and keep a search as a base
- [Open tasks across notes](tasks.md), to list every unchecked task in one place
