---
title: Import notes and documents
section: Notes
order: 3
summary: Turn Word, RTF, HTML and other documents into notes, and bring in folders of notes from other apps.
---

# Import notes and documents

Import… turns other files into Markdown notes in your notes folder. It copies each original beside the new note and tells you what Markdown could not keep. Nothing inside an imported document runs or loads.

## Import a document

1. Press ⇧⌘P and choose Import….
2. Choose one or more files. Margin takes HTML, plain text, RTF, RTFD, OpenDocument and Word files.

Each file becomes a note named for the file, in the [folder the list shows](manage-notes.md#scope-the-list-to-a-folder). The last one opens.

## What an imported note holds

An imported note opens with a [callout](preview.md#use-alerts-and-callouts) that says where it came from, such as `> [!note] Imported from Trip.rtf`. Under it:

- A `Not kept:` line counts what Markdown could not hold.
- A line notes any headings Margin worked out from text size.
- A link to the original, such as `The original is [Trip.rtf](attachments/Trip.rtf).`

A plain text file gets no callout.

Margin copies the original into the [attachments folder](notes-folder.md#set-the-attachments-folder), under its own name, and writes the document's images there too. The file you chose stays where it was.

Margin keeps paragraphs, headings, nested lists, tables, links, bold, italic, struck text, code and images. It counts and drops text color, highlight, underline that is not a link's, raised and lowered text, paragraph alignment, merged table cells and embedded items, and keeps their text. It never keeps fonts, sizes or layout. In an HTML file, images stay where the file pointed.

macOS's document reader marks no headings, so Margin makes a heading of any line set at least 1.15 times larger than most of the text. The largest size becomes level 1, the next level 2, and so on to level 6.

## Import a Word file

Margin reads `.docx` files itself, so a Word file keeps more:

- Headings come from Word's heading styles, Title and outline levels. Levels past 6 become level 6.
- Lists keep their depth and their kind.
- Links keep their addresses. A link to a bookmark inside the file stays as its text.
- Footnotes and endnotes become Markdown footnotes.
- Images keep their descriptions as [alt text](images.md#add-alt-text-and-a-caption).
- Text deleted under tracked changes is left out, and text inserted is kept.

The callout also counts tracked changes, comments, headers and footers that hold text, and drawn items such as shapes, text boxes, charts and equations.

A `.doc` file, or a `.docx` file Margin cannot read itself, goes through macOS's reader. Its callout says `macOS read this Word file for Margin. It passes on no link targets and no heading styles.`

## Import notes from another app

Import… also takes a folder, a zip, a TextBundle, a TextPack or a Markdown file. That covers an Obsidian vault, a Notion export, Bear's Markdown and TextBundle exports, and notes exported from Apple Notes.

- A folder or a zip becomes a new folder where the list is, named for what you chose. Its tree stays the same, so links and images between its files still work.
- A Markdown file becomes a note as it is.
- A TextBundle becomes a note named for the bundle, beside a folder that holds its assets.

Margin cleans up as it copies:

- It leaves out files and folders whose names start with a dot, `__MACOSX`, `node_modules`, a TextBundle's `info.json`, and symbolic links.
- It drops one outer folder that wraps everything, as many zips add.
- It takes the 32-character id off the end of names that Notion exports.
- It points each Markdown [link](links.md) and image at its file's new place.

A note named "Imported from" and the folder's name opens when the import is done. It counts the notes and files that came, the names that lost an id, the links Margin rewrote, the links that point at a file that did not come, and the files left behind.

## Import an Evernote export

1. In Evernote, export your notes as an `.enex` file.
2. In Margin, press ⇧⌘P, choose Import… and choose the `.enex` file.

The notes land in a new folder named for the file. Each note is named for its title, has its [tags](properties-and-bases.md#add-tags) as a `tags:` list in its front matter, and is dated as Evernote last changed it. Images show in the note, other files become links, and to-dos become [tasks](lists-and-tasks.md). Images and files go into the attachments folder.

Margin leaves out encrypted passages. Links between Evernote notes stay as written, since the export has no way to tell which note a link meant. The "Imported from" note counts the notes, the images and files, the encrypted passages and those links.

## Limits

- Margin refuses a zip of more than 20,000 files.
- A folder or zip with no note in it brings nothing in.
- When Margin cannot import a file, a notice says why and no note is written.

To paste formatted text instead of importing a file, see [Format text](formatting.md#paste-formatted-text).

## See also

- [Format text](formatting.md), to paste formatted text instead of importing a file
- [Set up your notes folder](notes-folder.md), for where imported notes and their originals go
- [Export, print and share](export.md), to send notes back out as HTML, PDF or Markdown
