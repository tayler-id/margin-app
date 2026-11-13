# Margin spec

Margin is a Markdown notebook that lives in the macOS menu bar. Click its icon or press a hotkey, and a panel drops down from the menu bar. Type to find a note or create one, write in any Markdown flavor, see it rendered, and close the panel. Every note is a plain `.md` file in a folder you choose, so Obsidian, git, iCloud Drive and any other editor keep working on the same files.

This document is the source of truth for what Margin does and how it is built. `docs/PLAN.md` turns it into ordered, checkable work. When the two disagree, fix the plan to match this spec, or change this spec on purpose and log the decision in `docs/trail.tsv`.

## The one problem

Getting a thought into a Markdown file, or finding one again, takes too many steps. You switch apps, find the folder, open an editor, and wait for a window. Margin cuts that to one click or one hotkey, one field, and zero save buttons. Everything it does serves that loop. A feature that does not make finding, writing, reading or working something out in a note faster does not ship.

The model is Notational Velocity and nvALT. One field both searches and creates. If the note exists you land in it. If it does not, Enter creates it.

## What the user can do

### Open and close the panel

- Left-click the status item to toggle the panel. It drops down directly under the icon, on the display whose menu bar was clicked.
- Press the global hotkey to toggle the panel from any app. The default is ⌃⌥N. Settings can change it.
- The panel opens with the search field focused and the last open note visible. The first frame appears within the budget in "Performance budgets".
- Esc closes the panel, with six exceptions. If the search field has text, Esc clears it first. If the in-note find bar or the outline is open, Esc closes it first. If the `[[` completion list is open, Esc closes the list first. If the shortcut sheet is open, Esc closes the sheet first. If a snippet's fields are live, Esc ends the snippet first (M18.2). If Find References has marked a name's uses, Esc takes the marks away first (M21.2).
- Clicking outside the panel closes it, unless the panel is pinned. ⌃⌘P or the pin glyph toggles pinning. A pinned panel stays open until Esc, ⌘W, the hotkey or the icon closes it.
- The panel appears over full-screen apps and on every Space.
- Drag the panel's bottom corners to resize it. Margin remembers the size. Minimum 480 by 360 points. Default 760 by 540.
- Right-click the status item for a menu with New Note, Open Notes Folder in Finder, Browse Snapshots…, Settings…, Launch at Login, and Quit Margin. The first launch from /Applications turns launch at login on, once. Turned off in Settings or the menu, it stays off.

### Find or create a note

- Typing in the search field filters the note list on every keystroke. Search covers file names, folder paths and full note text.
- Matching is case-insensitive and diacritic-insensitive. Multiple words must all match, in any order. A quoted phrase must match exactly. A single word matches as a prefix, so `gro` finds "Groceries".
- Ranking order is an exact title match, then a title prefix match, then all terms in the title, then terms in a heading, then terms in the body. Ties go to the most recently modified note.
- Each list row shows the title, the folder path if the note is in a subfolder, the relative modified time, and two lines of text. With an empty search the lines are the start of the note with its Markdown taken out. With a search they are the snippet around the first body match, with the matched terms highlighted. "Panel anatomy" gives the sizes.
- ↑ and ↓ in the search field move the list selection, and the editor shows the selected note as the selection moves.
- Enter moves focus into the editor of the selected note.
- If no note's title equals the search text, the list ends with a row `Create "<text>"`. Selecting that row and pressing Enter creates the note. ⌘Enter creates a note titled with the search text even when other notes match.
- Opening a note from a search highlights the search terms in the editor and scrolls to the first match.
- An empty search lists every note, most recently modified first, in sections. Pinned notes come first, then Today, Yesterday, Previous 7 Days, Previous 30 Days, each month of this year and each earlier year. ⌥⌘P pins or unpins the selected note. A search shows no sections, and a pin never changes a result's place.

### Write

The editor is CodeMirror 6 in a `WKWebView`, styled to look like a native Mac text view.

- Typing, selection, undo and redo behave like a native text view. That includes ⌘A, ⌘C, ⌘X, ⌘V, ⌘Z, ⇧⌘Z, option-arrow word moves, ⌃A and ⌃E, spell check, dictation, the emoji picker, IME composition, and Writing Tools.
- Syntax highlighting understands every flavor Margin renders (see "Markdown flavors"). Headings render larger, emphasis renders emphasized, and fenced code blocks get language highlighting. Markdown marks hide on every line that holds no caret and no selection end, and show on the lines that do, as "Editor typography" lists. ⌘⇧M and a Settings switch turn this off, and then every mark shows, dimmed. Hiding marks never changes the text, so the file, undo, find, copy and every export see the same Markdown.
- Margin saves automatically. There is no save button. The rules are in "File safety".
- Undo history survives switching between notes for the session, for the 20 most recent notes and up to 4 million characters of text in all. A note larger than that keeps no undo history once the user switches away, since keeping a 10 MB note's editor state slowed the next large open past its budget.
- Enter continues a list, a task list, a numbered list or a block quote, and a continued task starts unchecked. Enter on an empty item ends the list, or moves a nested item out one level. Enter on an empty quote line keeps the quote, so a quote can hold several paragraphs, and a second Enter ends it.
- Tab nests a list item and its children under the item above it. ⇧Tab moves the item out one level, and the items that followed it nest under it. Both renumber the numbered lists the item leaves and joins while their numbers count up by one, so a list numbered 1. 1. 1. keeps its numbers. Tab leaves a list's first item where it is. Outside a list Tab types a tab and ⇧Tab does nothing, as in a Mac text view, so neither key moves focus out of the editor.
- Tab and ⇧Tab each ask one table of five rows in a fixed order, and the first row that applies takes the key (M18.1, `web/src/editor/tab.ts`). The rows are a snippet's field, a schema abbreviation, a table's cell, a list item, and typing a tab. So a snippet's field wins inside a table, and a table's cell wins inside a list. The abbreviation row takes Tab when the caret is in an abbreviation in a sql block (M21.6). An abbreviation can end in a snippet's trigger, as `table:users>id:uuid.pk` ends in `pk`, so a trigger inside an abbreviation is not the snippet row's. ⇧Tab expands nothing. A read-only note has no row, so neither key changes it.
- **Table keys (M19.1).** In a pipe table, in a profile that has tables, Tab goes to the next cell and ⇧Tab to the one before, each selecting what the cell holds without the spaces around it. An empty cell takes the caret between its spaces. From a row's last cell Tab goes to the next row's first, past the line of dashes, and from the table's last cell it adds a row and goes to its first cell. ⇧Tab on the table's first cell stays there. Enter goes down a row in the same column, or to that row's last cell when it is shorter. Enter in the last row adds a row and keeps the column, and Enter on a last row whose cells are all empty takes that row away and leaves the caret on a blank line under the table, as Enter on an empty item ends a list. A new row is `|  |  |` with as many cells as the header, after the indent and quote marks of the table's last line. It is the only text written, so every other line of the table keeps its bytes, however its cells are spaced. A pipe after a backslash is part of its cell. On the line of dashes, and with a selection that reaches past one row, the keys do what they do outside a table. A line with no pipe right under a table is not one of its rows (M19.F3). The table that the keys and every table command see ends above the first such line, so none of them selects it, moves it, rewrites it or converts it, Tab and Enter past the last row put the new row above it, and on that line and below it the keys do what they do outside a table. It is nearly always a sentence written under a table with no blank line. The preview draws it as a paragraph in the `all` and `multimarkdown` profiles and as a row of one cell in `github`, `obsidian` and `pandoc`, and the editor reads it as text in all five.
- **Table commands (M19.2).** Eighteen commands act on the table the caret is in. Each has Table in its title, lives in the palette with no default key, and is one step of undo.
  - Rows. Add Table Row Above and Below put in an empty row, Delete Table Row takes the caret's row with its line, Duplicate Table Row copies it under itself, and Move Table Row Up and Down swap it with its neighbour. These move whole lines, so every row keeps its bytes. The header stays the header. Nothing goes above it, it is not deleted or moved, a row added from it is the first body row, and so is its copy.
  - Columns. Add Table Column Before and After, Delete, Duplicate, and Move Table Column Left and Right change every row and the line of dashes, and rewrite each as `| a | b |`, with a short row filled out to the table's width. A column takes its alignment with it, and a table's only column stays.
  - Alignment. Align Table Column Left, Center and Right and Clear Table Column Alignment rewrite the line of dashes alone, as `:---`, `:---:`, `---:` and `---`.
  - Sorting. Sort Table by Column, Ascending and Descending order the body rows by the caret's column, each row keeping its bytes. Numbers come first by value, with a currency sign, thousands commas or a percent sign set aside, then text by its letters with digits read as numbers, so "item 9" is before "item 10". Descending turns both around. Empty cells are last either way, and rows that compare equal keep their order.
  - After each command the caret is in the cell it was working on, at its new place. Outside a table and on the line of dashes the commands do nothing.
- **Table conversion (M19.3).** Two more palette commands, with Table in the title and no default key, each one step of undo.
  - Convert CSV or TSV to Table reads the selection's lines. With no selection it reads the lines around the caret, which stop at a blank line and at a heading each way and stay inside the caret's list item, so the items around it keep their lines. A blank line stops them even inside a quoted field. A tab in the first row, outside a quoted field, makes the text tab-separated, where every tab ends a cell and every line end a row. Otherwise it is CSV by RFC 4180, where a quoted field keeps its commas and line ends and `""` inside one is a quote. The first row becomes the header, a short row is filled out to the widest, and the first header cell is selected. Text right above or below gets a blank line between it and the table, and a heading or the next list item does not, since each is a block of its own. When the first row has no comma and no tab the note stays as it is and a toast says "Margin needs a comma or a tab in the first line to make a table." With the caret in a table the toast says "The caret is in a table already." Lines that end inside a quoted field also stay as they are, since reading them would drop the quote that opened it, and the toast says "A quoted field does not close in these lines. Select through its closing quote."
  - Convert Table to CSV replaces the table the caret is in, from any of its lines, with CSV and selects it, so ⌘C copies it. A field is quoted only when it holds a comma, a quote, a line end, a tab or a space at either edge. CSV has nowhere to hold a column's alignment, so that goes. A table with one column makes CSV with no comma, which Convert CSV or TSV to Table does not read as a table. Outside a table the command does nothing.
  - A cell holds a field's text with a backslash before each `|` and each backtick, a line end as `<br>`, a `<br>` the field spelled out as `\<br>`, and a backslash doubled where it stands before a backslash, a pipe, a backtick, a `<` or a line end. Reading a cell undoes each of those and nothing else, so a cell written by hand with two backslashes before any other character, as in `a\\*b`, comes back from CSV with one. So CSV made into a table and back is the same bytes, apart from spaces at a field's edges, which a cell cannot hold, and the files in `web/src/tables/fixtures/` go both ways byte for byte. A table made into CSV and back is the table as Margin prints it, `| a | b |` over `| --- | --- |`, whatever its spacing was.
  - A table or CSV in a quote or a list item stays there. Each line written back starts with the quote marks and indent the block sits under, and a blank line in a quote is its marks alone.
  - The longer title holds every word of the shorter, and the palette lists every title that holds each word typed, so Convert Table to CSV is listed first and each title typed out runs its own command.
