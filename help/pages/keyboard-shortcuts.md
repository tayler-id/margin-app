---
title: Keyboard shortcuts
section: Reference
order: 1
summary: Look up every default key in Margin by area, and change any of them in Settings or keybindings.json.
---

# Keyboard shortcuts

These are Margin's default keys, grouped as the [shortcut sheet](window-tour.md#the-shortcut-sheet) groups them. Press ⌘/ in Margin to see the same list with any keys you have changed. The id beside each command is the name to use in `keybindings.json` and `.margin/hooks.json`.

A key that macOS's text system already uses inside a text view keeps its macOS meaning in the editor. The [Shortcuts pane](settings.md#shortcuts) in Settings tells you when that happens.

## Global

| Keys | Command |
| --- | --- |
| ⌃⌥N | Open Margin's window, or bring it to the front, from any app. [Change it in Settings](panel.md#change-the-global-shortcut). |
| Your choice | Bring Margin's window to the front in one workspace, from any app. Set one for each workspace in Settings, Shortcuts. See [Work in several folders](notes-folder.md#work-in-several-folders). |

## Note

| Keys | Command | Id |
| --- | --- | --- |
| ⌘N | New Note | `native.newNote` |
| ⌘R | Rename Note | `native.renameNote` |
| ⌘⌫ | Move to Trash, from the list or search field | `native.trashNote` |
| ⌥⌘P | Pin Note | `native.togglePinNote` |
| ⇧⌘R | Reveal in Finder | `native.revealNote` |
| ⌘L | Find Notes, which puts the keys in the search field | `native.focusSearch` |
| ⌘↩ | Create Note from Search | `native.createFromSearch` |
| ⌘P | Print… | `native.printNote` |

## View

| Keys | Command | Id |
| --- | --- | --- |
| ⌘\ | Show or Hide Note List | `native.toggleList` |
| ⌃⌘S | Show or Hide Folders | `native.toggleFolders` |
| ⌘1 | Editor | `native.showEditor` |
| ⌘2 | Editor and Preview | `native.showEditorAndPreview` |
| ⌘3 | Preview | `native.showPreview` |
| ⌘+ or ⌘= | Bigger | `native.biggerText` |
| ⌘- | Smaller | `native.smallerText` |
| ⌘0 | Actual Size | `native.actualSizeText` |
| ⇧⌘M | Hide Markdown Syntax | `native.toggleHideSyntax` |
| ⌘D | Focus Mode | `native.toggleFocusMode` |
| ⌥⌘T | Typewriter Scrolling | `native.toggleTypewriter` |
| ⌘[ | Back | `native.goBack` |
| ⌘] | Forward | `native.goForward` |
| ⌘/ | Keyboard Shortcuts | `native.showShortcuts` |
| ⇧⌘P | Command Palette… | `native.showPalette` |
| ⌥⌘[ | Fold section | `editor.foldSection` |
| ⌥⌘] | Unfold section | `editor.unfoldSection` |

## Window

