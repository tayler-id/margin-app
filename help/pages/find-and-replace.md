---
title: Find and replace
section: Writing
order: 8
summary: Find text in a note or across every note, replace it, and use regular expressions with capture groups.
---

# Find and replace

The find bar searches the open note. Replace in Notes changes text across every note at once, and shows each changed line before it writes anything. Both can use regular expressions.

## Find text in a note

1. Press ⌘F. The find bar opens above the editor.
2. Type what you are looking for. Margin selects the first match after the caret and shows how many matches there are.
3. Press Return or ⌘G for the next match, and ⇧Return or ⇧⌘G for the one before. Both wrap around the note.

Find ignores case and accents, as note search does. To search for text you have selected, press ⌘E to put it in the find field. Press Esc or click Done to close the bar.

## Replace text in a note

1. Press ⌥⌘F. The find bar opens with a Replace field.
2. Type what to find, and what to put in its place.
3. Click Replace to change the current match and go to the next, or Replace All to change every match.

Replace All is one step of undo. A [read-only note](safety.md#notes-you-can-read-but-not-edit) can be searched but not changed.

## Use a regular expression

1. In the find bar, click the .* button, or press ⌥⌘R. The button looks pressed while patterns are on.
2. Type a JavaScript regular expression. It ignores case, and `^` and `$` match at the start and end of each line. Accents count.

A pattern that does not compile matches nothing, and the count reads Invalid pattern. With patterns on, ⌘E escapes the special characters in the selection, so ⌘G finds the text as written. The button stays as you set it until Margin quits.

The Replace field can use parts of each match:

| Write | To put in |
| --- | --- |
| `$1` to `$99` | A numbered group |
| `$<name>` | A named group |
| `$&` | The whole match |
| `` $` `` | The text before the match |
| `$'` | The text after the match |
| `$$` | One dollar sign |

For example, find `(\w+) (\w+)` and replace with `$2 $1` to swap two words.

## Replace across all notes

1. Press ⇧⌘P and choose Replace in Notes….
2. Type what to find and what to replace it with. As you type, Margin counts the matches, such as "3 matches in 2 notes", and previews each changed line under each note's title. The text found is struck through and the replacement follows it.
3. Click Replace.

Margin saves the open note first, so text you just typed is replaced too. A [notice](window-tour.md#notices) says, for example, `Replaced "oat" in 2 notes`. Click Undo in the notice, or press ⌘Z, to put every note back, except any note that changed since.

Find matches text as typed, anywhere in a word, ignoring case and accents. Margin leaves out a note that opens read-only, and holds back a note that changed on disk since it was read, with the reason. The preview stops at 100 lines and says how many more there are.

## Use a pattern across notes

In the Replace in Notes sheet, select Regular expression. Find then reads as a pattern, with the same rules and the same `$1` replacements as the find bar. A match that spans lines shows each line break as ⏎.

A pattern that does not compile shows Invalid pattern in the count and cannot run. Margin gives a pattern one second to search all notes for the preview, and one second for each note when it replaces. A note still running then is held back with the reason, and a preview that runs out of time says Pattern took too long.

## Find a heading in any note

To jump to a heading in any note, start a search in the search field with `#`. See [Find and create notes](find-and-create.md#search-headings).

## See also

- [Tags, properties and bases](properties-and-bases.md), to rename a tag or property across notes
- [AI across notes](ai-across-notes.md), to describe a change and have AI propose it in several notes
- [Keyboard shortcuts](keyboard-shortcuts.md), for the find keys and how to change them
