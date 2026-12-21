---
title: Outline, headings and sections
section: Organize
order: 3
summary: Jump to any heading, fold and move sections, and rename or split sections without breaking links.
---

# Outline, headings and sections

A section is a heading and everything under it, down to the next heading of the same level or higher. Margin lets you jump between sections, fold them, move them and split them into notes of their own, and keeps [links](links.md) pointing at the right place as you do.

## Open the outline

1. Press ⇧⌘O. The outline opens above the editor, with each heading indented by its level and its word count under it, such as "312 words".
2. Type to filter the headings.
3. Use the arrow keys to choose a heading, and press Return, or click it.

The caret goes to the end of the heading. Press Esc to close the outline and leave the caret where it was.

A section's word count includes the sections under it.

## Fold a section

| Keys | What they do |
| --- | --- |
| ⌥⌘[ | Fold the section the caret is in |
| ⌥⌘] | Open the fold on the caret's line |

You can also point at a heading and click the toggle in the left margin. A folded section shows "…" after its heading. Click it to open the section. To open every fold, press ⇧⌘P and choose Unfold all sections.

Folds are never written to the file. Margin remembers them for the 20 notes you opened most recently, so switching away and back keeps them.

## Move a section

Press ⌥⌘↑ or ⌥⌘↓ to move the caret's section, with the headings inside it, above or below the next section of the same level. The blank lines between sections stay put, and the move is one step of undo.

To move any block, not only a section, see [Write and edit](editor.md#move-a-block).

## Promote or demote a section

Press ⇧⌘P and choose Promote Section or Demote Section. Margin moves the caret's heading, and every heading under it, one level up or down, in one step of undo.

A level 1 heading cannot be promoted, and a section with a level 6 heading in it cannot be demoted. Margin says why in a notice. Above the first heading, it says "Put the caret under a heading first."

## Rename a heading

1. Put the caret on the heading.
2. Press ⇧⌘P and choose Rename heading….
3. Type the new heading. The sheet says how many links in how many notes point at it.
4. Click Rename and Update Links, or Rename Only. When no link points at the heading, click Rename.

Margin updates `[[Note#Heading]]` links, keeping an alias and an embed mark, `[[#Heading]]` links in the note itself, and Markdown links whose fragment names the heading. It takes a snapshot of each other note before changing it. One ⌘Z undoes the change in the open note.

A heading that holds `|`, `[` or `]` cannot appear in a wikilink, so Margin renames it without updating links and says so.

## Move a section to a new note

1. Put the caret in the section.
2. Press ⇧⌘P and choose Move Section to New Note….
3. Read the sheet. It says how many links in how many notes point into the section. Click Move and Update Links, Move Only, or Cancel.

Margin makes a new note named for the section's heading, in the same folder, with the heading raised to level 1. In the old note, a wikilink to the new note takes the section's place. Move and Update Links points each link at the moved headings to the new note. One ⌘Z undoes the change in the open note.

If the caret is not under a heading, Margin says "Put the caret in a section under a heading to move it."

## Add a table of contents

In the MultiMarkdown and All [flavors](flavors.md#what-each-flavor-reads), write `[TOC]`, `[[_TOC_]]` or `{{TOC}}` on a line of its own. The [preview](preview.md) draws a table of contents of the note's headings there.

## Restore or export one section

- To bring back an earlier version of a section, see [How Margin keeps your notes safe](safety.md#restore-a-section-from-a-snapshot).
- To export a section on its own, see [Export, print and share](export.md#export-one-section).

## See also

- [Write and edit](editor.md), to move any block and follow the heading path in the footer
- [Rename, delete and organize notes](manage-notes.md), to merge a whole note into another
- [Find and create notes](find-and-create.md), to search headings across every note with `#`