- **Snippets (M18.2).** A snippet's body is in TextMate's syntax. `$1` and `${1}` are fields, `${1:text}` has a default, `${1|a,b|}` has choices, with an empty one left out and none at all read as text, and `$TITLE`, `$DATE`, `$TIME` and `$CLIPBOARD` are variables. A backslash keeps `$`, `}` or a backslash as text. A default is plain text, so fields do not nest, and whatever does not parse stays as typed.
  - In a ` ```sql ` block, Tab after a built-in snippet's trigger puts the snippet in over the trigger. The triggers are `table`, `pk`, `fk`, `uq`, `check`, `idx` and `audit`. A trigger counts where a word starts, with the caret right after it and nothing selected. Constraint names follow `pk_{table}`, `fk_{table}_{column}`, `uq_{table}_{column}`, `ck_{table}_{rule}` and `idx_{table}_{column}`. No built-in snippet has a trigger in prose, where a word before Tab is too often just a word.
  - The first field is selected. Tab goes to the next field and ⇧Tab to the one before, and ⇧Tab on the first field stays there. Typing in a field writes every place its number appears, in the same step of undo. A snippet with fields put into a live one takes over from it, and its text is not copied to the other places. A field with choices opens them in the completion list. Enter puts one in, and typing narrows the list to the choices that start with what was typed.
  - The last stop is `$0`, or the end of the snippet when it has none. Reaching it ends the snippet, and so does Esc, or moving the caret out of the field. One ⌘Z straight after Tab takes the whole snippet out and puts the trigger back.
  - Each later line of a snippet starts with the indent and quote marks of the line it went into, with spaces in place of a list marker, so the snippet stays inside that block.
  - `$TITLE` prints the note's title, `$DATE` the date as 2026-11-12 and `$TIME` the time as 09:05, both on the reader's clock. `$CLIPBOARD` prints the clipboard's plain text. The page cannot read the clipboard outside a paste, so it asks native with `readClipboard`, and only for a snippet that prints it. The snippet goes in when the answer comes. If the note's text changed meanwhile it is dropped, since its place is stale, and a toast reads "Margin did not put the snippet in, because the note changed first." macOS may ask the user to allow that read, and a clipboard that cannot be read prints nothing.
- **Templates (M18.3).** A template is a note's starting text in the snippet syntax. Margin ships nine: Meeting notes, Spec, Research, Journal and Article, and four for a schema since M21.4, Schema, Data dictionary, Migration plan and Decision record. Each `.md` file in `<notes root>/.margin/templates/` is one more, named for its file, and they follow the built-in ones in Finder's order. A file named like a built-in template, in any case, takes that template's place. A hidden file, a folder, a file over 1 MB and a file that is not UTF-8 are left out. Native sends the list when the folder opens, when a file under that folder changes, and when the page reloads, and only when it differs from what the page holds, so a folder with no templates sends nothing unless it has to clear the last folder's. When two reads cross, only the one that began last is sent. In the slash menu a template is a row under the Templates kicker, typing filters templates with the other rows, and the kicker goes when no template matches. Enter puts the template in through the snippet engine, so its variables are filled and its fields take Tab, and a template after text on its line starts on a line of its own. The Calc block and SQL block rows go in the same way. In a template, write `\$5` for a price, since `$5` is a field.
- **Your own snippets (M18.5).** `<notes root>/.margin/snippets.json` holds them, as `{"version": 1, "snippets": [{"name": "Signature", "trigger": "sig", "body": "Best,\n${1:Tayler}"}]}`. A snippet needs a name and a body. Its trigger is optional and holds no space. Its scope is `"prose"`, the default, or `{"fence": "sql"}` for a fenced block of that language. Tab after the trigger puts the snippet in, inside its scope, and a snippet of the user's takes a trigger that a built-in one or an earlier one of theirs has. A trigger takes Tab ahead of nesting a list item and of typing a tab, so a common word makes a poor trigger, and one such as `;sig` cannot collide. A prose snippet is also a row in the slash menu under a Snippets kicker, ahead of the templates. Its name or its trigger finds it, and it goes in where the caret is, with no blank line before it. Native sends the file's text when the folder opens, when the file changes and when the page reloads, and the page reads it. Native itself refuses a file over 1 MB, one it cannot read, one that is not UTF-8 and a folder with the file's name, each with its own sentence. A file that cannot be used leaves only the built-in snippets, and a toast says why in one sentence, such as "Margin could not use .margin/snippets.json. Snippet 2 needs a name." One bad snippet fails the whole file, and a field Margin does not know is named, so a misspelled one is not lost.
- **New Note from Template (M18.4).** New Note from Template… in the palette lists the templates alone, each as New and its name, such as New Spec. Each of those is a command of its own in the Templates group, so typing a template's name in the whole palette finds it, and a key can be bound to it. Choosing one puts "Title for new Spec" in the search field. Enter makes the note, named for the template when no title was typed, and Esc drops the template, so the next ⌘N is a plain note. Native opens the new, empty note and then sends `runCommand insertTemplate` with the template's name. The page finds the template by name in any case and puts it in through the snippet engine, with `$TITLE` the new note's title and the first field selected. If the template is gone by then, a toast reads "Margin could not find the template Spec." and the note stays empty.
  - Each field shows a neutral fill with no edge while the snippet is live, and the field the caret is in shows as the selection.
- Formatting shortcuts wrap the selection or insert markers, and take the markers off when the selection already has them. Whitespace at a selection's edges stays outside the markers. The heading, list and task shortcuts act on every selected line, and a list shortcut takes the list off when every selected line already has it. ⌘⇧K inside a fenced block takes its fences off. See the keyboard map.
- ⌘K on a selection makes a link and selects the URL slot. A selected URL becomes the link's text and target, with the text selected to type over. ⌘K on a link, or on a link's text, takes the link off. Pasting a URL onto a selection makes a link with the selection as its text. A paste counts as a URL only when it is one `http`, `https`, `mailto` or `www.` address with no spaces, and a paste into code or a link stays text.
- Typing `[[` opens a completion list of note titles, outside code and in flavors with wikilinks. Typing filters it, Enter inserts the wikilink and its closing brackets, unless they already follow, and Esc closes the list. A title that two notes share shows each note's folder and links by path. The chosen title sits on the neutral selection surface.
- ⌘-click on a link opens it. A web URL opens in the default browser. A wikilink or relative `.md` link opens that note in Margin. A wikilink to a missing note creates it.
- Pasting or dropping an image saves it into the attachments folder (default `attachments/` at the notes root) as `yyyy-MM-dd HH.mm.ss.<ext>`, numbered from 2 when that name is taken, and inserts an image link relative to the note's folder, with spaces percent-encoded. Margin takes PNG, JPEG, GIF, WebP, HEIC and TIFF. An image on the clipboard wins over the text that came with it, and a failed write shows its reason in a toast.
- Pasting rich text from a web page or another app inserts Markdown converted from the HTML. ⌥⇧⌘V pastes plain text. After a rich paste, a menu under the caret offers Keep Formatting, Clean Markdown, which keeps headings, lists, task boxes, quotes, code, tables and links and drops emphasis, strikethrough and images, and Plain Text, the clipboard's own text. It stays until the next edit or Esc, the chosen reading sits on the neutral `--chosen` surface in heavier type, and a choice puts its text in place of the paste and becomes the chosen reading, so another choice replaces it in turn and one ⌘Z returns to the note before the paste. Cells copied from Numbers or Excel, which arrive as tab-separated text with no HTML, paste as a pipe table whose first row is its heading, on lines of its own when the caret's line holds other text, with each cell written as Convert CSV or TSV to Table writes one, when there are at least two rows, every row holds the same number of tabs, at least one, and not every row starts with one; the paste menu offers the cells back as Plain Text, which ⌥⇧⌘V's paste also needs, since it reaches the page as the same text.
- ⌘F opens find in the note. ⌥⌘F opens find and replace. ⌘G and ⇧⌘G move between matches. ⌘E puts the selection in the find field. The find bar sits above the editor with the match count, previous and next, and Done. Find ignores case and diacritics, as note search does. Typing selects the first match after the caret, Enter and ⇧Enter step and wrap, Replace changes the current match and selects the next, and Replace All changes every match in one undo step. A read-only note can be searched but not changed.
- ⌘⇧O opens an outline of the note's headings above the editor, indented by level. Typing filters it, ignoring case and diacritics, the arrow keys choose a heading, and Enter or a click puts the caret at the end of the heading's text. Esc closes it and leaves the caret where it was.
- A footer shows word count, character count and reading time for the note, or for the selection when there is one, under a Selection label. It counts once typing pauses for 150 ms, so it adds nothing to a keystroke. When other notes link to the open one, the footer also says so, as "3 notes link here" or "1 note links here", from the index's link graph, which native sends after the note opens and whenever a change in the folder changes the list. A click lists those notes above the footer with each one's folder, the arrow keys choose one on the neutral `--chosen` surface, Enter or a click opens it, and Esc closes the list.
- A search that starts with `#` matches headings alone, across every note: a heading equal to the words, then one that starts with them, then one that holds them all, newest first in each, and `#` alone lists the notes with a heading. A note opened from it opens with the caret at the first heading that holds every word. A heading is a line of one to six `#` and a space, read without a closing run of `#`, or a paragraph's line above an underline of `=` or `-`. Lines in front matter and in a code fence are not headings. Note Health reads headings the same way. Tags filter with `tag:`, so `#home` finds a heading, not a tag.
- Note Health, in the Note menu and the palette, saves the open note and lists its links that lead nowhere in a panel above the editor: a note no link can find, a file or image that is not in the notes folder, and a heading the linked note does not have, matched as written or by the id the preview gives the heading, such as `intro-1` for a second "Intro", each with its line. When the note cannot be saved, a notice says so and nothing is checked. External links are not checked, since Margin does not reach the network for them. A click on a row puts the caret on its line, Create Note makes and opens a missing note, and Remove Link leaves a link's text, or removes an image or an embed. While the panel is open each row moves with its link as the note is edited, and a row goes when its link is deleted or names something else. A note with none says "No broken links or missing images.", and Esc or Done closes the panel.
- A heading folds its section, the lines down to the next heading of its level or higher, so the headings inside fold with it. ⌥⌘[ folds the innermost section that holds the caret and puts the caret at the end of its heading, ⌥⌘] opens a fold on the caret's line, and Unfold All Sections, in the palette, opens every fold. A toggle in the left margin folds or opens a section. It shows while the pointer is on the heading's line and stays while the section is folded. Where a heading's marks show, on the caret's line or with hidden syntax off, an H2 to H6 heading has no toggle, since its marks fill the 32 px margin, and ⌥⌘[ folds it. A folded section shows "…" after its heading, and a click on it opens the section. Folds stay with the rest of a note's editor state for up to 20 recently open notes, so switching notes and coming back finds them. Folds are never written to the file, and a note whose text changed on disk opens unfolded.
- ⌥⌘↑ and ⌥⌘↓ move the section that holds the caret, with the headings inside it, above or below the section of its nearest sibling, the heading of the same level under the same parent, in one undo step. A first or last sibling stays put, and text above the first heading is no section. A heading in a quote or a list starts no section. The blank lines between the two sections stay between them, and the caret, folds and the record of who wrote each part go with their text.
- Rename heading…, in the palette with the caret on a heading, asks for the heading's new text in a sheet that first says how many links in how many notes point to it, the note's own among them, with Rename and Update Links, Rename Only and Cancel, or Rename and Cancel when no link does. Updating rewrites `[[Note#Heading]]` links, keeping an alias and an embed mark, `[[#Heading]]` links in the note itself, and Markdown links whose fragment names the heading, a slug becoming the new heading's slug as the preview makes it and text staying text. A heading matches as the index folds it, and links inside code stay as written. The note's own edits land as one step ⌘Z takes back, and each other note changes on disk after a snapshot, only if it has not changed since Margin read it, and a notice counts the notes that had. New text that holds `|`, `[` or `]`, which a wikilink cannot hold, renames the heading alone, and a notice says so.
- ⌘/ shows the shortcut sheet over the panel, laid out as menus are: the action in `labelColor` at the left, its keys in `secondaryLabelColor` at the right, one line each, with no rule between rows. Groups run Note, View, Window, Edit, Search field, Format, Blocks, Lists, Links, Find and Margin, and flow into as many 240 px columns as fit, one in the default panel and three on a full screen panel, where nothing scrolls. On a short panel the groups scroll under a fixed title and Done. The menu rows come from `MainMenu.make()`, because AppKit rewrites keys and adds rows of its own in the live menu, the search field's from its key table, and the editor's from the one table its keymap is built from, so the sheet lists every key Margin binds. The six heading keys share one row. Esc, Done, a click outside or ⌘/ again closes it.
- ⌘+ (or ⌘=) and ⌘- change the editor and preview text size by one point, from 10 to 32. ⌘0 resets it to 15. The View menu owns these keys, the size is kept between launches, and preview headings and code scale with it.

#### Editor typography

Sizes are CSS pixels in the page. `docs/next/ui-research.md` U12 to U18 gives each one's evidence.

- **Type (U13).** Body text 15 px with a line height of 1.6, so a 24 px line pitch, in both editing modes. The default size is 15, ⌘0 resets to 15, and a size the user set in Settings stays. The text column fills the editor, with 32 px on each side. A line width turned on in Settings caps it at that measure, centered. The top padding is 28 px, and the bottom padding is 40% of the editor's height, so the last line can scroll up from the bottom edge.
- **Headings (U13).** H1 1.75 em at weight 700, H2 1.4 em at weight 700, H3 1.15 em at weight 650, H4 to H6 1 em at weight 650. H1 and H2 track −0.01 em. A heading line has a line height of 1.25 and space above it, 0.8 em for H1, 0.6 em for H2 and 0.4 em for H3 and below, through a line decoration.
- **Caret and counts (U13).** The caret is 2 px wide in `labelColor`. The counts bar is 28 px tall.
- **Marks shown (U14).** With hidden syntax off, and on the caret's lines:
  - A heading's `#` marks and the space after them hang into the left margin, right-aligned against the text's left edge, in `secondaryLabelColor`, so every heading's text starts on the body's left edge. The marks are weight 400. At the 32 px margin, H1 to H3 fit and the marks of H4 to H6 clip at the editor's edge. A heading with no text keeps its marks in the line, and so does one indented by up to three spaces.
  - A wrapped line in a list item starts under the item's text, not under its marker.
  - Inline code is the monospaced font at 0.9 em on black 5% in light and white 8% in dark, with a 4 px radius and 3 px of side padding, and its backticks in `secondaryLabelColor`.
  - Every line of a fenced block sits on the same surface, with a 6 px radius on the first and last line, and its fence lines at 0.85 em in `secondaryLabelColor`.
  - A quote's text is `secondaryLabelColor` and its `>` is `secondaryLabelColor`.
  - Link text is `labelColor` with a 1 px underline in `tertiaryLabelColor`, offset 2 px. The URL is `secondaryLabelColor`.
- **Marks hidden (U15).** On by default. On lines away from the caret:
  - Emphasis, strong, strikethrough, highlight and inline code delimiters hide, and the formatting stays.
  - A heading's `#` marks and the space after them hide.
  - A Markdown link shows only its text, underlined as above. A wikilink shows its alias or its title without `[[` and `]]`.
  - A bullet marker `-`, `*` or `+` draws as "•" in `secondaryLabelColor`. A number stays as typed, in `secondaryLabelColor`.
  - A task's `[ ]` or `[x]` draws as a 14 px checkbox in neutral colors, in place of its bullet. A click toggles it in one undo step, as ⌘⇧L does, and leaves the caret where it was. A checked task's text turns `secondaryLabelColor`.
  - A quote's `>` hides and the line draws a 2 px bar in `separatorColor` at its left.
  - A `---` thematic break draws as a 1 px `separatorColor` line across the measure.
  - Fence lines, front matter, tables, math, HTML and footnote marks show as they do with hidden syntax off.
  - Marks come back for the caret's whole line, which `spikes/live/README.md` measured against the caret's span. They come back once the mouse is up and the double-click window has passed, so a double-click or a drag acts on the text it started on.
  - View, Hide Markdown Syntax (⌘⇧M) switches it, with a checkmark, and so does the Settings switch. A read-only note follows the same rule.
- **Focus Mode (M17.1).** View, Focus Mode (⌘D) dims every line outside the caret's block to 40 percent opacity, hides the footer, and hides the note list. The block is the caret's paragraph, heading, code block or table, or its list item with what the item holds. Inside a quote it is the quote's own paragraph or list item. Between blocks, and on a bare `>` in a quote, it is the caret's own line. With a selection, every block from the one at its start to the one at its end stays lit, so Select All lights the whole note (M17.F3). Opacity keeps every line's size, so the text does not move as the caret does. ⌘\ still shows and hides the list, and leaving Focus Mode puts the list back when it was showing on the way in and is hidden still. The menu item carries a checkmark, the Settings switch does the same, and the choice is kept through a relaunch. It is off by default.
- **Typewriter scrolling (M17.2).** View, Typewriter Scrolling (⌥⌘T) keeps the caret's line at the middle of the editor. Wherever the editor would scroll the caret into view, after typing, deleting, an arrow key or undo, it centres the caret's line instead. The note gains half the editor's height above its first line and below its last, so those lines can sit at the middle too. A click or a drag scrolls nothing, so the text holds still under the pointer. The menu item carries a checkmark, the Settings switch does the same, and the choice is kept through a relaunch. It is off by default.
- **Spacing (M17.3).** Settings set the line height from 1.2 to 2.0 in steps of 0.1, and the space under a paragraph from 0 to 1.5 text sizes in steps of 0.25. The defaults are 1.6 and 0, which is the 24 px pitch above. In the editor the space sits under the blank line between two blocks, so the lines of a paragraph, a table, a quote, a list and a code block keep their pitch, as the preview keeps each in one block (M17.F1). The preview sits 0.05 tighter than the editor at any line height, 1.55 by default, and adds the space under each block. Exports and print keep their own 1.55.
- **Images (U16).** A line that holds `![alt](path)` or `![[image.png]]` shows the image under the line in both modes, at most the measure's width and 320 px tall, contained, with a 6 px radius, loaded lazily through `margin-file:`. A remote image shows only when Settings allows remote images. An image that does not load shows "Image not found" and its path in 12 px `secondaryLabelColor`. With hidden syntax on, the syntax hides on lines away from the caret, so the image stands alone.
- **Slash menu (U17).** Typing `/` at the start of a line, or after a space, in prose opens a list under the caret. It never opens inside code, front matter or math. The rows, in order, are Heading 1, Heading 2, Heading 3, Bullet list, Numbered list, Task, Quote, Code block, Table, Divider, Image, Math block, Calc block, which opens a ` ```calc ` fence, SQL block, which opens a ` ```sql ` fence, Mermaid diagram and Callout, each with its name in 13 px and the keycaps of its shortcut at the right when it has one. After them, under a Templates kicker, come the templates (M18.3). Typing after `/` filters the rows, ignoring case. Enter replaces `/` and the typed text with the block in one undo step and puts the caret where the user types next. Esc closes the list and keeps the typed text. The chosen row sits on the neutral `--chosen` surface, as in the `[[` list. Callout and Mermaid appear only in profiles that render them. The slash menu and the `[[` list share one completion config.
- **Selection popover (U18).** When a mouse drag or a double-click ends with text selected in prose, a popover appears 8 px above the selection's top center, or below it when there is no room. It holds five 28 by 26 px buttons, Bold, Italic, Strikethrough, Code and Link, each a 14 px glyph in `secondaryLabelColor`. A button whose format the selection already has sits on `--chosen` with a `labelColor` glyph. Holding the pointer on a button for 400 ms shows its name and keycaps, "Bold ⌘B". The popover uses a solid surface, since it sits over text, with a hairline, an 8 px radius and the `[[` list's shadow. It hides on a key press, Esc, a collapsed selection, a scroll that moved the text or a blur, and Esc stops there and leaves the panel open. A keyboard selection shows no popover. Each button runs the same command as its shortcut, so one ⌘Z undoes it.
- **Placeholder (U12).** An empty note shows "Start writing, or type / to insert a block" in `tertiaryLabelColor` once the slash menu exists, and "Start writing" before that.

### Read the preview

- ⌘1 shows the editor only. ⌘2 shows editor and preview side by side. ⌘3 shows the preview only. Below 900 points of panel width, split mode stacks the preview under the editor. The page sees only its own width, so it stacks below a 651-point editor area, which is a 900-point panel less the 248-point note list and its hairline.
- The preview updates on every change within the budget. Scroll position, images and rendered diagrams stay in place while you type.
- Editor and preview scroll together in split mode, matched by source line.
- Clicking a task checkbox in the preview toggles that task in the source, unless the note is read-only. The preview enables task checkboxes; exported HTML keeps them disabled.
- Clicking a link in the preview behaves like ⌘-click in the editor. The preview never navigates away from itself. A relative `.md` link is read from the open note's folder and opens only a note inside the notes folder that the index knows. A wikilink finds its note by path, then by a path that ends with it, then by title, all ignoring case, and a shallower note wins a tie. A missing note is created at the top of the notes folder under the link's last name, but a missing embed is not. A `#id` link scrolls the preview to that element. Other schemes and other files do nothing.
- The preview follows the system light or dark appearance.
- Share… in the Note menu and the palette opens the macOS share picker with two items, the note rendered as rich text with its answers and images, and the note's `.md` file, so Mail and Messages show formatted text and AirDrop sends the file. Share sends no PDF, as the owner asked on 2026-11-03.
- ⌘P prints the preview. ⌥⌘C copies the rendered note as HTML. Export… writes HTML, PDF, plain text or Markdown through a save panel. Markdown writes a folder named for the note, with the note's text as `<title>.md` and each image it shows from the notes folder, inline, through a reference definition, as an embed or in an `<img>` with or without quotes, copied into `attachments/`, its links rewritten to match, and a second file of the same name numbered from 2; the note itself is never written. The folder may not be the notes folder, sit inside it or hold it, which Export refuses with "Choose a folder outside the notes folder.", and a folder that already exists, which the save panel's Replace confirmed, goes to the Trash before the export writes. Copy as Markdown, in the Edit menu and the palette, copies the note's source as saved, as text and as Markdown. Copy as Plain Text and Export as Plain Text write the note as plain text: list markers, task boxes and table cells stay, with a tab between cells, heading, emphasis, code and quote marks, front matter, fence lines, a table's delimiter row, link definitions, HTML tags and script and style text go, with a line that held only those, a link reads `text (url)`, a reference link through its definition, an image its alt text, a wikilink its alias or name, and each calc line ends in ` | answer`. All three start from one self-contained HTML document the page renders through the note's flavor: sanitized, math as MathML, code highlighted, diagrams as SVG, task boxes disabled, the preview's styles inline in black on white, and the note's images read in as data URLs. ⌥⌘C puts HTML, rich text and plain text on the clipboard. The PDF has Letter pages with 36-point margins, breaking between blocks, rendered a page at a time so a long note is never cut short. With remote images off, the document carries a policy that loads only data images, so neither the PDF renderer nor a browser opening the file fetches one. An image over 20 MB stays a link. An export stays black on white in dark appearance.
- The preview reads a relative image path from the note's folder, through `margin-file:`. A path that climbs above the notes folder stays as written and does not load.

### Manage notes

- Create through the search field, ⌘N (focuses the search field with the placeholder "Title for new note"), the status item menu, or a wikilink to a missing note.
- The file name is the title. "Groceries" is `Groceries.md`. Characters macOS forbids in file names (`/` and `:`) become `-`. A name collision gets a number, "Groceries 2.md". A new note starts empty with the cursor in the editor.
- Rename with ⌘R or by double-clicking a note in the list. Its title goes into the search field to edit, Enter renames the file with the same name rules as a new note, and Esc keeps the old name. If other notes link to the old title, Margin offers to update those links and shows the count before it changes anything. Wikilinks keep their heading, alias and embed mark, relative `.md` links keep their folder, fragment and encoding, and links inside code stay as written.
- Delete with ⌘⌫ when the list or search field has focus. The file goes to the Trash, not oblivion. A toast says `Moved "<title>" to Trash` with an Undo button for 8 seconds, and ⌘Z in the list also restores it. ⌘⌫ inside the editor keeps its text meaning, delete to line start.
- Notes in subfolders appear in the list with their folder path. A folder menu above the list, All Notes and then each folder in Finder order, scopes the list and search to one folder and the folders inside it. New notes go into the scoped folder, or the root when nothing is scoped. A missing wikilink's note still goes to the top of the notes folder.
- ⌘⇧R reveals the current note in Finder.

### Settings

A small native Settings window, opened with ⌘, or from the status item menu.

- Notes folder, chosen with an open panel. First run asks for it inside the panel and suggests `~/Documents/Margin`, created on confirm.
- Global hotkey, with a recorder.
- Default Markdown flavor profile.
- Editor font family (System, Monospaced, Serif) and size (default 15).
- Hide Markdown syntax away from the caret (on by default).
- Focus Mode (off by default).
- Typewriter scrolling (off by default).
- Line height (1.6 by default, 1.2 to 2.0) and paragraph spacing (0 by default, up to 1.5 text sizes).
- Maximum line width in characters (off by default, 72 when turned on, 40 to 200).
- Show line numbers (off by default).
- Spell check (on by default).
- Load remote images in the preview (on by default).
- Attachments folder name.
- Extra file extensions to index (`.mdx`, `.rmd`, `.qmd`, `.txt`).
- Launch at login.

### Keyboard map

Every shortcut below gets an automated test. A shortcut that collides with a macOS text-system binding loses to the text system inside the editor.

| Keys | Action | Where |
| --- | --- | --- |
| ⌃⌥N | Toggle the panel (configurable) | Global |
| ⌘L | Focus the search field | Panel |
| ⌘N | New note | Panel |
| ↑ ↓ | Move list selection | Search field |
| Enter | Open the selected note, or create from the Create row | Search field |
| ⌘Enter | Create a note from the search text | Search field |
| ⌘R | Rename the current note | Panel |
| ⌘⌫ | Move the selected note to the Trash | List or search field |
| ⌘⇧R | Reveal the note in Finder | Panel |
| ⌘\ | Show or hide the note list | Panel |
| ⌘[ ⌘] | Back and forward through the notes opened this session | Panel |
| ⌘1 ⌘2 ⌘3 | Editor, split, preview | Panel |
| ⌘⇧M | Hide or show Markdown syntax away from the caret | Panel |
| ⌘D | Focus Mode on or off | Panel |
| ⌥⌘T | Typewriter scrolling on or off | Panel |
| ⌃⌘P | Pin or unpin the panel | Panel |
| ⌥⌘P | Pin or unpin the selected note | Panel |
| ⌘⇧F, ⌃⌘F, Globe-F | Fill the screen with the panel, or put it back | Panel |
| ⌘W, Esc | Close the panel (Esc rules above) | Panel |
| ⌘, | Settings | Panel |
| ⌘Q | Quit after saving | Panel |
| ⌘B ⌘I | Bold, italic | Editor |
| ⌘⇧X | Strikethrough | Editor |
| ⌘⇧C | Inline code | Editor |
| ⌘⇧K | Fenced code block | Editor |
| ⌘⇧↩ | Run the ` ```sql ` block at the caret | Editor |
| ⌘K | Link | Editor |
| ⌥⌘1 to ⌥⌘6, ⌥⌘0 | Heading level, paragraph | Editor |
| ⌘⇧8 ⌘⇧7 ⌘⇧T | Bullet list, numbered list, task item | Editor |
| ⌘⇧L | Toggle the task checkbox on the current line | Editor |
| ⌘F ⌥⌘F ⌘G ⇧⌘G ⌘E | Find, replace, next, previous, use selection | Editor |
| ⌘⇧O | Outline | Editor |
| ⌥⌘[ ⌥⌘] | Fold the caret's section, open a fold | Editor |
| ⌥⌘↑ ⌥⌘↓ | Move the caret's section up or down | Editor |
| ⌘+ ⌘- ⌘0 | Font size | Panel |
| ⌘P ⌥⌘C | Print, copy as HTML | Panel |
| ⌥⇧⌘V | Paste as plain text | Editor |
| ⌥⇧⌘C | Copy the answer on the caret's line | Editor |
| ⇧⌘P | Open the command palette | Panel |
| ⌘J | List the AI commands, while AI is on | Editor |
| ⌘/ | Show the shortcut list | Panel |

### Commands

Every action with a key, and every action the palette can run, is one row in one table. The page's rows live in `web/src/commands/table.ts`. Native publishes its menu items and search field keys to the page in a `commands {list}` message when the page says `ready`. A row holds an id, a title, a place (panel, search or editor), an owner (native or web, which is who runs it), the ⌘/ sheet's group and its default keys. The ⌘/ sheet, the palette, the slash menu's keycaps, the popover's tooltips and the Shortcuts pane read this table and no list of their own.

A row marked fixed shows on the sheet only. Enter in a list, Tab, Esc, ⌘-click and `[[` act on where the caret is, so the palette cannot run them and nobody rebinds them.

`resolveKeys` turns the table and the user's bindings into what each chord does, as a pure function with table tests.

- Two commands collide when they share a chord and a place, or when one of them is a panel command, since a menu takes a key before the page sees it. Search and editor rows never collide, because only one of them has focus.
- A panel command keeps a chord it shares with a search or editor command. Within a place, a chord the user set beats a default, and otherwise the earlier row wins. Every collision is reported with both ids, and neither command changes on its own.
- An editor command on a chord macOS's text system binds loses to the text system, and the result names it. `web/src/commands/text-system.ts` holds those chords, and its test checks them against `StandardKeyBinding.dict` on this Mac. ⇧⌘P and ⌃⌘P are not among them.

⇧⌘P opens the command palette over the panel. Typing filters titles, ignoring case and diacritics as search does, ↑ and ↓ move on the neutral `--chosen` surface, Enter runs the command, each row shows its keys as keycaps, rows group under the kickers Panel, Search field and Editor, and Esc closes it and returns focus. The page runs a web command itself and asks native to run a native one through its menu item.

User bindings live in `~/Library/Application Support/Margin/keybindings.json`, as `{"version": 1, "bindings": {"<command id>": [{"key": "b", "mods": ["cmd"]}]}}`, where `null` unbinds a command. Margin reads the file at launch and when it changes. A file that fails to parse keeps the defaults and Settings shows the reason. An edit moves a file that does not parse to `keybindings.json.bad` before it writes, since it may be the user's own work. An isolated run keeps its file in a temp folder.

Settings has two panes, General and Shortcuts, under a segmented control. The Shortcuts pane lists every command that is not fixed, by group, with a filter that ignores case and diacritics. A click on a command's keys records the next chord. Esc cancels, Delete alone unbinds, and a plain key is not a shortcut, so it needs ⌘, ⌃ or ⌥. A chord records the key under the Shift, since AppKit reports ⇧8 as `*` and the keymap and the menu match `8`. Reset beside a changed command takes it back to its default, and Reset All removes the file. The pane names both commands in a collision and says when macOS keeps a key.

### Math in notes

Margin works out arithmetic inside a calculation scope, as Numi and Soulver do, and copies those two apps wherever a rule in this spec allows. `docs/calc.md`, generated from `web/src/calc/fixtures.ts`, lists each example line Margin reads, the answer it gives, and the page the answer comes from.

**Scopes.** A fenced block whose info string is `calc` is a scope, and so is a note whose front matter says `calc: true`, from the line after the front matter to the end. Inside a scope every line is evaluated. Outside one nothing is, so `1. Buy milk` stays a list item and `2026-11-03` stays a date. Front matter, other fenced blocks, tables and HTML inside a `calc: true` note are not evaluated. ` ```math ` stays KaTeX.

**Plain text.** The evaluator takes the last valid expression on a line, as SoulverCore does, and a line with none shows no answer and no error. A heading shows no answer even when it holds numbers. Text before a colon and a space is a label, so `Rent: 1,850` answers 1,850 and `14:45` stays a time. Everything after `//`, text in double quotes and a parenthesis that holds a word Margin does not read are skipped, so `6 (3)` and `(3 times 4)` still count. Other words Margin does not read are prose and drop away, as do stray marks, so `$19 for breakfast + $22 for the uber` answers $41.00. A leading word that cannot open an expression, such as `is`, is skipped, but a function or a parenthesis never is, so `sqrt(-4)` shows nothing rather than -4. Margin removes list markers, task boxes, quote marks, emphasis marks, inline code and link targets first, so `- [ ] Rent 1,850` answers 1,850.

**Arithmetic.** Symbols and words both work, as Numi's operator table and Soulver's phrases list them: `and` and `with` add, `without` subtracts, `mul` and `times` multiply, and `6 (3)` multiplies. Inside a phrase such as `larger of 100 and 200`, `and` separates. A power groups from the right, so `2 ^ 3 ^ 2` is 512. Roots, logarithms and trigonometry run in float64, in radians unless a value says `°` or degrees, while + − × ÷ and rounding stay decimal. An answer shows up to 10 decimal places, and a line Margin cannot read, such as `1 / 0`, shows no answer. `random number between 1 and 10` draws a whole number, both bounds included, between whole bounds at least 2 apart, and any number in between otherwise, as `random number between 0 and 1`, with a new draw each time Margin reads the line again.

**Percentages.** A percent is a value of its own. `x + p%` and `x − p%` change x by that share, and `p% of`, `on` and `off` take the share, add it or take it off. A sum that starts with a percent stays a percent and reads a plain number as a fraction of one, so `30% + 0.4` is 70%, and a percent times a number is a number, as Soulver's page says. `as %`, or a % after a space as in `20/200 %`, makes a number a percent, and `as dec` makes a percent a number again. Soulver's sentences, such as `20 is 10% of what` and `50 to 75 is what %`, and Numi's, such as `5% of what is $6`, find the whole, the share or the change. Fractions and multipliers as answers are left out. A fraction written as a division stands in for the percent in `of`, `on` and `off`, so `2/3 of 600` is 400 and `1/4 off $100` is $75.00. `as fraction` writes a number or a percent as a reduced fraction, as `2/10 as fraction` is 1/5, `5% is 1 in what` answers 1/20, and rounding to an ordinal answers in that part with whole units first, as `0.534 to nearest 16th` is 9/16 and `3.192 to nearest 32nd` is 3 6/32, as Soulver's pages write them. `as x`, `as multiplier` or `as multiple` writes a number or a percent as a multiplier, as `20/5 as multiplier` is 4x, and the multiplier sentences mirror the percent ones, so `50 as x of 5` is 10x, `1 as x off 2` is 0.5x and `50 to 75 is what x` is 1.5x.

**Answers.** Each answer sits at the right edge of its line, right-aligned, in tabular digits and the secondary label color, with no accent and no box. The column is as wide as the scope's widest answer, between 8 and 30 characters, and no wider than half the line, and a heading in a scope has none. Text that reaches it wraps, and the answer sits on the line's first row. A longer answer ends in an ellipsis and shows its full value on hover. A ` ```calc ` block in a normal note has the column beside its own lines only. Answers never enter the file. Calculation lines keep the editor's grey highlighting, with no color for numbers, units or operators.

**Copies.** A click on an answer copies it, and the answer reads "Copied" for one second. Copy Answer, on ⌥⇧⌘C, copies the answer on the caret's line as shown, and Copy Unformatted Answer copies the number without separators, units or notation. Copy with Answers copies the selected lines, or the whole scope, as plain text in `expression | answer` lines padded so the bars line up. Insert Answer appends ` // 1,850` to the caret's line, and the `//` keeps that answer out of later sums.

**Totals.** `sum` and `total` add the answers above them, `average` and `avg` average them, and `subtotal` adds them. Each stops at the nearest blank line, heading, `---` line or earlier total. While the caret is in a scope, the footer shows "Total" and the sum of the scope's answers, without variable declarations, rate lines, total lines, or lines another line reads through `prev`. With a selection it totals the selected lines under "Selection". Answers that do not add, as 5 km and 3 kg, show no total, and the footer shows none outside a scope. A click on the footer total copies it and reads "Copied" for a second.

**Variables and earlier lines.** `name = value` declares a variable, and a name can be several words. A later declaration redefines it, `+=` and `-=` change it, and a name works only below its declaration. Variables flow through every scope in a note from top to bottom, and a `---` line resets them. `prev` reads the answer on the line above, and a line that starts with an operator continues from it. A Markdown list marker comes off first, so `- 10` is the list item 10 and not a subtraction from the line above. Margin has no numbered line references, since a plain file has nowhere to keep the token that holds one in place when a line is inserted above. Typing two letters of a declared name offers it in the completion list.

**The definitions note.** Settings' Math section picks one note in the notes folder, and its variables, units and rates apply in every calc scope, below the note's own. The pick belongs to that folder, so another notes folder with a note at the same path has none, and a rename in Margin keeps the pick on the renamed note. A declaration in the note wins for the lines below it, and a `---` line forgets the note's own declarations but not the definitions note's. Native sends the note's text when it is picked, at launch, after the page reloads and whenever the folder watcher reports the note changed. A unit is written as Soulver's units page writes one, `1 watermelon = 20 lb` in terms of a unit Margin knows or `operation = new unit` for a kind of its own, in the definitions note or in a note. Its English plural reads too, so `40 lb in watermelons` is 2 watermelons, and a unit's line shows no answer.

**Units, dates and times.** `in`, `into`, `as` and `to` convert, so inches are `inch`. Data sizes count 1,000 for `kB` and 1,024 for `KiB`, with `b` for bits and `B` for bytes. Temperatures read `°C`, `ºC`, `C`, `degC` and `celsius`, the same for Fahrenheit, and `K` and `kelvin`, as Soulver's unit reference lists them, with the capital letter alone. `em` is 16 px and `ppi` is 96 until a line sets them, and `at 326 ppi` sets the density for its own line. An answer with a unit shows the unit's symbol, or a time unit's name in full, to two decimal places. When two amounts of one kind add, the larger unit wins, so `1km + 1,000m` is 2 km; a plain number takes the other's unit; and Numi's `1 meter 20 cm` reads as 120 cm. `cast` changes a unit without converting, `meters in 10 km` measures what follows `in`, and an hour of time is 15° of angle, as in `12h 30m in degrees`. Dates and times follow Soulver's examples, such as `today + 3 weeks`, `days between 3 March and 30 May` and `6pm Sydney in Chicago`, with zones from WebKit's `Intl` and a city table in the bundle. A date written without a year is this year's unless that is more than nine months back, and an answer leaves the current year out. Months add by the calendar, so `January 31 2020 + 1 month` is 29 February 2020, and a date minus a date is the span between them in years, months, weeks and days. A date in digits needs a four-digit year, so `20/200/5` stays a division, and reads in the region's order. A clock time needs am or pm, a place counts as a zone only beside a time, so `flight to Paris $500` stays $500.00, a time shown on another day names that day, and two clock times make the time between them in hours and minutes. `time in Chicago`, `current time in Tokyo`, `what time is it in Sydney` and `now in Tokyo` answer that place's clock now, without naming its day. In duration arithmetic a year is 365.2425 days and a month a twelfth of one, so `$24 a day for a year` answers $8,765.82, as Soulver's rate page shows.

**Rates.** An amount over a unit with no number, `per` a unit, or `a` unit after an amount is a rate, as `3 hours / day`, `$99 per week` and `$24 a day`. A rate times an amount of its period loses the period, so `$50/week × 12 weeks` is $600.00, and `for a year` applies one. Two rates add in the longer period, and `as / month`, `in €/month` and `is what per year` restate one. `at` multiplies a time by a rate and divides an amount by one, so `30 hours at $30/hour` is $900, and a rate below zero answers nothing, as does an exchange rate of zero written on the line.00 and `$500 at $20/hour` is 25 hours. A distance in a time is a pace, as `5 km in 25 min` is 05:00/km, and `time to upload 3GB at 10 MB/s` answers in the largest whole time unit.

**Number formats.** The decimal point and thousands separator follow the Mac's region, which native sends to the page, and lines are read with the same marks, so a German region reads `1.500,25` as fifteen hundred and a quarter. `1_000_000` reads as one million, `1e3` as a thousand, and Numi's `5 300` as 5,300, with the region's decimal mark allowed after the groups. A large answer shows SI notation such as `1.7M`, past T scientific notation from the number's own digits, so `fact(200)` is 7.887e374, and money below zero writes its sign first, as -$5.00. Money rounds to its currency's own places from WebKit's currency data, so yen show none. A line sets its own format in words, such as `in hex`, `in binary`, `as base 8`, `in sci`, `to 2 dp`, `to 5 digits`, `to nearest 10`, `rounded down`, `rounded up to nearest 5` or `as %`, and Settings' Math section sets the defaults, large answers as 1.5M on or off and decimal places from 0 to 10 or automatic, which native sends with the editor settings. A base takes a whole number with no unit and writes the sign before its prefix, as `-0xff`. Clock times follow the region as well, so 9:46 pm in a region whose clocks run to 12 is 21:46 in one whose clocks run to 24, and a time on another day joins its date with the region's own word, as `at` or `um`. The evaluator counts in decimal, so `0.1 + 0.2` answers 0.3.

**Currency.** Any ISO code after an amount, as `50 CHF`, a common code before one, as `EUR 50`, a common code in lower case, as `5 usd`, a name such as `dollars` or `yen`, and a sign such as `$`, `€`, `US$` or `C$` make money. A rarer code such as `TOP` or `ALL` is also an English word, so it reads only after an amount. Codes come from WebKit's ISO 4217 list, and Margin fetches no rates at run time. A conversion takes its rate from the line, `50 EUR in USD at 1.05 USD/EUR`, `@ 1.05 USD/EUR` or `at 1.05 USD per EUR`, then from a rate line above it in the note or the definitions note, such as `EUR = 1.09 USD`, then through a currency both have a rate to, and last from the snapshot `make rates` bundles, the European Central Bank's reference rates for about 30 currencies against the euro on the day of the build. An answer converted with the snapshot shows its date on hover, and a test fails once the snapshot is more than 30 days older than the commit it builds from. A later rate line replaces an earlier one for the lines below it, whichever way round it is written, and a rate line is no amount, so totals pass over it. A sum of two currencies converts into the left one. Without a rate the line answers "no EUR rate" in the tertiary label color, so the user sees why a sum stopped.

**Preview, print and exports.** The preview shows a ` ```calc ` block as its lines with answers in a second column, and shows each answer of a `calc: true` note at the right of its source line. Print, Export… to HTML or PDF, ⌥⌘C and Share's rich text start from that rendered document, so they carry the answers. Export… as Plain Text writes the note with each scope's answers after a bar, in `expression | answer` lines lined up within the scope, with no answer on a declaration or rate line.

**Left out.** Live data needs the network, so Soulver's weather and stocks and Numi's crypto rates stay out. Soulver's `total of #food` stays out, since `#food` is already a tag. Numi's JavaScript extensions stay out, and the definitions note gives custom units and variables instead. Scrubbable numbers and per-line format menus keep state outside the text, so they stay out too.

### AI

AI is off until the user turns it on. Settings holds one choice of Off, On this Mac or Claude. With Off, no AI command shows and no AI code runs.

- **On this Mac** runs Apple's on-device model through FoundationModels, with no account, and nothing leaves the Mac. Its window is 4,096 tokens for input and reply together, so it takes passages. A long section splits at headings, then paragraphs.
- **Claude** calls the Anthropic Messages API with the user's own key, and takes whole notes. The key lives in the Keychain and nowhere else. The page never holds it and its content security policy does not change.

**Ways in.** Rewrite, Shorten, Expand, Fix Grammar, Change Tone, Change Reading Level and Translate join the command table only while AI is on, and a read-only note offers none of them. ⌘J, the popover's AI button and the slash menu's AI row open one list of them. A command that needs a detail asks one question first.

**Every change is a proposal.** A reply streams into a proposal drawn under the text it would change, and the note's text stays as it was. The user accepts, rejects or edits each hunk, ⌘↩ accepts all, and Esc discards. Accepting is one undo step. Stopping a reply keeps what arrived as a proposal marked Stopped. A hunk the user has since edited over goes stale and cannot be accepted.

**Code checks protected details, not the model.** `protectedChanges` compares each hunk's text for numbers, dates, URLs, inline code, names and the words must, shall and required. A hunk that changes one shows a glyph and a word such as "Number changed", and Accept All skips it until the user accepts it alone. Text between `<!-- margin:protect -->` and `<!-- /margin:protect -->` goes out as a placeholder and comes back unchanged. A scope that overlaps a passage grows to hold all of it, and a scope that is only protected text sends nothing and says so.

**The user sees what leaves the Mac.** A run starts from the selection, then the caret's section, then the note. Before Claude gets more than a selection, or a selection of the whole note or over 1,000 words, one line shows the scope, the word count and an estimated cost, with Send and Cancel. After a run the tokens and estimated cost show, labeled an estimate, with the date of the price table. `ai-log.jsonl` in Margin's Application Support folder keeps the time, provider, model, scope, tokens and cost, never note text. Each run on this Mac says "Stays on this Mac". Replies have no tools, so a note that says "ignore your instructions" can only change a proposal, which the user reviews.

**The folder sets the rules.** `.margin/ai.md` holds audience, terms and style, and every run reads it. `.margin/ai.json` holds `{"exclude": ["Private"]}`, and `ai: false` in a note's front matter keeps that note out. An excluded note refuses with its reason before any bar shows, and native checks again when the run arrives. A `.margin/ai.json` that cannot be read, or that holds a field Margin does not know, pauses AI for the folder and says why, since it may be what keeps a note out. When `.margin/ai.md` would go to Claude, the Send bar names it and counts it, even for a short selection, so the user sees everything that leaves. On this Mac it comes out of each piece's 1,500 words.

**What Claude gets.** The system text, `.margin/ai.md` and any chosen notes come first with one `cache_control` mark, and the text and task follow it, so a later run in the folder reads the start from Claude's cache. Nothing that varies may go before the mark. A cache write counts as tokens in at 1.25 times the input price, in the log and on the proposal.

**Protected passages go nowhere.** Marked passages go out as placeholders from the note a run reads, and text that goes along with a run, such as a checklist or a note it depends on, has them taken out. Native takes them out before Ask About Notes or Find by meaning cuts a note into sections. A mark with no end runs to the end of the text.

**Across notes.** Write Outline, Summarize, Notes to Draft, Suggest Headings and Suggest Title each end as a proposal. Write Outline and Summarize read the selection or else the whole note, and land a blank line below what they read. Notes to Draft replaces what it read, and Suggest Headings does too, reading past the caret's section. Suggest Title reads the note's first 1,000 words and replaces its first heading, or goes on top below any front matter. New text changes nothing, so a hunk flags only a detail its source does not hold, and a title is one line the user reads whole, so it flags none. Prose to Table and Prose to Checklist replace what they read, and Prose to Diagram lands a Mermaid block below it. Each checks the reply's shape, with Mermaid's own parser for a diagram, and a reply that fails says "Did not parse" and stays for the user to read. Reshaping text adds capitals, so only a name it lost is flagged. Draft from Template (M18.6) asks which template in a list above the note, then sends what it read, the selection or else the whole note, with the template's text, printed for the open note with its title and date filled and each field showing its default. The reply replaces what it read, as a proposal, so nothing changes before Accept. A hunk flags a detail of the notes that the draft lost, and a number, date, link, code or requirement that is in neither the notes nor the template. The template's own date and its headings raise no flag. With Claude, the bar counts the template's words with the note's. Explain reads the code block or equation at the caret and shows its reply in a popover, with Insert to put it below. A `.md` file in `.margin/commands/`, a `# Title` line and then the prompt, becomes a command in the palette and ⌘J, with AI on. It rewrites what it reads, like Rewrite. Native reads the file again for each run, and the list follows the folder. A broken file shows as `Name.md (broken)` and running it says why. Change Across Notes asks what should change, lets the user tick notes, runs the ask over each in turn, and reviews every hunk in one list grouped by note, with Accept and Reject per hunk and per note. Protected passages go out as placeholders, as in any run. A detail the user named in the ask is not flagged, so a rename needs no hand check of every hunk. Apply checks each file's hash and holds back a note that changed. Native keeps the bytes each note held, so one Undo restores the set, leaving alone a note changed since, and Undo Change Across Notes reaches it after the sheet has closed. Ask About Notes searches for the question's words, takes the best section of each matching note, and shows them first so the user can remove any. Notes kept out of AI never appear. On this Mac the passages stay within 1,100 words, so one call answers. The answer cites each claim as `[[Note#Heading]]` with a short quote, and a quote not found in the note it names reads "Not found in note". A note the user removed counts as not found. Review Draft reads the note and lists findings above it, in the same list as the outline, with Claude replying through `output_config.format` and the on-device model through `@Generable`. It keeps a finding only when its quote is in the note, allowing for line breaks, says how many it dropped, and Enter selects the quote. A finding whose text later goes leaves the list. Check Against asks which note to use, reads it under the folder's rules, and lists each item as Pass, Fail or Cannot tell in the same list. A pass needs a quote that is in the note. A fail needs none, since a thing left out has no words to quote, but a quote it gives must be there, and an item that fails either way reads Cannot tell. The check proves the words exist, not that they support the verdict, so a weak model can still be wrong.

**Notes that depend on a note.** `depends: [[Spec]]` in front matter, on one line or as a list. Notes Needing Review lists a note whose file is older than what it depends on, and one whose dependency is gone or kept out of AI. Choosing a changed note runs Propose Update through the same review as Change Across Notes, with the other note's text going along and named on the Send bar. The file dates decide, so accepting an update clears the row.

**Find by meaning.** A toggle in the AI tab, off by default, and it works with AI off, since it runs on this Mac. It embeds each section of each note with `NLContextualEmbedding` at low priority, skips notes kept out of AI, drops vectors of notes kept out or gone since they were saved, reruns when `.margin/ai.json` changes, and keeps vectors in `Margin/Semantic/` under Application Support with a hash of each note's text. Typing `?` in the search field searches by meaning and shows each note's closest passage, and deleting the `?` is exact search again. The model reads a section's first 256 tokens.

**Authorship lives beside the note.** Accepted AI text is recorded in `.margin/authorship/<note id hash>.json` as spans with their quoted text, source and date, and the `.md` file gains nothing.

### Agents

A coding agent connects to Margin over MCP, on this Mac only (D31). Connections stay off until the user turns on Agents in Settings. An agent can search and read notes, and each edit it makes arrives as a proposal the user accepts or rejects. Margin opens no TCP port.

**How it connects.** `Margin.app/Contents/Helpers/margin` is a helper an agent starts. `margin mcp` speaks MCP on stdin and stdout, one JSON-RPC message a line, and answers with the client's `protocolVersion`. It passes each message to the running app over a Unix socket at `~/Library/Application Support/Margin/agent.sock`, mode 0600, which exists only while Agents is on. The helper starts Margin in the background when it is not running, and says so when Agents is off. A socket path past the 104 bytes `sun_path` holds refuses with its reason. The helper lives outside `Contents/MacOS` because APFS here ignores case, so `margin` would be `Margin`, the app.

**Tools.** Six, the same over MCP and the command line. The first four carry `readOnlyHint`, which lets an agent run them with no approval of its own.

| Tool | What it does |
| --- | --- |
| `search_notes` | Exact search over the index, with each note's path, title and snippet |
| `list_notes` | Every note's path and title, in a folder or all of them |
| `read_note` | A note's text |
| `outline` | A note's headings |
| `propose_edit` | `path`, `find`, `replace`, `why`. `find` must match exactly once, or the answer is `stale` and the agent reads the note again |
| `propose_note` | `title`, `text`, `why`, and a `folder` if it wants one |

**What it cannot do.** Nothing an agent sends reaches a file without the user's Accept. Every proposal waits in the same review as Change Across Notes, for the open note too, so one write path checks every file's hash. A later edit from the same agent builds on its first, so the user reviews a note once. If the note has changed since, the later edit starts from the note as it stands and replaces the first. A button in the footer says how many wait, and Review Agent Proposals reaches them from ⌘J. Cancel keeps them, and Reject All drops them. A proposed note never lands on a path that exists. A folder switch drops the queue on both sides and closes a review still open. At most 50 proposals and 64 MB wait. A note kept out of AI never appears, in results or by path, and answers as a missing note does, so an agent cannot find it by trying paths. A proposed note in a kept-out folder answers as any other, and Apply holds it. A note with a marked passage matches a search only on what an agent may see, every word of the query included. A path outside the notes folder is refused, and so is a symlink that leads out of it. A note's marked passages come back as `(protected)`. A `find` that matches only inside a passage answers `stale`, the same as no match, so an agent cannot test guesses at it.

**Reading never changes a note's state.** Only opening a note records its text and digest as what the editor holds. Every other reader, agents, the semantic build and AI across notes among them, uses a read that records nothing, or it would hide an outside edit from the watcher and from a save's conflict check. Search reads its hits at once, off the main actor, and `search_notes` answers with at most 50 notes.

**Command line.** For an agent without MCP, each command makes one tool call and prints JSON on stdout. A failure prints `margin: <reason>` on stderr and exits 1, so a stale edit reads the same as it does over MCP. A message holds 8 MB each way, and a longer note fails with that reason.

```sh
margin search <words>
margin list [folder]
margin read <path>
margin outline <path>
margin propose <path> --find <text> --replace <text> --why <text>
margin propose --new --title <text> --why <text> [--folder <folder>] < text
```

**Settings.** An Agents pane holds the switch, a copy button with the setup for Claude Code, Codex and any MCP client, and the last five events, so the user sees what each agent read and proposed. Events live in memory and end when Margin quits. A socket that cannot open leaves the switch on and says so in the pane, and the next launch tries again. It says plainly that the switch is not a security boundary. Notes are plain files, and an agent can read them from disk with no connection at all. What the connection adds is search, structure and reviewed edits.

### Schema blocks

A note's ` ```sql ` blocks are its schema (D19). Margin reads the dialect's own `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE ... ADD`, `CREATE TYPE ... AS ENUM`, `DROP` and `COMMENT ON`. It keeps every other statement as written and marks it "Not checked". The `.md` file stays the source, and nothing Margin cannot read is ever dropped.

**Dialect.** `sql: postgresql 16` in front matter picks the dialect and version, and Settings sets the default. An unknown dialect falls back to the default and says so. PostgreSQL 13 to 17 come first, each with its types, the first version of each feature, and its 63-byte identifier limit.

**Completion (M21.1).** In a ` ```sql ` block the editor's one completion list also reads the schema.

- After `REFERENCES` it lists the note's tables at once, each with its primary key beside it, and a choice goes in with that key, as `users (id)`. A table with no primary key goes in by its name alone.
- Inside the parentheses after the referenced table it lists that table's columns with their types, less the ones already there. After `PRIMARY KEY (`, `FOREIGN KEY (` and `UNIQUE (` in a table it lists the columns the statement has so far.
- After a column's name, in a table or after `ALTER TABLE ... ADD`, it lists the note's enums and then the dialect's types for the note's version, once a letter is typed. A type of several words, such as `double precision`, goes in whole. SQLite takes any word as a type, so there the types are the ones the note's tables already use.
- After a column's type it lists the column's options from the dialect's own syntax, less the ones the column has. `COMPRESSION` is offered from PostgreSQL 14 and `NULLS NOT DISTINCT`, after `UNIQUE`, from 15. `COLLATE` and `COMPRESSION` are offered only before the column's first constraint, which is where they go. After `ON DELETE` and `ON UPDATE` it lists `NO ACTION`, `RESTRICT`, `CASCADE`, `SET NULL` and `SET DEFAULT`.
- For an index it lists the tables after `ON`, the methods `btree`, `hash`, `gist`, `spgist`, `gin` and `brin` after `USING`, the table's columns inside the parentheses, and after them `INCLUDE`, `NULLS NOT DISTINCT`, `WITH`, `TABLESPACE` and `WHERE`.
- Where only a name from the note can go, as after `REFERENCES`, the list opens with nothing typed. A type or an option waits for a letter. A word typed out in full is not offered, so Enter after it is a new line.
- Nothing is offered where the next word is the user's to make up, such as a new column's name or a default's value, in a comment, a string or a number, or outside a ` ```sql ` block. A comment is what the lexer reads as one, on a line after `--` or inside `/* */`, so two hyphens in a string or a quoted name are text (M21.F1).

**Names (M21.2).** A table's or a column's name in a ` ```sql ` block is known wherever it is written: where it is defined, after `REFERENCES` and inside its parentheses, in a key's or an index's column list, after an index's `ON`, and after `ALTER TABLE`. A table the note drops is no longer in its schema, so its name names nothing.

- Hover on a table's name shows the name and one line for each column with its type, such as `email text`. Past twelve lines the last says how many more there are. Hover on a column's name shows `table.column`, its type, and one line for each thing the table says about it: `NOT NULL`, its default, `PRIMARY KEY`, `UNIQUE`, and `REFERENCES teams (id)` with its actions. A key of several columns is written with all of them. A primary key column shows `PRIMARY KEY` and not `NOT NULL` as well.
- ⌘-click on a name puts the caret at the start of the name where it is defined. Go to Definition in the palette does the same for the name the caret is on. A ⌘-click anywhere else keeps the meaning it had, and the empty space beside a line that ends in a name is anywhere else (M21.F1).
- Find References in the palette marks every place the caret's name is written, on the neutral `--chosen` surface, and a toast says how many, as "3 uses of users". The marks go at the next edit or at Esc.
- A name the note has no table or column for names nothing, so it has no hover and nowhere to go. With the caret on no name, either command changes nothing and a toast says "Put the caret on a table's or a column's name in a sql block."

**Schema settings (M21.3).** `<notes root>/.margin/schema.json` holds how constraint and index names are made, and groups of columns a table can take whole. With no file the settings are `{"version": 1, "naming": {"pk": "pk_{table}", "fk": "fk_{table}_{column}", "unique": "uq_{table}_{column}", "index": "idx_{table}_{column}", "check": "ck_{table}_{rule}"}, "groups": {"audit": ["created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP", "updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"]}}`, which are the names the sql snippets have made since M18.2. A name the file leaves out keeps its default, and a group the file names is added to the built-in one or takes its place. A pattern is letters, digits, underscores and the parts its kind is made from: `{table}` for all five, `{column}` for `fk`, `unique` and `index`, and `{rule}` for `check`. It must hold the part that tells two names of its kind apart, which is `{table}` for `pk`, `{column}` for `fk`, `unique` and `index`, and `{rule}` for `check`, since without it two unique constraints in one table would share a name (M21.F1). A group's name is letters, digits and underscores, and its value a list of column definitions. A group cannot be named `table`, `pk`, `fk`, `uq`, `check` or `idx`, which are the triggers of the snippets that name a constraint, and any other name is a group, `__proto__` among them. Native reads the file at launch, when the folder opens and when the file changes, and sends its text as it is, up to 1 MB. The page reads it. A file that cannot be used keeps every default and shows one toast that names the file and the fault, such as "Margin could not use .margin/schema.json. It is not valid JSON." One fault fails the whole file, so a typing mistake is never half applied.

**Snippets by the convention (M21.4).** The sql snippets make each constraint's and index's name by the convention in the schema settings, with the parts of the name linked to the snippet's fields. Under `{table}_pkey`, `pk` puts in `CONSTRAINT table_pkey PRIMARY KEY (id)`, and typing the table's name writes it into the constraint's name. Tab goes table, then column, whatever order the pattern writes them in. `fk` offers the note's tables as choices for the table it references, and for that table's column it offers the tables' columns with each table's key first. A name the list cannot hold, with a comma, a pipe or a blank in it, is left out, and with no table in the note both are plain fields. Each group of columns in the settings is a snippet whose trigger is the group's name, `audit` among them, and it prints the group's columns one to a line. The Schema template's table names its key `pk_{table}`, the default, whatever the settings say.

**Abbreviations (M21.5).** `table:users>id:uuid.pk+email:text.required.unique` is one table in one line. `parseAbbrev` in `web/src/schema/abbrev.ts` reads it into a tree of a table, its columns and its groups, or refuses it with a sentence and the offset of the fault. `printAbbrev` turns the tree into a snippet: `CREATE TABLE` with the columns and each group's columns in the order written, then the key, the unique constraints and the foreign keys, and an index after the table for each `.index`. The table's name is the first field and each column's name the next, and every constraint's and index's name is made by the convention from those same fields, so a name typed over changes in each place. `.pk` on several columns makes one key. `.ref(teams)` references the table's own key and `.ref(teams.id)` a column. A name with no type is a group from the settings, and one the settings do not have is a fault. `docs/schema-abbreviations.md` is the grammar by example, written by `make schema-doc` from `web/src/schema/abbrev-fixtures.ts`. A test in `make check` fails when the file differs from what the fixtures generate, and another asserts each fixture's expansion and each fault's offset.

**Expanding an abbreviation (M21.6).** The abbreviation under the caret is the run of characters with no blank in it that touches the caret and starts with `table:`, on a line of a ` ```sql ` block. A selection has none, and neither does prose, another language's block, a read-only note or a line's comment, where `-- see table:users` is words. Tab puts the expansion over it through the snippet engine, so the table's name is selected first, Tab and ⇧Tab step the names, Esc leaves them, and one ⌘Z brings the abbreviation back. Tab on an abbreviation with a fault changes nothing and keeps the key, since a tab typed into it would be one more thing to take out. Expand Abbreviation in the palette does what Tab does, and says the fault in a toast, or that the caret is on no abbreviation. While the caret is in one, a preview sits under its line, as wide as the code block at most, or over the line when the panel has no room under it. It has a small uppercase kicker, "Tab expands to" over the SQL or "Cannot expand yet" over the fault's sentence, a neutral hairline frame and no accent color. The SQL stops at twelve lines, the last of which says how many more there are, and a line too long for the panel wraps under itself with an indent. A neutral dotted line runs under the abbreviation from the fault to its end. The preview is drawn from one field of editor state that the note's edits, the caret and a change of settings each recompute, and it lets clicks through to the text it covers.

**Diagram (M22.1).** The preview draws an entity-relationship diagram under each ` ```sql ` block that holds a table, in every flavor, and a copied or exported note carries it. `erDiagramOf` in `web/src/schema/er.ts` writes it as the text of a Mermaid `erDiagram` from the block's own SQL, so a block is drawn again from its own text when it changes and from the cache when it does not. Each table is an entity with its columns, their types and the marks PK, FK and UK, and what `ALTER TABLE` adds in the block counts. Each foreign key is one line from the table it references. That end reads exactly one when every column of the key is `NOT NULL` or in the primary key, and zero or one otherwise. The key's own end reads zero or one when a unique constraint or the primary key lies within the key's columns, and zero or more otherwise. A table referenced and not defined in the block is a box with no columns. Mermaid checks a label for markup and draws what passes, so a table named `<img src=x>` would be an image. Margin writes `<`, `>`, `&`, `#`, `"`, `%`, a backslash, a backtick and a colon as Mermaid's character codes, which Mermaid reads after that check, and a name is drawn as it is written. An entity's name is always quoted, and a type or a name with a blank, or one of `pk`, `fk` and `uk`, goes in backticks, since Mermaid reads those three as a key's mark. The generated text is never shown as text, not while Mermaid loads and not if Mermaid cannot draw it. The diagram is in Mermaid's greyscale theme, as every diagram is. A block is read alone, so an `ALTER TABLE` in another block does not reach it, and a unique index does not count as a unique constraint.

**From an entity to its table (M22.2).** A click on an entity in a schema's diagram puts the caret at the start of the table's name where it is defined, as Go to Definition does. Mermaid's strict level has no click handlers, so when Margin places a schema's diagram it marks each entity's group with the name drawn on it, from a fresh draw and from the cache alike. The click hands that name on with the note line of the block the diagram sits under, and `tableDefinition` in `web/src/schema/er.ts` finds the block's own table of that name. An entity for a table the block only references is found through the reference, so `public.teams` leads to `CREATE TABLE teams` in another block, and one the note never defines leads nowhere. In split mode the editor takes the caret and focus, and the preview follows it. In preview mode the editor is hidden, so the caret moves all the same and the preview scrolls to the table's line. Mermaid's group names are not a promise, so a page test draws a real diagram and fails when a table has no marked group. An entity shows a pointer. It has no keyboard path, and Go to Definition in the palette is the one from the editor.

**Copy for another database (M22.3).** Copy as SQLite and Copy as MySQL, in the palette, write the note's PostgreSQL schema for the other database and put it on the clipboard. `translateSchema` in `web/src/schema/translate.ts` prints from M20's model: each table as the note leaves it, with what every `ALTER TABLE` adds folded in and a dropped table gone, then each index. Every name is quoted, in backticks for MySQL, so a word the target keeps for itself is still a name. A type the target lacks goes to one it has: for SQLite `uuid`, `jsonb`, the dates and times and any type it has no kind of value for become `TEXT`, `boolean` becomes `INTEGER` and `bytea` `BLOB`, and for MySQL `uuid` becomes `CHAR(36)`, `jsonb` `JSON`, `timestamptz` `DATETIME(6)`, and a `text` column in a key or an index `VARCHAR(255)`. A column that counts up by itself is `INTEGER PRIMARY KEY AUTOINCREMENT` in SQLite when it is the table's one key column, and `AUTO_INCREMENT` in MySQL when it leads a key the table declares. An enum is `ENUM(...)` in MySQL and `TEXT` with a `CHECK` in SQLite. A default goes over when it is a literal, `now()`, `CURRENT_DATE` or, for MySQL, `gen_random_uuid()`. Any other default is left out, since Margin cannot tell that the target can run it. `EXCLUDE`, `NULLS NOT DISTINCT`, `INCLUDE`, an index method, a schema name, `COMMENT ON`, a `CHECK` that holds a PostgreSQL cast, a query, and for MySQL `DEFERRABLE` and a partial index are left out, the last as a comment. Each thing changed or left out is one line of the report, with the note lines it touched, and the report leads the copied text as comments, so it goes wherever the SQL is pasted. A toast gives the count. A note with no table copies nothing, and neither does a note whose SQL is not PostgreSQL. `web/src/schema/translate-fixtures.ts` holds nine schemas with the exact SQL and the exact report for each target. `make sql-live` runs every source through a real PostgreSQL and every result through a real SQLite and MySQL, on sockets in a temp folder and no port, so a mapping rests on what the database takes and not on memory. `web/src/schema/dialects.ts` holds MySQL 8's type names and its 64-character limit beside SQLite 3. A note cannot be marked `sql: mysql` yet, since Margin's reader does not know backticks.

**Copy for a diagram tool or for people (M22.4).** Copy as DBML and Copy as Data Dictionary, in the palette, write the note's schema from M20's model, whatever its dialect, and put it on the clipboard. `dbmlOf` in `web/src/schema/describe.ts` writes DBML as its own documentation gives it: an `enum` for each enum, a `Table` for each table with a column's settings in brackets (`pk`, `not null`, `unique`, `increment`, `default:` and `note:`), an `indexes` block for a key or a unique constraint of several columns and for each index, a `checks` block, a `Note:` from `COMMENT ON TABLE`, and after the tables one `Ref` for each foreign key with its `delete:` and `update:` settings. Many rows to one reads `child > parent`. One to one, when a unique constraint lies within the key's columns, reads `parent - child`, since DBML takes the second side as the key's, and a `?` marks a parent that may be absent. A reference with no column goes to the table's primary key. A default is a number, a string, `true`, `false` or `null` as DBML writes those, and anything else an expression in backticks. A name that is not one plain word goes in double quotes, and so does a type with a blank. Where DBML's documentation is silent, the report says so: a quoted table name and an array type. A partial index, `EXCLUDE`, `NULLS NOT DISTINCT`, `INCLUDE`, an index method other than btree and hash, a generated column's expression, `COLLATE`, `DEFERRABLE` and anything with a backtick in an expression are left out and reported. `dictionaryOf` writes a heading for each table, the table's comment, and a Markdown table with a row for each column: its name, type, whether it can be null, its default or generated expression, its keys as `PK`, `UK` and `FK table.column`, and its comment. It leaves out and reports indexes, `CHECK`, `EXCLUDE`, what a reference does on delete or update, and an enum's values. Each copy leads with what was left out, as `//` comments for DBML and as one HTML comment for the dictionary, and a dictionary that left nothing out leads with nothing. No DBML reader is on this Mac, so the DBML rests on its documentation as read on 2026-11-12 and on no run.

**One note, one schema.** All of a note's ` ```sql ` blocks parse into one model in note order, so a table in one block can reference a table in another. Every element keeps its span in note offsets. A block in a note with no schema statement shows nothing.

**Diagnostics.** The editor marks problems inside ` ```sql ` blocks only, with a neutral dotted underline, a gutter glyph, and a tooltip that leads with Error, Warning or Note, so they read in greyscale. Each structural rule names what it found: a missing table or column, a foreign key whose types differ from what it references, a duplicate name, a name past the dialect's limit, a type the dialect lacks, and a feature newer than the note's version. They run after the lint delay, off the keystroke path. A rule stays quiet when the note cannot settle the question, because a false alarm costs more than a miss. A table an unread `ALTER TABLE` touches is not checked for columns, a note with `CREATE EXTENSION` may hold any type, a schema the note never touches lives elsewhere, and a block inside a list or quote is not read yet.

### Databases

Margin runs a note's ` ```sql ` blocks against a database the user set up (D27 to D29). A statement runs only when the user presses ⌘⇧↩ or Run in a block, never on open, from the preview, or from an AI reply.

**Connections.** `connections.json` in Application Support, mode 0600, lists them with no secrets. Each password lives in the Keychain under `com.tayler.margin.database` and the connection's id, so a rename leaves it in place. A note names a connection with `connection: staging` in front matter, and that name resolves only against connections on this Mac, so a shared note carries no server. A damaged file stays as it is, and nothing writes over it.

**Read-only first.** A new connection is read-only, and the database enforces it: `SQLITE_OPEN_READONLY` with `PRAGMA query_only` and no attached files, since `VACUUM INTO` otherwise writes a copy from a read-only connection, `default_transaction_read_only` in PostgreSQL, and `SET SESSION TRANSACTION READ ONLY` in MySQL. A session can turn PostgreSQL's setting off, so a read-only run there holds a second time. It runs inside `BEGIN TRANSACTION READ ONLY`, sends one statement per Parse, and after BEGIN and after each statement runs a check that takes a snapshot, which stops `SET TRANSACTION READ WRITE`, and reads the transaction status, which shows a COMMIT or ROLLBACK. A statement that ends the transaction stops the run and drops the session, and every run ends with ROLLBACK. MySQL's setting can be lifted the same way, so a read-only run there holds three times. It runs inside `START TRANSACTION READ ONLY`, sends each statement alone, and after START and after each statement reads `@@session.transaction_read_only` and the server's status flags, which stops the run once the session turns read-write or the transaction ends. A stored procedure can lift the setting, commit and write inside one CALL, before any check runs, so a read-only MySQL run refuses CALL, EXECUTE, MariaDB's `BEGIN NOT ATOMIC`, and `/*! */` comments, whose code MySQL runs. A read-only transaction stops writes to tables but not to the server's files, so a read-only run refuses PostgreSQL's `COPY` to a file or a program, `DO` blocks and `lo_export`, and MySQL's `INTO OUTFILE` and `INTO DUMPFILE`, before it sends any statement of the block. Margin never asks MySQL for several statements in one query or for local files, and answers a server that asks for a file anyway with an empty one. A function that opens its own connection, such as one from dblink, runs outside this session, and a function already on the server can still write a file, so a read-only role without file rights on the server is the only full lock. A classifier decides when to ask, never what is safe. It counts an unknown statement as a write, and the server still enforces read-only. A run nobody confirmed in the sheet opens the connection read-only even where writes are on, so a statement the classifier misjudges still cannot write.

| Environment | Writes by default | Before a write runs |
| --- | --- | --- |
| Development | No | One sheet naming the target, the operation and its effects |
| Test | No | The same sheet, every time |
| Production | No, and the switch warns | The same sheet, and the user types the connection's name |

**Transport.** PostgreSQL and MySQL require TLS unless the host is `localhost`, an address in 127.0.0.0/8, or `::1`. Margin checks the server's certificate and name against the Mac's own trust settings, and refuses a server that answers with TLS off. PostgreSQL signs in with SCRAM-SHA-256 alone, and Margin checks the server's proof that it holds the password. An MD5 or plain-text sign-in is refused with the reason. On this Mac, MySQL uses TLS when the server offers it, with any certificate, as no other machine sits between the two, and plain TCP when it offers none. MySQL signs in with `caching_sha2_password`, `mysql_native_password` or `sha256_password`, and the password crosses whole only over TLS, so a server that wants it whole without TLS, or asks for `mysql_clear_password`, is refused with the reason. Connections stay in native code in `App/Database/`.

**Results.** They draw under the block as a widget and never enter the file, capped at 1,000 rows, with a 30-second timeout and Esc to cancel. PostgreSQL stops sending at the cap, and its own `statement_timeout`, set a second past Margin's at the start of every run, stops a statement Margin lost hold of. MySQL stops a SELECT at the cap through `sql_select_limit`, its `max_execution_time` (MariaDB's `max_statement_time`) plays the timeout's part for SELECT, and Esc or the clock sends KILL QUERY from a second session. Either way a server that stops answering loses the session five seconds after Margin asked it to stop. A confirmed write runs statement by statement, each committing on its own as in SQLite, and the last statement's result shows. A run that leaves a transaction open is rolled back, and says so. Insert as Table writes them, as one undo step, and Copy as CSV copies them, with an apostrophe before a value a spreadsheet would run as a formula.

**Import Schema.** The palette's Import Schema reads the note's connection on a read-only open and proposes its tables, constraints and indexes as one ` ```sql ` block below the caret. SQLite gives its own CREATE statements for tables and indexes. PostgreSQL's come from the catalog, enum types first, with a serial column written as serial and views, functions and triggers left out. MySQL's come from SHOW CREATE TABLE for each table, without the `AUTO_INCREMENT` counter, which counts rows and is not schema. The schema check does not read MySQL yet, so an imported MySQL block stays unchecked and says so, and Compare with Database refuses a MySQL connection rather than list every table as missing. Only Accept changes the note, and the text is not recorded as AI text. `sql: sqlite` in front matter checks a note as SQLite, which takes any word as a type.

**Compare with Database.** The palette's Compare with Database reads the connection's schema the same way and lists above the note each table, column and index the note declares that the server lacks, and each column whose type differs by name or size, as findings with evidence `observed`. Aliases such as `int4` for `integer` count as one type. A table only the server holds is listed apart, as the note may hold part of a schema, and a table an ALTER the note cannot read touches is not checked column by column. Choosing a row selects that text in the note.

### Notes database

The notes themselves are a database, as D30 sets out. A ` ```base ` block in a note, or a `.base` file, holds YAML in a subset of Obsidian's Bases syntax, with `filters`, `properties` and `views`, and draws a `table` or a `board` view over the notes it matches. `docs/bases.md`, generated from `web/src/bases/syntax.ts`, lists each piece of syntax Margin reads and each it keeps without reading.

**No copy of the data.** Properties are a note's front matter keys and tags come from its front matter and its text. Native reads them across the folder with the index, and holds no store of its own, so nothing can drift from the files or need rebuilding. A Swift reader and `web/src/flavors/front-matter.ts` read one shared fixture file, and a test fails when they disagree.

**Edits write one key.** Editing a cell, moving a board card or using the Properties panel writes that one key in that one note's front matter, as one undo step, and every other byte of the file stays as it was. A cell for the open note edits the editor's text. A cell for another note reads that note from native, sets the key with the same writer, and native writes the result only over the bytes the page read. That write joins the open note's undo history, so ⌘Z takes typing and cell edits in the order they happened, and undoing it puts back the note's exact bytes unless something changed the note since. When native cannot undo it, a notice says why, and the editor's undo step is spent all the same. Native keeps the newest 100 such writes and forgets them when the folder changes. Native reads and writes only a file the note list shows, so a page message cannot reach `.margin/ai.json`, a hidden note or any other file. A key whose value spans lines, a block scalar or an indented list, is replaced whole, and a flow list or map ends at its own closing bracket, so a comment after it stays.

**Boards.** A `board` view needs `groupBy`, and says so without one. Its columns are that property's values, numbers by value and text and days in reading order, then a No <property> column for notes without it or with it empty. Cards keep the rows' order and show the view's other columns as small lines. A card moves by a drag of 4 px or more, which Escape cancels, or by its Move menu, and the move sets that property in the card's note as one undo step, as a cell does. The No column takes no move, since a move sets a key and never removes one, and a card drops only on its own board.

**Changes across notes.** Rename Tag, Rename Property and Set Property on Listed Notes, in the Note menu and the palette, open a sheet that counts the notes the change touches as the fields change, before anything is written, as a rename's link offer counts first. Rename Tag changes the tag and the tags under it, `#work/launch` to `#job/launch`, in the front matter's tags and in the text outside code, which is where the index reads tags. Rename Property changes the key's name and leaves its value's bytes, and holds back a note that already has the new name. Set Property writes one key in each note the list shows, so a search or saved search picks them. Native's writer is a port of the page's, and both read `web/src/bases/writer-fixtures.json`, so they write the same bytes. Each note changes only that key, a note that changed on disk or keeps TOML front matter is held back with the reason, and Undo in the toast or ⌘Z puts back the whole set, except a note changed since.

**What Margin does not read stays.** `formulas`, `summaries` and view types other than `table` and `board` stay in the file exactly as written and show as Not supported. A filter test Margin cannot read shows no notes and says which test, rather than every note. When native gives no answer at all, the view says "Margin could not read the notes for this base." rather than that no notes match.

**Saved searches.** A base is a saved search. `tag:work` and `status:draft` filter the search field the same way: `tag:` matches a tag and the tags under it, with or without `#`, and `name:value` matches a property whose value, or any item of a list, equals the value with case and accents folded. A quoted value keeps its spaces. `name:` filters only when some note has that property, so `http://x` stays text, and words beside a filter rank what it lets through. Each `.base` file lists by its title under Saved Searches in the folder menu, and choosing one scopes the list to the notes its first view's filter matches, read again on every search so the list follows the notes. The page reads the base, as it holds Margin's one base parser, and a base it cannot read shows no notes. Choosing a folder or All Notes ends it.

### Out of scope for v1

Accounts, a sync service, collaboration, an iPhone app, plugins, encryption, WYSIWYG editing with no source view, and a detached document window. Hiding marks away from the caret is in scope, since the caret's line always shows the source. Sync comes from whatever folder the user picks. Version history beyond Margin's local snapshots comes from Time Machine or git.

## Markdown flavors

Margin renders any common flavor of Markdown. A flavor is a profile, which is a named set of extensions. The profile table is code (`web/src/flavors/profiles.ts`), and `docs/flavors.md` is generated from it by `make flavors-doc`, never written by hand.

The default profile is **All**. A note can pick a profile in its front matter with `flavor: github` (or `commonmark`, `obsidian`, `pandoc`, `multimarkdown`, `all`). Settings sets the default for notes without one.

The editor's parser uses the same profile as the renderer, so highlighting and rendering agree. A test enforces that every extension a profile enables in the renderer has a matching editor parser extension.

### Extension matrix

| Extension | Syntax | Source | CommonMark | GitHub | Obsidian | Pandoc | MultiMarkdown | All |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CommonMark 0.31.2 core | headings, lists, code, links, HTML blocks | markdown-it core | yes | yes | yes | yes | yes | yes |
| Tables | pipe tables | markdown-it core | | yes | yes | yes | | |
| Tables with colspan, rowspan, multiline, captions | MMD tables | markdown-it-multimd-table | | | | | yes | yes |
| Strikethrough | `~~x~~` | Margin rule after cmark-gfm | | yes | yes | yes | yes | yes |
| Single-tilde strikethrough | `~x~` | Margin rule | | yes | | | | yes |
| Task lists | `- [ ]`, `- [x]` | Margin rule | | yes | yes | yes | | yes |
| Extended autolinks | bare `www.` and URLs, emails | Margin rule after cmark-gfm's autolink.c | | yes | yes | | | yes |
| Raw HTML, sanitized | inline and block HTML | DOMPurify, GFM tag filter | yes | yes | yes | yes | yes | yes |
| Footnotes | `[^1]`, inline `^[x]` | markdown-it-footnote | | yes | yes | yes | yes | yes |
| Front matter | YAML `---`, TOML `+++` | Margin rule, js-yaml | | yes | yes | yes | yes | yes |
| Math | `$x$`, `$$x$$`, `\(x\)`, `\[x\]`, ` ```math ` | Margin rule after @vscode/markdown-it-katex, KaTeX | | yes | yes | yes | yes | yes |
| Mermaid diagrams | ` ```mermaid ` | mermaid, loaded on first use | | yes | yes | | | yes |
| Code highlighting | fenced code with a language | Shiki, languages loaded on first use | yes | yes | yes | yes | yes | yes |
| GitHub alerts | `> [!NOTE]` | Margin rule | | yes | | | | yes |
| Callouts, foldable | `> [!tip]- Title` | Margin rule | | | yes | | | yes |
| Admonitions | `!!! note "Title"`, `??? note`, `:::note` | Margin rule | | | | | | yes |
| Wikilinks and embeds | `[[Note]]`, `[[Note\|alias]]`, `[[Note#Heading]]`, `![[image.png]]` | Margin rule | | | yes | | | yes |
| Tags | `#tag` | Margin rule | | | yes | | | yes |
| Comments | `%%hidden%%` | Margin rule | | | yes | | | yes |
| Highlight | `==x==` | markdown-it-mark | | | yes | | yes | yes |
| Superscript | `^x^` | markdown-it-sup | | | | yes | yes | yes |
| Subscript | `~x~` | markdown-it-sub | | | | yes | yes | |
| Definition lists | `Term` then `: Definition` | markdown-it-deflist | | | | yes | yes | yes |
| Abbreviations | `*[HTML]: Hyper Text` | markdown-it-abbr | | | | | yes | yes |
| Inserted text | `++x++` | markdown-it-ins | | | | | | yes |
| Emoji shortcodes | `:tada:` | markdown-it-emoji | | yes | | | | yes |
| Attributes | `{#id .class}` | markdown-it-attrs, limited to id, class, width, height | | | | yes | | yes |
| Heading anchors | automatic ids | Margin rule, GitHub's slugs | | yes | yes | yes | yes | yes |
| Table of contents | `[TOC]`, `[[_TOC_]]`, `{{TOC}}` | Margin rule | | | | | yes | yes |
| Hard line breaks on single newline | | markdown-it `breaks` | | | yes | | | |
| Smart quotes and dashes | | markdown-it `typographer` | | | | yes | | |
| CriticMarkup | `{++ ++}`, `{-- --}`, `{~~ ~> ~~}`, `{== ==}`, `{>> <<}` | Margin rule | | | | | yes | yes |

Not supported, rendered as plain code blocks or text, and listed in `docs/flavors.md` with the reason: Pandoc citations and cross-references, MDX JSX (the Markdown renders, the JSX shows as code), R Markdown and Quarto code execution, PlantUML and Graphviz (they need external tools).

### Conflicts and how they resolve

- `~x~` is strikethrough in GitHub and subscript in Pandoc and MultiMarkdown. **All** follows GitHub, because GitHub-style notes are the common case. Choose the Pandoc or MultiMarkdown profile for subscript.
- `$` is math only when it follows the KaTeX plugin's rules, so `$5 and $10` stays text. A fixture proves it. `$$x$$` inside a paragraph is displayed math.
- An unclosed `$$` block or `%%` comment runs to the end of its container, as an unclosed code fence does, in the editor and the preview alike. An unclosed `---` at the top of a note is a thematic break, not front matter.
- `> [!type]` is a GitHub alert in GitHub and an Obsidian callout in Obsidian and All. Callouts take GitHub's five types too, and alerts, callouts, admonitions and `:::` containers all render the same markup, so a GitHub note reads the same in All.
- A single newline is a hard break only in the Obsidian profile.
- Smart typography is on only in Pandoc, because it rewrites quotes and dashes the user typed.

### File types

`.md`, `.markdown` and `.base` are indexed by default, a `.base` file being one base (D30). Settings can add `.mdx`, `.rmd`, `.qmd` and `.txt`. Margin skips hidden folders, `.git`, `.obsidian`, `.trash`, `node_modules`, and the attachments folder.

## Architecture

### Stack

- **Swift 6 and AppKit** for the app. It owns the status item, the panel, the note list, the search field, file IO, the folder watcher, the search index, the hotkey and settings. SwiftUI only for the Settings window.
- **CodeMirror 6** for the editor and **markdown-it 15** with plugins for the preview. Both run in one `WKWebView`, written in TypeScript, bundled with Vite into `App/Resources/Web/` and loaded from a custom URL scheme, so nothing loads from the network.
- **XcodeGen** generates the Xcode project from `project.yml`. Agents edit YAML, never `project.pbxproj`.
- Swift packages are limited to **KeyboardShortcuts** (sindresorhus, MIT) for the hotkey and recorder, pinned to an exact version at least 14 days old. Launch at login uses `SMAppService` directly.
- Minimum macOS 26. The panel uses the system glass material.

Why this split. Native AppKit gives the panel, focus, list, menus and file handling the exact macOS behavior a menu bar app needs, and SwiftUI's `MenuBarExtra` cannot resize or open its window programmatically. CodeMirror 6 handles a 10 MB file and keeps native text features inside WebKit, which MarkEdit (MIT, 5,900 stars) ships today with force-touch lookup, inline predictions and Writing Tools working. markdown-it has a maintained plugin for nearly every flavor, KaTeX and Mermaid are JavaScript anyway, and Playwright's WebKit runs the same engine as `WKWebView`, so the agent can test the whole editor and renderer headless. Rust would add a third toolchain and a bridge without fixing a problem this design has.

### Runtime layout

```
Margin.app (one process, LSUIElement)
├─ AppDelegate            hidden main menu, lifecycle, quit flush
├─ StatusItemController   NSStatusItem, left click toggle, right click menu
├─ PanelController        NSPanel subclass, positioning, pin, resize, outside-click close
│  ├─ SearchField         NSSearchField, keyboard routing into the list
│  ├─ NoteListController  NSTableView, diffable data source, rename, delete
│  └─ EditorHost          the single warm WKWebView, Bridge, scheme handlers
├─ AppModel (@MainActor, @Observable)  query, results, selection, open note, save state
├─ NoteStore (actor)      scan, read, write, create, rename, trash, snapshots
├─ FolderWatcher          FSEvents stream on the notes root
├─ NoteIndex (actor)      folded text, query, rank, snippets
└─ Settings               UserDefaults-backed, KeyboardShortcuts, SMAppService

WebContent process (WKWebView)
└─ web/src
   ├─ bridge/   typed messages to and from Swift
   ├─ editor/   CodeMirror setup, keymaps, smart lists, paste, completions, state cache
   ├─ preview/  render pipeline, DOM morphing, scroll sync, task toggles
   └─ flavors/  profiles.ts, markdown-it plugin setup, lezer extensions, Margin rules
```

The web view is created and loaded at app launch and never torn down. Opening the panel only orders it front. A cold web view load measured 159 to 221 ms in the spike, which is why.

### Data model

Swift, in `App/Notes/`:

```swift
/// Path relative to the notes root, POSIX separators, NFC normalized. The identity of a note.
struct NoteID: Hashable, Codable, Sendable { let relativePath: String }

enum LineEnding: String, Codable, Sendable { case lf, crlf, cr }

enum TextEncoding: String, Codable, Sendable { case utf8, utf16LittleEndian, utf16BigEndian }

/// How the file looked on disk, so a save writes the same shape back.
struct TextShape: Codable, Equatable, Sendable {
    var encoding: TextEncoding      // UTF-16 always has a BOM; anything else opens read-only
    var hasBOM: Bool
    var lineEnding: LineEnding      // the majority style when a file mixes them
    var endsWithNewline: Bool
}

struct NoteMeta: Identifiable, Hashable, Sendable {
    let id: NoteID
    var title: String               // file name without extension
    var folder: String              // relative folder path, "" for root
    var modified: Date
    var size: Int
}

struct LoadedNote: Sendable {
    let meta: NoteMeta
    let text: String                // LF-normalized for the editor
    let shape: TextShape
    let diskDigest: Digest          // SHA-256 of the exact bytes read
    let readOnlyReason: String?     // set when the bytes are not UTF-8 or UTF-16 with a BOM
}

enum SaveState: Equatable, Sendable {
    case clean(version: Int)
    case dirty(version: Int, since: ContinuousClock.Instant)
    case saving(version: Int)
    case failed(version: Int, message: String)
}

enum EditorMode: String, Codable, Sendable { case edit, split, preview }
```

TypeScript, in `web/src/bridge/protocol.ts`, mirrors every message type. Shared JSON fixtures in `bridge/fixtures/` decode in both a Swift test and a Vitest test, so drift on either side fails a test.

### The bridge

One `WKWebView`. Native calls into JavaScript with `callAsyncJavaScript` on a single `window.margin` object. JavaScript calls native through one `WKScriptMessageHandlerWithReply` named `margin`. Every message is a tagged union with a `type` field.

Native to web:

- `openDocument {id, epoch, text, profile, selection?, scrollTop?, highlightTerms?, readOnly?}`, where `epoch` counts openings and `readOnly` is the banner text for a note Margin cannot edit
- `applyExternalText {id, text} -> {applied, reason?}` applies a disk change as one replacement between the common prefix and suffix, so the cursor and scroll stay. The page refuses it with `unsaved` while it holds unsaved text or while a save or flushed text has no answer from native, and with `otherNote` while it shows another note. An applied change stays out of the undo history, so ⌘Z cannot bring back the old text and save it over the outside edit
- `flush {} -> {id, epoch, version, text} | null` returns unsaved text, used before close, switch, sleep and quit
- `saveReport {epoch, version, outcome, reason?}` tells the page what happened to the text a flush returned, once native has written it
- `notice {text}` shows a toast for 6 s. `markDeleted {id}` shows "Deleted on disk" until the next save writes the note, and `markRestored {id}` takes it away when the file comes back with the bytes Margin holds. `noteMoved {from, to}` points the page's saves at the new name
- `renderHTML {} -> {title, html}` returns the open note as one self-contained HTML document, for copy, export and print
- `showShortcuts {shortcuts}` shows the shortcut sheet, or closes it when it is open, with native's rows as `{keys, action, place}`
- `setMode {mode}`, `setSettings {...}`, `runCommand {name, text?}` for menu-driven editor commands, where `text` is the query for `find` and `findAndReplace`, and `outline` opens the outline
- `templates {list}` holds the folder's templates as `{name, text}`, and an empty list clears what the page held
- `snippets {text?, problem?}` holds the text of `.margin/snippets.json`, or why native could not read it, and neither when the folder has no such file
- `schemaConfig {text?, problem?}` holds the text of `.margin/schema.json` the same way (M21.3)

Web to native:

- `ready {bundleHash}` once the page loaded. The app logs the hash. The e2e suite checks it equals the hash of the current web build, so a stale bundle fails the run.
- `save {id, epoch, version, text} -> {outcome, reason?}` after 400 ms without typing, and at most every 3 s while typing continues. Native answers after the write, with `written`, `unchanged`, `stale`, `readOnly` or `failed`
- `openLink {href}`, `openWikiLink {target, create}`, which the preview and ⌘-click in the editor both send
- `listNotes {} -> {ids}` returns every note's id, sorted by path, each time the `[[` list opens
- `readClipboard {} -> {text}` returns the clipboard's plain text, or nothing when it holds none, for a snippet that prints `$CLIPBOARD`
- `newNoteFromTemplate {template}` names the template chosen in the palette, and native asks for the new note's title
- `pasteImage {mime, base64} -> {relativePath}` writes a pasted or dropped image into the attachments folder and answers with its path from the notes root, or refuses with the reason
- `perf {name, ms}` for the perf harness, compiled out of Release

Native writes only when `epoch` is the open note's current opening and `version` is newer than the last written version for that note. The page counts text as saved only on `written`, `unchanged` or `stale`. On `failed` or `readOnly` the text stays unsaved, so the next autosave or flush retries it, and a banner reads "Could not save" with the reason until a save works. A note switch whose flush fails keeps the note open.

### File safety

These invariants hold for every build. Each has a named test in `AppTests/FileSafetyTests.swift` or the e2e suite.

1. **Never write a file the user did not change.** Opening, viewing, scrolling and switching notes never write.
2. **Round trip is byte-exact.** Open then save with no edit writes nothing. Open, type a character, delete it, and save writes bytes identical to the original, including BOM, line endings, trailing newline and Unicode normalization. A property test runs this over generated files. Margin compares text by its UTF-8 bytes, so an edit that only changes normalization is saved. A file with mixed line endings takes its majority ending, LF on a tie, on the first real edit.
3. **Typing reaches disk.** Text is on disk within 3 s of the last keystroke, and before panel close, note switch, system sleep and quit finish. Quit uses `applicationShouldTerminate` returning `.terminateLater` until the flush completes. Sleep is held through `IORegisterForSystemPower` until the flush completes or about 2 s pass, then `IOAllowPowerChange` lets it go ahead. A note switch flushes before and after reading the next note, so text typed during a slow read is written too.
4. **Writes are atomic and keep metadata.** Write to a temporary file in the same folder, then `FileManager.replaceItemAt`, which keeps creation date, Finder tags and extended attributes. All reads and writes go through `NSFileCoordinator` so iCloud Drive sees them.
5. **No edit is lost on an external change.** See "External changes".
6. **Delete is recoverable.** Delete uses `FileManager.trashItem` and keeps the Trash URL for in-app undo during the session.
7. **Snapshots.** On save, if the newest snapshot of that note is older than 10 minutes, copy the previous disk version to `~/Library/Application Support/Margin/Snapshots/<notes folder name> <hash of its path>/<relative path>/<UTC timestamp>.md`, so two notes folders never share history and a clock change never skips one. Keep 7 days. The status item menu has Browse Snapshots… which opens the folder in Finder. This is the safety net while Margin is young.
8. **Encoding.** UTF-8 with or without BOM and UTF-16 with BOM open and save in their original encoding. Anything else opens read-only with a banner saying so. Text with a U+0000 in it counts as anything else, because UTF-16 without a BOM decodes as UTF-8 full of NULs.

### External changes

`FolderWatcher` runs an FSEvents stream on the notes root with file-level events and 100 ms latency. Events update `NoteIndex` and the list: a changed note is read again, a changed folder is scanned, and a path that is gone removes the note or every note under that folder. A changed folder inside a skipped one, such as `node_modules` during an install, is not walked. The stream also watches the root itself, so a renamed, deleted or unmounted root counts as changed. When FSEvents reports dropped events, a changed root, a mount or an unmount, Margin rescans the whole folder. A root that is gone scans as empty, which empties the list and marks the open note deleted. For the open note:

- If the disk digest equals the digest of the bytes Margin last read or wrote, ignore the event. This covers the event Margin's own write causes.
- If the editor has no unsaved changes, apply the disk text with `applyExternalText`, which keeps the cursor and scroll.
- If the editor has unsaved changes, write the disk version, byte for byte, to `<title> (conflict <yyyy-MM-dd HHmm>).md` next to it first, numbered from 2 if that name is taken, then save the editor text to the note and show a toast naming the conflict file. A page that refuses because it shows another note gets no copy.
- Margin takes the disk version as the note's base only after the page applied it or the conflict copy exists. If either fails, the outside edit is still news to the next save.
- Every save reads the file first. FSEvents holds an event for 100 ms, so a save can reach the disk before Margin hears of an outside edit. When the bytes on disk are not the ones Margin last read or wrote, the save writes them to a conflict copy first and the toast names it.
- If the file was deleted while open, or a folder above it was, keep the text in the editor, show "Deleted on disk", and recreate the file on the next edit. When a delivery or a rescan finds the file again, the banner goes, through `applyExternalText` for new bytes or `markRestored` for the same ones.
- If the file was renamed outside Margin, follow it when a new path has the inode Margin last read or wrote, even when the two halves arrive in separate deliveries, otherwise treat it as delete plus create. A save the page posted under the old name before it heard `noteMoved` is written under the new one.
- The user can open another note or folder while a delivery waits on the store, the index or the page. After each of those awaits Margin checks that the open note, its opening and the folder are the ones it started with, and stops if any changed.
- A note still in iCloud Drive shows through its hidden `.<name>.icloud` placeholder. The list and the title search show it under its real name. Opening it asks iCloud to download it and shows it read-only with "Margin is downloading this note from iCloud." until the file arrives, then opens it with its text. Until then a save to it is refused as read-only. If iCloud refuses the download request, the banner reads "iCloud would not download this note." instead.

A storm test creates, edits and deletes 1,000 files outside the app and checks that the index matches the disk afterwards.

### Search

`NoteIndex` is an actor that keeps, for each note, the title, folder and body folded for case and diacritics with `String.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)`, plus heading line ranges. Queries scan in memory. The index builds at launch with a task group reading files concurrently. The list shows titles from the directory scan before the bodies finish indexing. The same read finds each note's links outside code, wikilinks, embeds, Markdown links and images, from the text as written, and the index keeps them in a link graph with the notes that link to each note. A wikilink names a note by the rule the preview follows, through maps built once per note list; a change to which notes exist resolves every link again, and an edit resolves only its note's. The graph keeps each note's links as written and works out what they name when asked, so a large folder's graph stays small.

If the in-memory scan misses the search budget on the 5,000-note corpus, switch to SQLite FTS5 with the trigram tokenizer through the system `libsqlite3`, and log the measurement that forced it.

Ranking is a pure function `rank(query:note:) -> Score?` with table-driven tests that assert exact orderings.

### Rendering pipeline

1. markdown-it parses the text with the active profile's plugins into top-level blocks, whose HTML joins to exactly what it renders for the whole note. An edit re-parses only the blocks it touched plus one on each side, and keeps that window when both outer blocks render as they did. A note with link references, footnotes, abbreviations, a table of contents or front matter, an edit to a heading, or a window that fails the check takes a full parse. Raw HTML left open, such as `<details>` around Markdown, holds the blocks after it, so each block parses on its own as it does inside the whole note. Every block token carries `data-source-line`, counted from the line its preview block starts on, so a block's HTML stays the same when lines above it come or go. Each block's start line is kept beside it.
2. DOMPurify sanitizes each changed block with an allow-list. Script, event handlers, `iframe`, `object`, `embed`, `form`, `style` elements and `javascript:` URLs never survive. Like GitHub's sanitizer, it also drops `style` attributes, every form control except a task checkbox, and `svg use`. Remote images stay while the remote images setting is on. Table column alignment travels as an `align` attribute, which the sanitizer keeps, as GitHub's does, while the `style` attribute markdown-it and multimd-table write would not survive.
3. A block whose HTML did not change keeps its nodes. idiomorph morphs a changed block into the old block at its place, so unchanged nodes, images and diagrams stay put.
4. KaTeX renders math with its own stylesheet and fonts, Shiki highlights code in Margin's grey themes, and Mermaid renders diagrams. Each result is cached by its source, and a rebuilt block takes cached results before the morph, so retyping in or near them does not redo them. The cache drops what the preview no longer shows once it holds twice that plus 64 entries. Mermaid and Shiki languages load on first use.
5. Scroll sync maps editor lines to preview elements through `data-source-line` plus their block's start line, and interpolates by line between those anchors. The pane the reader scrolls leads until it has been still for 200 ms, and the other pane's scroll events are ignored meanwhile, which covers both the sync's own scrolling and CodeMirror correcting its scroll position after it measures lines. Opening a note or entering split mode lines the preview up with the editor after the next render.

markdown-it-multimd-table builds a state machine on every line it tries, and markdown-it-attrs tries a dozen patterns on every token. Margin skips the first on lines with no `|` and no leading `[`, and the second on notes with no `{` it could read. A test holds both shortcuts to the plugins' own output on every spec example and fixture.

Rendering runs on the next animation frame after a change, never on every keystroke when keystrokes arrive faster than frames.

### Security

- The page loads from `margin-app://` with a CSP of `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data: https:; font-src 'self'; connect-src 'none'`. When remote images are off, `https:` leaves `img-src`.
- `margin-file://` serves images and attachments from the notes root only. The handler resolves symlinks and `..`, and refuses any path outside the root. Tests cover traversal, symlinks pointing out of the root, and percent-encoded paths.
- `WKNavigationDelegate` cancels every navigation except the initial page load and hands links to `NSWorkspace` or to Margin's note opener.
- Note content never runs script, because DOMPurify strips it before it reaches the DOM and the CSP blocks inline script.

### Panel behavior

- `NSPanel` subclass with `canBecomeKey` true, style `.nonactivatingPanel` plus resizable borders, `collectionBehavior` `[.canJoinAllSpaces, .fullScreenAuxiliary]`, level above normal windows.
- Position is a pure function of the status item button's screen frame, the pointer, the screens' visible frames and the panel size (`PanelPosition.frame`). The panel's top edge sits 4 points under the menu bar, centered on the icon, clamped 8 points inside the visible frame, which leaves out the notch and the Dock, and the panel shrinks to fit a screen too small for it. With no icon on screen, as after the hotkey or when the menu bar hides the icon, it centers on the screen with the pointer. Table tests cover a notched MacBook display, an external display, a display arranged above the main one, an icon near either edge, a Dock on the left and a small screen.
- The hotkey opens the panel on the screen that holds the mouse pointer.
- Opening the panel makes Margin the active app, so dictation, the emoji picker and Writing Tools reach it. Closing it hides Margin, so the app the user was in comes back to the front, unless another Margin window such as Settings is open.
- Globe-F, ⌃⌘F and ⌘⇧F set the panel to its screen's visible frame and remember the frame it left, and the same keys put it back. While the panel fills the screen its text fills the width, with no line width limit, and the limit kept in Settings comes back with the panel. While the panel is open, a local key monitor takes all three keys ahead of the page and the menus, and a held key toggles once. The Window menu holds Enter Full Screen on ⌃⌘F and a hidden item on Globe-F, since macOS does not turn Globe-F into ⌃⌘F for this panel. The menu bar never shows for a menu bar app, so the note menu holds Enter Full Screen too. Each item reads Exit Full Screen meanwhile. Closing the panel forgets the expanded state, and it opens next at the size it left. A drag while full keeps nothing. The `panel` log category records which key or menu fired and the frame that resulted.
- `AppDelegate` installs a hidden main menu with App, Edit, View and Note menus. Without it, ⌘A, ⌘C, ⌘V, ⌘X and ⌘Z do nothing in an `LSUIElement` app; the spike proved this.
- Open and close animate with a short fade and 4-point slide (`PanelMotion`), 0.15 s in and 0.12 s out, skipped when Reduce Motion is on. The panel's content is an `NSVisualEffectView` behind the window, and the window itself is clear.
- Closing the panel flushes the open note before it orders out, waiting at most 200 ms. A page that has not answered by then keeps flushing after the panel is gone, up to 2 s a step, so a stuck web view never keeps the panel on screen.
- A click in another app closes the panel unless it is pinned. ⌃⌘P or the pin glyph beside the search field pins it; the glyph is filled and in the label color while pinned. ⌘W closes the panel, and Esc that neither the search field nor the page takes closes it.
- The panel opens at the size the user last resized it to, never under its minimum. Debug runs with `-MarginNotesRoot`, as tests and `make shot` use, remember a resize only while they run.

### Panel anatomy

Sizes are points. Colors are system color names or neutral values only. `docs/next/ui-research.md` U1 to U12, U19 and U20 gives each one's evidence, and each names the color or bar it dropped from its reference app.

- **Surfaces (U10).** The search band and the list column sit on an `NSVisualEffectView` with the `.sidebar` material. The editor column, from the band's hairline to the panel's bottom, draws `textBackgroundColor` behind the transparent web view. Labels on the glass use the label color family.
- **Search band (U1, U3).** 52 points tall across the panel's full width, ended by one `separatorColor` hairline. The field has no bezel, border or pill. Its text and placeholder are the system font at 17 points regular, and the placeholder reads "Search or create a note" in `placeholderTextColor`. A `magnifyingglass` symbol at 15 points in `secondaryLabelColor` sits 18 points from the leading edge, and the text starts 44 points from it. The pin glyph sits at the trailing edge, 14 points in, at 16 points in a 28-point hit area. While the field holds focus the whole band takes a neutral fill, black at 3.5% in light and white at 6% in dark. While the field holds text, the band shows the action Return takes, a ↩ keycap and "Open" in 12-point `secondaryLabelColor`, or "Create" when the Create row is the selection or the only row, 12 points before the pin glyph. An empty field shows no hint.
- **Keycaps (U2).** One native `KeycapView` and the page's `.keycap` class draw a key in the system font at 11 points medium, `secondaryLabelColor`, on black 6% in light and white 10% in dark, with a 1-point `separatorColor` hairline, a 4-point radius, 1 point of vertical and 5 of horizontal padding, and an 18-point minimum width. A chord draws one keycap per key, 2 points apart.
- **List header (U6).** 30 points. The folder menu, "All Notes ⌄" or the folder's name, in 13-point semibold `labelColor`. The count lives in the footer alone, so the column never shows one number twice. All Notes carries the notes root as its menu item subtitle, with the home folder written as `~`, such as `~/Documents/Margin`. The menu ends with a separator and Show Notes Folder in Finder.
- **List rows (U4).** 70 points tall. The title is 13 points, medium weight, `labelColor`, and semibold on the selected row. The time is 11 points `secondaryLabelColor` on the title's baseline at the right. Under the title, two lines of 12-point text with a 15-point line height in `secondaryLabelColor`, cut at the end of the second line with an ellipsis. With an empty search the text comes from a pure function `plainPreview(text)` that skips front matter, removes heading marks, list and task markers, quote marks, emphasis marks, inline code ticks, image syntax and link targets, keeps link text, skips fence lines and joins lines with a space. With a search it is the snippet around the first body match, with the matched words heavier and in `labelColor`. A note in a subfolder starts the first line with its folder path in `tertiaryLabelColor` and " · ". The row's text starts 12 points in, and a hairline sits under each row.
- **Sections and pins (U5).** With an empty search the list shows Pinned, Today, Yesterday, Previous 7 Days, Previous 30 Days, one section per month of this year by name, then one per earlier year, and an empty section does not show. Scrolling to a section's first note brings its header into view with it. Days count by calendar day in the user's time zone. Today holds today and any later date, Yesterday the day before, Previous 7 Days the 2 to 7 days before, and Previous 30 Days the 8 to 30 days before, even across a new year. A month section holds older notes from this year, and a year section older notes from that year. Any search text shows one section with no header, in rank order, with pinned notes where they rank. A section header is 26 points tall with its label in the system font at 10 points bold, uppercase, tracked 0.04 em, `secondaryLabelColor`, 12 points from the leading edge and 7 points above the header's bottom. A pinned row shows a `pin.fill` glyph at 9 points in `tertiaryLabelColor` before its time. Pin Note and Unpin Note, ⌥⌘P, sit in the Note menu, the row's context menu and the editor header's note menu. Pins live in `~/Library/Application Support/Margin/pins.json` as `{"version": 1, "roots": {"<hash of the notes root path>": ["<relative path>", …]}}`, never in a note, since file safety invariant 1 rules out a `pinned:` key. A rename or a move inside Margin, or one followed through FSEvents, updates the path, and a note that goes to the Trash leaves the list.
- **List footer (U7).** 28 points under the list with a hairline above it, level with the editor's counts bar, which grows to the same 28 points so the two hairlines meet in one line. On the left, "7 notes", or "3 of 120 notes" while searching, in 11-point `secondaryLabelColor` with tabular digits. The count is of the notes in the folder menu's scope. An empty folder leaves it blank, since the list says "No notes" above it. On the right, a borderless `square.and.pencil` button at 14 points in `secondaryLabelColor` that does New Note, with the tooltip "New Note ⌘N". A tooltip is plain system text, so the chord shows as glyphs rather than a keycap.
- **Row context menu (U8).** A right-click or control-click on a row shows Pin Note, Rename…, Reveal in Finder, Copy Wikilink (`[[Title]]`, or `[[folder/Title]]` when two notes share the title, as the `[[` list does), and Move to Trash. Each acts on the clicked row, not the open note. Copy Wikilink writes the title alone when no other note shares it, so a note added later with the same title never takes the link over. The items show the main menu's shortcuts. While the menu is open the clicked row shows a neutral fill at half the selection's strength, never the system's accent outline, and a header or the Create row shows no menu.
- **List focus (U9).** While the note list holds focus, the selected row's fill is black 10% in light and white 16% in dark. While it does not, the fill is black 6% and white 10%. Typing a printable character other than a space while the list holds focus moves focus to the search field and adds the character to the end of its text, so the list never type-selects. While searching, the open note's row stays selected when it matches. Otherwise the first row is highlighted without opening its note, so the row Return acts on shows, and a click on that row opens it.
- **Editor header (U11).** A native 38-point bar over the editor column with a hairline under it. On the left, 20 points in, the folder path in 12-point `tertiaryLabelColor` and " / ", then the title in 13-point semibold `labelColor`, cut in the middle when long. A click on the title starts Rename, as ⌘R does. On the right, three borderless 26 by 22 point buttons for Editor, Split and Preview, with the symbols `text.alignleft`, `rectangle.split.2x1` and `eye` at 13 points. The active mode's button sits on a neutral fill of black 8% in light and white 14% in dark with a 6-point radius and a `labelColor` symbol, and the others use `secondaryLabelColor`. Each has a tooltip with its name and chord, "Editor ⌘1", in plain text, since a tooltip cannot draw a keycap. Then a 10-point gap and an `ellipsis.circle` pull-down with Pin Note, Rename…, Reveal in Finder, Copy as HTML, Export…, Print…, Enter Full Screen and Move to Trash, each note action acting on the open note even when a search has another row selected. The bar hides when no note is open. The read-only and save-failure banners stay under it.
- **Empty states (U12).**
  - An empty notes folder shows in the editor column, 28 points from its top and 32 from its leading edge, "No notes yet" in 15-point semibold `labelColor`, then "Type a title above and press ↩." in 13-point `secondaryLabelColor` with ↩ as a keycap, then three hint rows 8 points apart, each a keycap chord and a label in 12-point `secondaryLabelColor`. The rows are the panel hotkey as Settings holds it (default ⌃⌥N) with "Open Margin from any app", ⌘/ with "Every shortcut", and ⌘, with "Settings". The list column shows "No notes" in 12-point `tertiaryLabelColor`, centered.
  - A search with no match shows "No notes match" in 12-point `tertiaryLabelColor`, centered in a 26-point row above the Create row, a section header's height.
  - The Create row always shows a `plus` symbol at 13 points in `secondaryLabelColor`, then `Create "x"` in 13-point semibold `labelColor`, then a ↩ keycap 12 points from the right, centered in a 70-point row, a list row's height.
  - After the first-run folder question, an empty folder shows the empty state above. Margin writes no welcome note.
- **Settings (U19).** A Show in Finder button sits beside Choose… for the notes folder. Switches and checkboxes take a neutral tint, `labelColor`, in both appearances.
- **Increase Contrast (M17.4).** With the system's Increase Contrast on, which the page sees as `prefers-contrast: more`, the three quiet tokens are set to reach 4.5 to 1 against what is behind them, the editor's surface with any fill between laid over it. On white the secondary label is black at 0.68, the tertiary label at 0.6 and the hairline at 0.56, for ratios of 7.86, 5.74 and 4.94 on the bare surface. On rgb(30, 30, 30) they are white at 0.76, 0.62 and 0.64, for 10.07, 7.13 and 7.51. The dark values are set by the hardest place, a keycap on the chosen row of the slash menu, whose text reads 4.73 and whose edge 4.81 (M17.F4). Every dimmed syntax mark, bullet, checkbox edge, keycap, answer, rule and quote bar reads one of the three, so each follows. Without Increase Contrast nothing changes, and a hairline stays near 1.3 to 1.
- **Motion (U20).** The panel keeps its 0.15 s and 0.12 s fade and slide. The selection popover, the slash list and the empty state fade in over 0.12 s. Reduce Motion skips every fade. Nothing in the list animates when the selection moves.

## Visual design rules

These come from the owner's standing rules and override any framework default.

- An accent color never touches a border, outline, ring or stroke, in any state, including selected, active, focused and hovered.
- Every border is one neutral hairline on a neutral surface.
- Show selection with a brighter neutral surface and heavier type, never an outline. A chosen row in a list, such as the `[[` list or the outline, sits on the neutral `--chosen` surface. Selected text is the one place the user's highlight color shows, since the page's label, selection and hairline colors are WebKit's `-apple-system-*` keywords, which also carry Increase Contrast.
- No stacks of identical rounded cards. The note list is rows separated by hairline dividers, and type weight and size carry the hierarchy.
- Never tint a fill and border it in the same color. Alerts, callouts and toasts differ by glyph and word, not by a colored box. They must still read in greyscale.
- No per-item color cycling. No accent-to-accent gradients.
- Code highlighting uses Margin's own grey themes: keywords bold, strings and punctuation a lighter grey, comments italic and lighter still. Links are text-colored with a neutral underline, and highlights and code sit on a neutral surface.
- Saturated color only marks live state, such as the pin glyph while pinned or a save failure.
- Keyboard focus follows the same rule. The search field and the Settings controls show focus as a brighter neutral surface, never the system's blue ring. The owner ruled this on 2026-11-03.
- No em dashes in any user-facing string.

`tools/lint-design.mjs` fails the build on CSS that sets `border`, `outline`, `box-shadow` or `stroke` from an accent token, and on any em dash in Swift string literals or web UI strings.

## Performance budgets

Measured on this Mac (M5 Pro, 48 GB) with Release builds, by `make perf`, which writes `docs/perf.md`. A budget is never loosened to pass. If one cannot be met, the box stays open with the measurements.

| Metric | Budget | How it is measured |
| --- | --- | --- |
| Panel open, click to first frame with focus, warm | ≤ 50 ms p95 | signposts from the status item button's `performClick(nil)`, called in process, to the first display link frame after the panel is key with the search field focused, 5 warm-up and 50 measured runs. It leaves out event delivery from the window server and the web view's own paint |
| Cold launch to panel-ready | ≤ 600 ms | from `main` to web view `ready`, the slowest of 10 launches of a Perf build, by `make perf-app` |
| Keystroke handling in the editor, 1 MB note | ≤ 8 ms p95 | Playwright WebKit, 2,000 keystrokes 20 ms apart. Busy time from keydown to the microtask after `input`, plus the work in the next animation frame callback. It leaves out the idle wait for that frame and any work CodeMirror defers to a later task. `docs/perf.md` also shows elapsed keydown to next frame, idle wait included |
| Long tasks while typing for 60 s | none over 50 ms | longest main-thread gap in a 4 ms timer heartbeat, Playwright WebKit, because WebKit has no long-task entries |
| Keystroke handling in the editor, 1 MB note, hidden syntax on | ≤ 8 ms p95 | Playwright WebKit, 2,000 keystrokes 20 ms apart. Busy time from keydown to the microtask after `input`, plus the work in the next animation frame callback. It leaves out the idle wait for that frame and any work CodeMirror defers to a later task. `docs/perf.md` also shows elapsed keydown to next frame, idle wait included |
| Long tasks while typing for 60 s, hidden syntax on | none over 50 ms | longest main-thread gap in a 4 ms timer heartbeat, Playwright WebKit, because WebKit has no long-task entries |
| Keystroke handling in the editor, 1 MB note, AI reply streaming | ≤ 8 ms p95 | The same measure over 500 keystrokes, with a chunk reaching an open proposal every 50 ms |
| Long tasks while typing for 60 s, AI reply streaming | none over 50 ms | The same heartbeat, with a chunk reaching an open proposal every 50 ms |
| Keystroke handling in the editor, 1 MB note, 1,000-row result open | ≤ 8 ms p95 | Playwright WebKit, 2,000 keystrokes 20 ms apart on the line below a 1,000-row result in view, the busy-time measure above, by `make perf-page ONLY=query.perf.ts` |
| Long tasks while typing for 30 s, a 1,000-row result arriving | none over 50 ms | The same 4 ms heartbeat while typing for 30 s, with a held 1,000-row reply released 10 s in, so the table draws mid-typing |
| Search per keystroke, 5,000-note corpus, 50 MB | ≤ 10 ms p95 | XCTest `measure` over a fixed query list |
| Schema check, 300-table note | ≤ 8 ms p95 | `performance.measure` around the parse and the rules, in headless WebKit, after each edit |
| Agent search_notes over the socket, 5,000-note corpus | ≤ 100 ms p95 | `AgentPerfTests` sends seven queries ten times each over the real socket to the app's own tools |
| Base evaluation, 5,000-note corpus | ≤ 50 ms p95 | `BasePerfTests` evaluates five bases twenty times each over the indexed corpus, from an equality to no filter at all, which gives every note as a row, by `make perf-search`. A view draws 300 ms after typing stops, so this keeps a drawn base within a tenth of a second with the bridge and the table |
| Calc re-evaluation per keystroke, 500-line calc note | ≤ 4 ms p95 | Playwright WebKit, 200 keystrokes 30 ms apart into the middle of a seeded `calc: true` note of 500 lines that mixes variables, units, rates, percentages, currency, dates and prose. The `calc-evaluate` measure around each evaluation of the note's answers, rounded to WebKit's 1 ms timer |
| Preview update, 2,000-line mixed note | ≤ 16 ms p95 after first render | Playwright WebKit, edit-to-morph-complete. 300 keystrokes 50 ms apart into the middle of the note, in the default All profile. Busy time from keydown to the microtask after `input`, plus the next frame from its first callback until the morph is done and layout is flushed. It leaves out the idle wait for that frame. `docs/perf.md` also shows render to morph alone and elapsed keydown to morph, idle wait included |
| Index build, 5,000 notes | ≤ 1.5 s, UI usable throughout | signposts |
| Open a 10 MB note | ≤ 300 ms to editable | from `open` to the page applying the note, the slowest of 4 notes of 10 MB opened once each after launch settles, so none comes from the page's state cache, by `make perf-app` |
| Idle CPU, panel hidden | ≤ 0.1% average over 60 s | CPU time from `ps` across 60 s, corpus indexed, by `make perf-app` |
| Memory, app plus WebContent, corpus indexed, 1 MB note open | ≤ 200 MB physical footprint | `footprint` of Margin plus the WebContent processes it started, by `make perf-app` |
| Memory, app plus WebContent, corpus indexed, 1 MB note with a 1,000-row result | ≤ 175 MB physical footprint | The same `footprint` reading by `make perf-app`, after a SQLite query of 1,000 rows ran from the note through the real driver. The probe refuses a run whose log does not show 1,000 rows reaching the page, and records how many the table drew |

`make corpus` generates the deterministic 5,000-note corpus with a fixed seed, mixing every flavor.

## Verification

Tests alone are not proof that a feature works. A plan box closes only with the evidence it names.

- **Swift unit tests** (`AppTests`). File safety, line endings, encodings, NoteIndex ranking, panel positioning math, bridge fixture decoding, scheme handler path guards.
- **Web unit tests** (Vitest). The CommonMark 0.31.2 spec examples pass 100% in the CommonMark profile, compared byte for byte with no HTML normalization. `make spec` prints the counts. The cmark-gfm extension spec examples pass in the GitHub profile. One fixture pair per extension per profile in `web/fixtures/flavors/`, plus every conflict case. Sanitizer cases.
- **Web behavior tests** (Playwright WebKit). The built editor page loads with a fake bridge. Keyboard scenarios assert document text and DOM: smart lists, every editor shortcut, paste handling, find and replace, wikilink completion, preview checkbox toggles, scroll sync.
- **End-to-end tests** (XCUITest). The real app, real status item, a temporary notes folder passed with `-MarginNotesRoot <path>` (Debug only). Create, search, edit, rename, delete, undo delete, quit-flush, Esc rules, outside-click close, pin, ⌘A and friends in both the search field and the editor, ⌘⌫ meaning in the editor versus the list.
- **Accessibility audit**. `XCUIApplication.performAccessibilityAudit()` on the panel in every mode. VoiceOver labels on every control.
- **Soak**. A seeded random-action run for 30 minutes through the e2e harness. Zero crashes, `leaks` finds nothing beyond what an idle launch of the same build leaks, and the notes folder matches the model's expectation at the end. macOS 26.5.1 leaks three LinkServices connections in every AppKit app at launch, which is why the soak compares against an idle launch.
- **Watch it fail**. Every new test or harness fails once on purpose before it counts, with the failure output quoted in `docs/trail.tsv`. A harness that can only pass is not a test.
- **Screenshots** capture the panel window only, never the full screen, because the full screen shows the owner's other work.

## Repository layout

```
margin/
├─ AGENTS.md              rules for agents, CLAUDE.md links to it
├─ Makefile               every command the loop runs
├─ project.yml            XcodeGen
├─ App/                   Swift sources and Resources (Web/ is build output, gitignored)
├─ AppTests/              XCTest
├─ AppUITests/            XCUITest
├─ bridge/fixtures/       shared message fixtures
├─ web/                   TypeScript, Vite, Vitest, Playwright
│  ├─ src/{bridge,editor,preview,flavors}/
│  ├─ fixtures/flavors/
│  ├─ spec/               vendored CommonMark and cmark-gfm spec files
│  └─ e2e/
├─ tools/                 corpus generator, perf report, design lint, dependency age check, screenshot helper
├─ spikes/                throwaway evidence, never imported
└─ docs/                  SPEC.md, PLAN.md, LOOP-PROMPT.md, trail.tsv, perf.md, flavors.md
```

## Appendix A. Research and evidence

Gathered 2026-10-24.

- **sbarex/QLMarkdown** (GPL-3.0, 3,679 stars). A Quick Look extension built on cmark-gfm with added emoji, highlight, math (MathJax), Mermaid, MkDocs admonitions, sub and superscript, syntax highlighting (Andre Simon's Highlight) and YAML header extensions. Margin uses its extension list and file types (`.rmd`, `.qmd`, `.mdx`, `.mdc`) as a checklist. Its README confirms the `~` conflict between subscript and strikethrough. Margin copies none of its code, because GPL-3.0 would bind the whole app.
- **MarkEdit-app/MarkEdit** (MIT, 5,886 stars, pushed 2026-10-22). A native Mac Markdown editor on CodeMirror 6 in WebKit. Its README reports a 4 MB app that handles 10 MB files, with force-touch lookup, inline predictions and Writing Tools working. It is the precedent for Margin's editor choice. Its preview extension (MarkEdit-preview, MIT) uses markdown-it 15, KaTeX, Mermaid, DOMPurify, markdown-it-github-alerts and markdown-it-footnote, which matches Margin's renderer.
- **glushchenko/fsnotes** (MIT, 7,547 stars). A native notes app over plain files. Useful to read for folder and iCloud edge cases.
- **krzyzanowskim/STTextView**. TextKit 2 text view. Dual GPL and commercial license, so it is out.
- **slsrepo/Neon** (BSD-3). Incremental tree-sitter styling for TextKit. Only relevant if the editor moved native.
- **sindresorhus/KeyboardShortcuts** (MIT). Global hotkeys with a recorder view. Margin uses it.
- npm versions checked the same day. markdown-it 15.0.3, katex 0.19.1, mermaid 12.2.0, shiki 4.5.0, dompurify 3.4.17, idiomorph 0.8.0, @codemirror/lang-markdown 6.5.2, @lezer/markdown 1.8.1, @vscode/markdown-it-katex 1.1.2, markdown-it-github-alerts 1.0.1, markdown-it-obsidian-callouts 0.3.5 (Apache-2.0), markdown-it-multimd-table 4.2.3, markdown-it-attrs 5.0.1, vitest 5.0.5, vite 8.3.5, @playwright/test 1.64.1. All MIT or similarly permissive. Pin exact versions that are at least 14 days old on install day.
- Spike results are in `spikes/menubar-xcuitest/README.md`. XCUITest drives the menu bar app unattended, the hidden Edit menu is required, `WKWebView` typing works in the panel, and a cold web view load takes 159 to 221 ms.
- Machine. macOS 26.5.1, Xcode 26.6, Swift 6.3.3, XcodeGen, Node 24, Apple M5 Pro. A Developer ID Application identity is in the keychain, so Release builds can be signed.

## Appendix B. Alternatives rejected

- **Native NSTextView or TextKit 2 editor.** Best native text feel on paper. TextKit 2 has known scroll-height jumps on long documents, styling large files by hand is slow work, and the highlighter would be a second Markdown parser that drifts from the renderer. MarkEdit's numbers show CodeMirror in WebKit keeps the native text features anyway.
- **Tauri or another Rust shell.** Also renders through `WKWebView` on macOS, and the panel, focus and menu behavior would need Objective-C bindings written by hand. Swift gives AppKit directly.
- **Electron.** Over 100 MB for a menu bar utility. No.
- **cmark-gfm or comrak as the renderer.** Fast and correct for GFM, but every flavor beyond GFM would be C or Rust written by us, and math and diagrams still need JavaScript in a web view.
- **SwiftUI `MenuBarExtra`.** Cannot be resized, and opening or closing it from code needs private workarounds.
- **SQLite FTS5 from day one.** Kept as the fallback if the in-memory scan misses its budget, because the scan has fewer moving parts.
- **App Sandbox.** Margin is for the owner's own Mac. Hardened Runtime plus Developer ID signing, without the sandbox, keeps folder access and testing simple. Revisit for the Mac App Store.

## Appendix C. Risks

- **Key equivalents in the web view.** Menu shortcuts and CodeMirror keymaps can both claim a key. The e2e suite tests every shortcut in the editor and in the list.
- **⌘⌫ in the editor.** The Move to Trash menu item must not take ⌘⌫ while the editor has focus. Tested both ways.
- **iCloud Drive placeholders.** Files not yet downloaded appear as `.icloud` placeholders. Margin starts the download when the user opens one and shows the note as loading. Tested with a fake placeholder file, since real iCloud is not available to the test.
- **Mermaid size.** About 3 MB of JavaScript. It loads only when a note contains a Mermaid block.
- **XCUITest takes over the mouse and keyboard.** E2E runs disturb anyone using the Mac at the same time. The loop batches them at the end of a plan box.
