---
title: Export, print and share
section: Reading and sharing
order: 3
summary: Export notes as HTML, PDF, tagged PDF, Markdown or plain text, add headers and covers to PDFs, print, and share.
---

# Export, print and share

Margin exports what the preview shows, with math, highlighted code, diagrams and [calculation answers](calc.md#see-answers-in-the-preview-and-exports). Exports and printed pages are always black on white, whatever [theme](appearance.md#choose-a-theme) or appearance you use on screen.

## Export a note

1. Click ⋯ in the [editor header](window-tour.md#the-editor-header) and choose Export…, or choose Export… in the command palette.
2. In the save panel, choose a format: HTML, PDF, Tagged PDF, plain text or Markdown.
3. Choose where to save it and click Save.

| Format | What you get |
| --- | --- |
| HTML | One self-contained page, with images, math, highlighted code and diagrams inside it |
| PDF | Letter pages with 36-point margins, breaking between blocks |
| Tagged PDF | Letter pages a screen reader can follow, with headings, lists, tables and image descriptions marked. See [Export a tagged PDF](#export-a-tagged-pdf) |
| Plain text | The note's words without Markdown marks |
| Markdown | A folder named for the note, with the note as `Title.md` and its images in `attachments/` |

The Markdown export copies each image the note shows from the notes folder into `attachments/` and rewrites the links to match. It never changes the note itself. Choose a place outside your notes folder, or Margin says "Choose a folder outside the notes folder." If a folder of that name already exists and you click Replace, Margin moves the old one to the Trash first.

In an HTML or PDF export, task checkboxes are shown but cannot be clicked. An image over 20 MB stays a link. With [Load remote images](images.md#show-images-from-the-web) off in Settings, the export loads no image from the web, and neither does a browser that opens the file later.

The HTML export declares the note's language, from its `lang` property or else your Mac's language.

## Export a tagged PDF

A tagged PDF marks the note's structure: each heading, paragraph, list, table, link and image. VoiceOver and other screen readers can then move from heading to heading, read a table's header cells with each cell, and speak an image's alt text. Words in another language are marked with that language, so they are read with the right voice.

Choose Tagged PDF in Export… or Export Section…. Margin draws this PDF itself, with your template's fonts, sizes, colors and margins, the same header, footer and cover as a PDF, and links you can click. It leaves out the rest of a template's CSS, such as borders and backgrounds, so it can look plainer than a PDF. The header, footer and cover are not part of the structure, so a screen reader does not read them on every page.

Margin marks the file as PDF/UA-1, the standard for accessible PDFs, when the note gives it what the standard asks of a note: alt text on every image, and headings that start at level 1 and skip no level. A note that misses one still exports with its structure, without the mark. [Check Accessibility](checks.md#check-accessibility) lists the images with no alt text and the headings that skip a level.

An image that is not in the notes folder, or is still downloading from iCloud, keeps its alt text and takes no room on the page. A tagged PDF never loads an image from the web.

## Export as plain text

Plain text keeps your words, list markers, task boxes and table cells, with a tab between cells. It drops heading, emphasis, code and quote marks, front matter, code fences, link definitions and HTML tags. A link reads `text (url)`, an image reads as its alt text, a wikilink reads as its alias or its name, and each calculation line ends with ` | answer`.

## Add a header and footer to PDFs

1. Press ⌘, and find Export and print.
2. Type a Header, a Footer or both. Use these to fill in values:

| Write | To get |
| --- | --- |
| `${title}` | The note's `title` property, or else its title |
| `${author}` | The note's `author` property |
| `${today}` | Today's date, such as 2026-11-14 |
| `${pageNo}` | The page number |
| `${pageCount}` or `${totalPages}` | The number of pages |
| `${status}` | Any other front matter property, by its name |

Margin draws the header near the top of each page and the footer near the bottom, centered in small grey type. Both start empty. To use a different header or footer for one note, give it `header` and `footer` [properties](properties-and-bases.md#edit-a-notes-properties). An empty quoted value, `header: ""`, leaves the header off that note.

## Add a cover page

Add `cover: true` to a note's front matter, or turn on Start PDFs with a cover page in Settings to give every PDF one. A note with `cover: false` gets none.

The cover holds the note's title a third of the way down the page, its `author` property under it, and its `date` property or else today's date. It has no header or footer, and page numbers start from the page after it.

## Use an export template

A template sets the fonts and margins of PDFs, printed pages and HTML exports.

- Standard is Margin's own export style.
- Serif sets the text in Iowan Old Style, or Charter or Georgia, at 16 pixels with a line height of 1.6 and 54-point margins.
- Any `.css` file in your notes folder's `.margin/export/` folder is a template named for its file.

Choose a Template under Export and print in Settings. To use another template for one note, give it a `template` property with the template's name.

In your own template, `@page { margin: 72pt; }` sets the PDF's margins, from 36 to 108 points, in pt, px, in, mm or cm. A template cannot load other style sheets with `@import` or use web fonts. Copy as HTML, Share and Export Notes Folder… use no template.

## Export one section

1. Put the caret in a [section](outline-and-sections.md) under a heading.
2. Press ⇧⌘P and choose Export Section….
3. Choose HTML, PDF, Tagged PDF, plain text or Markdown, and save.

The section's heading becomes a level 1 heading, and its other headings move up to match. The file is named for the heading.

## Export the whole notes folder

1. Press ⇧⌘P and choose Export Notes Folder….
2. In the save panel, choose Markdown or HTML from the format menu, and a place outside the notes folder.

Margin saves the open note, then writes a folder named for your notes folder and says, for example, "Exported 412 notes and 37 files."

- Markdown copies every note exactly as it is on disk, and every file a note links to or shows, each at its own path, so links and pictures still work. Files no note names, hidden files and files iCloud has not downloaded stay out.
- HTML writes each note as a web page at the same path, with links between notes pointing at their pages, and an `index.html` that lists every page. Bases are left out, since they are views and not pages.

## Export the notes in the list

Search or choose a saved search first, then press ⇧⌘P and choose Export Listed Notes…. Margin writes the notes the list shows into a folder named Listed Notes, as Markdown or HTML, the same way Export Notes Folder… does. In HTML, a link to a note that was not exported leads nowhere. If the list is empty, Margin says "The list shows no notes to export."

## Export a diagram

1. Put the caret in a ` ```mermaid ` block, or in a ` ```sql ` block that [defines a table](schema-blocks.md#see-the-diagram).
2. Press ⇧⌘P and choose Export Diagram….
3. Choose SVG or PNG from the Format menu and save.

In a note with only one diagram, the caret can be anywhere. The file is named like `Plan diagram`. A PNG is drawn on white at two pixels a point. The exported diagram uses Mermaid's neutral theme in either appearance.

## Keep a section out of one format

In the Pandoc and All [flavors](flavors.md#what-each-flavor-reads), you can mark a section to appear only in PDFs or only in HTML:

```markdown
::: {.content-visible when-format="pdf"}
This paragraph appears only in the PDF and in print.
:::
```

Use `.content-hidden` to hide a section from a format instead, and `unless-format` to turn either around. `html` covers HTML exports and Copy as HTML. `pdf` covers PDFs and print. The preview shows every section, under a label such as "Only in PDF" or "In every export", so you see the whole note while you write. The Markdown export keeps the note as written.

## Print a note

Press ⌘P, or choose Print… from the note menu (⋯). Margin saves the note and prints the preview, with your header, footer, cover and template.

## Copy as HTML, Markdown or plain text

| Command | What it puts on the clipboard |
| --- | --- |
| Copy as HTML, ⌥⌘C | The rendered note as HTML, rich text and plain text |
| Copy as Markdown | The note's source as saved |
| Copy as Plain Text | The note as plain text, by the same rules as the plain text export |

Copy as HTML is in the note menu (⋯). All three are in the command palette.

## Share a note

1. Click ⋯ in the editor header and choose Share….
2. Choose Mail, Messages, AirDrop or another service.

Margin shares two things, the note as formatted text with its images and answers, and the note's `.md` file. Mail and Messages show the formatted text, and AirDrop sends the file.

To present a note as slides, see [Read the preview](preview.md#present-a-note-as-slides).

## See also

- [Read the preview](preview.md), for what an export draws, and to present a note as slides
- [Check a note](checks.md), to check accessibility before you export HTML
- [Images and attachments](images.md), for captions that export as figures