| Keys | Command | Id |
| --- | --- | --- |
| ⌘M | Minimize | `native.performMiniaturize` |
| ⌘W | Close Window | `native.closePanel` |
| ⌃⌘P | Keep on Top | `native.togglePin` |
| ⌃⌘F, Globe-F or ⇧⌘F | Enter Full Screen | `native.toggleFullScreen` |
| ⌘T | New Tab | `editor.newTab` |
| ⇧⌘W | Close Tab | `editor.closeTab` |
| ⇧⌘] | Next Tab | `editor.nextTab` |
| ⇧⌘[ | Previous Tab | `editor.previousTab` |

## Edit

| Keys | Command | Id |
| --- | --- | --- |
| ⌘Z | Undo | `native.undo` |
| ⇧⌘Z | Redo | `native.redo` |
| ⌘X | Cut | `native.cut` |
| ⌘C | Copy | `native.copy` |
| ⌘V | Paste | `native.paste` |
| ⌥⇧⌘V | Paste and Match Style, which pastes plain text | `native.pasteAsPlainText` |
| ⌘A | Select All | `native.selectAll` |
| ⌥⌘C | Copy as HTML | `native.copyAsHTML` |
| ⌥⇧⌘C | Copy Answer | `editor.copyAnswer` |
| ⌃⇧⌘→ | Expand selection | `editor.expandSelection` |
| ⌃⇧⌘← | Shrink selection | `editor.shrinkSelection` |

## Search field

These keys work while the [search field](find-and-create.md#search-your-notes) has the keys, and cannot be changed.

| Keys | Command |
| --- | --- |
| ↓ | Select the next note |
| ↑ | Select the previous note |
| ↩ | Open the note, or create one |
| Esc | Clear the search |

## Format

| Keys | Command | Id |
| --- | --- | --- |
| ⌘B | Bold | `editor.bold` |
| ⌘I | Italic | `editor.italic` |
| ⇧⌘X | Strikethrough | `editor.strikethrough` |
| ⇧⌘C | Inline code | `editor.inlineCode` |

## Blocks

| Keys | Command | Id |
| --- | --- | --- |
| ⌥⌘1 to ⌥⌘6 | Heading 1 to Heading 6 | `editor.heading1` to `editor.heading6` |
| ⌥⌘0 | Paragraph | `editor.paragraph` |
| ⇧⌘8 | Bullet list | `editor.bulletList` |
| ⇧⌘7 | Numbered list | `editor.numberedList` |
| ⇧⌘T | Task item | `editor.taskItem` |
| ⇧⌘L | Toggle the checkbox | `editor.toggleCheckbox` |
| ⇧⌘K | Fenced code block | `editor.fence` |
| ⌥⌘↑ | Move section up | `editor.moveSectionUp` |
| ⌥⌘↓ | Move section down | `editor.moveSectionDown` |
| ⌃⇧⌘↑ | Move block up | `editor.moveBlockUp` |
| ⌃⇧⌘↓ | Move block down | `editor.moveBlockDown` |
| ⇧⌘↩ | Run SQL block | `editor.runQuery` |

## Lists

These keys act where the caret is, and cannot be changed.

| Keys | Command |
| --- | --- |
| ↩ | Continue a list or quote |
| ⌫ | Remove a list, quote or heading mark |
| Tab | Nest a list item |
| ⇧Tab | Unnest a list item |

## Links

| Keys | Command | Id |
| --- | --- | --- |
| ⌘K | Link | `editor.link` |
| ⌘-click | Open a link. Cannot be changed. | |
| `[[` | Link to a note. Cannot be changed. | |

## Find

| Keys | Command | Id |
| --- | --- | --- |
| ⌘F | Find | `editor.find` |
| ⌥⌘F | Find and replace | `editor.findReplace` |
| ⌘G | Find next | `editor.findNext` |
| ⇧⌘G | Find previous | `editor.findPrevious` |
| ⌘E | Use selection for find | `editor.useSelection` |
| ⌥⌘R | Regular expressions in find | `editor.findPattern` |
| ⇧⌘O | Outline | `editor.outline` |
| Esc | Close find or outline. Cannot be changed. | |

## AI

| Keys | Command | Id |
| --- | --- | --- |
| ⌘J | AI Commands, while AI is on | `ai.menu` |

## Margin

| Keys | Command | Id |
| --- | --- | --- |
| ⌘, | Settings… | `native.showSettings` |
| ⌘Q | Quit Margin | `native.terminate` |

## Keys inside lists and sheets

Some lists have keys of their own, which work only while the list is open. Each page lists them:

- The Review list's Explain, Apply Fix, Dismiss and Propose Fix. See [Review SQL](schema-review.md).
- Use for this note in Compare flavors. See [Markdown flavors](flavors.md#compare-flavors).
- Accepting an AI proposal. See [AI in a note](ai.md#review-a-proposal).
- Moving through slides. See [Read the preview](preview.md#present-a-note-as-slides).

## Change a shortcut

1. Press ⌘, and open the Shortcuts pane.
2. Find the command. The filter ignores case and accents.
3. Click the command's keys and press the new chord. A chord needs ⌘, ⌃ or ⌥.

Press Esc to cancel, or Delete to remove the command's key. Click Reset beside a command to give it back its default key, or Reset All to restore every default. When two commands share a chord, the pane names both. Every command except the fixed ones above is listed, including those with no default key.

## Edit keybindings.json

Margin keeps your changes in `~/Library/Application Support/Margin/keybindings.json`. You can edit it by hand:

```json
{
  "version": 1,
  "bindings": {
    "editor.formatDocument": [{ "key": "f", "mods": ["ctrl", "alt"] }],
    "editor.findPattern": null
  }
}
```

This file gives [Format document](editor.md#tidy-a-note) the keys ⌃⌥F and takes ⌥⌘R away from [Regular expressions in find](find-and-replace.md#use-a-regular-expression). `null` removes a command's key. The modifiers are `cmd`, `ctrl`, `alt`, `shift` and `fn`. Margin reads the file when it starts and whenever the file changes. If the file has a mistake, Margin keeps the default keys and the Shortcuts pane shows the reason. Before Settings writes over a file that does not read, it moves it to `keybindings.json.bad`, so your work is not lost.

## Commands with no default key

These commands are in the palette and have no key until you give them one. Use their ids in `keybindings.json` or `.margin/hooks.json`.

| Command | Id |
| --- | --- |
| Properties | `note.properties` |
| New Note from Template… | `note.newFromTemplate` |
| Note Health | `native.showNoteHealth` |
| Share… | `native.shareNote` |
| Import… | `native.importDocument` |
| Insert Image… | `native.insertImage` |
| Export… | `native.exportNote` |
| Export Diagram… | `native.exportDiagram` |
| Export Notes Folder… | `native.exportNotesFolder` |
| Export Listed Notes… | `native.exportListedNotes` |
| Rename Tag… | `native.renameTag` |
| Rename Property… | `native.renameProperty` |
| Set Property on Listed Notes… | `native.setPropertyOnListedNotes` |
| Replace in Notes… | `native.replaceInNotes` |
| Copy as Markdown | `native.copyAsMarkdown` |
| Copy as Plain Text | `native.copyAsPlainText` |
| Larger Panel | `native.largerPanel` |
| Smaller Panel | `native.smallerPanel` |
| Default Panel Size | `native.defaultPanelSize` |
| Edit Without Marks | `native.toggleEditWithoutMarks` |
| Show Authorship | `native.toggleAuthorship` |
| Unfold all sections | `editor.unfoldAll` |
| Show in preview | `editor.showInPreview` |
| Line breaks | `editor.lineBreaks` |
| Compare flavors | `editor.compareFlavors` |
| Start Presentation | `editor.startPresentation` |
| Pin Reference Note… | `editor.pinReference` |
| Unpin Reference Note | `editor.unpinReference` |
| Layouts… | `editor.layouts` |
| Save Layout… | `editor.saveLayout` |
| Browse Backups… | `editor.browseBackups` |
| Open Tasks… | `editor.openTasks` |
| Format document | `editor.formatDocument` |
| Format Code Blocks | `editor.formatCodeBlocks` |
| Check Front Matter | `editor.checkFrontMatter` |
| Check Style | `editor.checkStyle` |
| Check Agent Files | `editor.checkAgentFiles` |
| Agent Context | `editor.agentContext` |
| Check Accessibility | `editor.checkAccessibility` |
| Record Macro | `macro.record` |
| Stop Recording | `macro.stop` |
| Copy Unformatted Answer | `calc.copyUnformattedAnswer` |
| Copy with Answers | `calc.copyWithAnswers` |
| Insert Answer | `calc.insertAnswer` |
| Alt text and caption… | `editor.imageText` |
| Recognize Text | `editor.recognizeText` |
| Rename heading… | `editor.renameHeading` |
| Move Section to New Note… | `editor.moveSection` |
| Promote Section | `editor.promoteSection` |
| Demote Section | `editor.demoteSection` |
| Set Code Language… | `editor.setCodeLanguage` |
| Export Section… | `editor.exportSection` |
| Restore Section from Snapshot… | `editor.restoreSection` |
| Compare with Snapshot… | `editor.compareWithSnapshot` |
| Go to Definition | `schema.goToDefinition` |
| Find References | `schema.findReferences` |
| Expand Abbreviation | `schema.expandAbbreviation` |
| Copy as SQLite | `schema.copyAsSQLite` |
| Copy as MySQL | `schema.copyAsMySQL` |
| Copy as DBML | `schema.copyAsDBML` |
| Copy as Data Dictionary | `schema.copyAsDictionary` |
| Rename Table or Column… | `schema.rename` |
| Review | `schema.review` |
| Import Schema | `database.importSchema` |
| Compare with Database | `database.compare` |
| Read Table Sizes | `database.readSizes` |
| Run Plan | `database.runPlan` |
| Run Plan with ANALYZE | `database.runPlanAnalyze` |
| Add Table Row Above | `table.insertRowAbove` |
| Add Table Row Below | `table.insertRowBelow` |
| Delete Table Row | `table.deleteRow` |
| Duplicate Table Row | `table.duplicateRow` |
| Move Table Row Up | `table.moveRowUp` |
| Move Table Row Down | `table.moveRowDown` |
| Add Table Column Before | `table.insertColumnLeft` |
| Add Table Column After | `table.insertColumnRight` |
| Delete Table Column | `table.deleteColumn` |
| Duplicate Table Column | `table.duplicateColumn` |
| Move Table Column Left | `table.moveColumnLeft` |
| Move Table Column Right | `table.moveColumnRight` |
| Align Table Column Left | `table.alignLeft` |
| Align Table Column Center | `table.alignCenter` |
| Align Table Column Right | `table.alignRight` |
| Clear Table Column Alignment | `table.alignNone` |
| Sort Table by Column, Ascending | `table.sortAscending` |
| Sort Table by Column, Descending | `table.sortDescending` |
| Convert Table to CSV | `table.toCsv` |
| Convert CSV or TSV to Table | `table.fromDelimited` |

## See also

- [Plugins, macros and hooks](plugins.md), to run a command by its id when a note saves or opens
- [Settings](settings.md), for the Shortcuts pane and every other setting
- [Troubleshooting](troubleshooting.md), when a shortcut does nothing
