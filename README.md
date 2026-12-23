# Margin

A Markdown notebook for macOS. Press **Control-Option-N** in any app, type a few words to find a note, or press **Command-Return** to start one. Margin saves as you type in a folder you choose. You can open the same files in Finder, Obsidian or another editor.

[User guide](https://tayler-id.github.io/margin-releases/) · [Features](#features) · [New in 0.1.11](#new-in-0111) · [Keyboard shortcuts](https://tayler-id.github.io/margin-releases/#/keyboard-shortcuts) · [Release notes](https://tayler-id.github.io/margin-releases/#/whats-new) · [Contributing](CONTRIBUTING.md)

## Install

On **macOS 26 Tahoe or later**, paste both lines into Terminal. The first installs Margin with [Homebrew](https://brew.sh/). The second opens it.

```sh
brew install --cask tayler-id/margin/margin
open -a Margin
```

Prefer a zip? Download **Margin** from the [latest release](https://github.com/tayler-id/margin-releases/releases/latest), unzip it and drag the app to Applications. Both methods install the same signed and notarized app.

[Installation guide](https://tayler-id.github.io/margin-releases/#/install) · [Homebrew tap](https://github.com/tayler-id/homebrew-margin) · [Troubleshooting](https://tayler-id.github.io/margin-releases/#/troubleshooting)

## Write your first note

1. Choose **Use ~/Documents/Margin** or **Choose Folder…** to open an existing folder of Markdown files.
2. Type `Groceries` in the search field and press **⌘Return**.
3. Type `- [ ] Buy coffee` and press **⌘2**. A checkbox appears next to your Markdown.
4. Close the window with **⌘W**. Press **⌃⌥N** from any app, then **⌘L** and type `coffee`. Press Return to reopen the note.

Try searching for `kind:todo`. That finds every note with an unfinished task, including the one you just wrote.

![Margin showing a grocery list in the editor, with recent notes and related passages in the sidebar](docs/evidence/shots/M41.F1-related-default.png)

## Features

[Find and organize](#find-and-organize) · [Write and edit](#write-and-edit) · [Read and share](#read-and-share) · [Math and code](#math-and-code) · [SQL and databases](#sql-and-databases) · [AI and automation](#ai-and-automation) · [Files and privacy](#files-and-privacy)

### Find and organize

- [Search and create](https://tayler-id.github.io/margin-releases/#/find-and-create) in one field. Search titles, folders, headings and text. Combine phrases, tags, dates and file types, or use a regular expression. Use `#` to jump to a heading across notes.
- [Browse notes](https://tayler-id.github.io/margin-releases/#/manage-notes) by day or folder. Pin a note, merge two drafts, rename a file and update its links, or undo a move to the Trash. Reveal a file in Finder with ⇧⌘R.
- [Connect notes](https://tayler-id.github.io/margin-releases/#/links) with `[[wikilinks]]`. Preview a link, embed a section from another note, find backlinks and turn unlinked mentions into links. Note Health finds broken links and missing attachments.
- [Follow an outline](https://tayler-id.github.io/margin-releases/#/outline-and-sections) to jump between headings, check section word counts, fold or move sections and split a section into its own file. Insert a table of contents that follows the headings.
- [Collect open tasks](https://tayler-id.github.io/margin-releases/#/tasks) across notes. Pull action items out of meeting notes, assign owners, record due dates and priorities, and jump from the task list back to the original line.
- [Organize by properties](https://tayler-id.github.io/margin-releases/#/properties-and-bases). Edit tags and front matter, set a value across notes or rename a property. A `.base` file saves a search as a table or board. Edit cells or drag cards to update the underlying notes.
- [Save a layout](https://tayler-id.github.io/margin-releases/#/tabs-and-layouts) with tabs, an open folder list and a read-only reference beside your draft. Use Back and Forward to retrace the notes you visited.

### Write and edit

- [Edit Markdown](https://tayler-id.github.io/margin-releases/#/editor) with syntax highlighting, multiple cursors and undo history for each note. Drag blocks, expand a selection, check spelling and see word counts and reading time. [Edit Without Marks](https://tayler-id.github.io/margin-releases/#/edit-without-marks) hides punctuation as you type and shows tables as grids.
- [Format text](https://tayler-id.github.io/margin-releases/#/formatting) with keyboard shortcuts or a toolbar you arrange. Paste rich text as Markdown, paste plain text or paste a URL over a selection to create a link.
- [Continue lists](https://tayler-id.github.io/margin-releases/#/lists-and-tasks) with Return, indent with Tab and check off items in the editor or preview. [Edit tables](https://tayler-id.github.io/margin-releases/#/tables) with the keyboard, sort and align columns, paste spreadsheet cells or convert CSV and TSV.
- [Insert snippets and templates](https://tayler-id.github.io/margin-releases/#/slash-menu) by typing `/` on an empty line. Tab through fields, expand short forms, insert a diagram or start a new note from a template.
- [Find and replace](https://tayler-id.github.io/margin-releases/#/find-and-replace) words or patterns in one note or an entire folder. Preview the affected lines before applying a folder-wide change.
- [Choose a writing setup](https://tayler-id.github.io/margin-releases/#/appearance) with light, dark, sepia or custom themes. Set fonts and spacing, focus on one paragraph, keep the current line centered or mix right-to-left and left-to-right text.
- [Check a draft](https://tayler-id.github.io/margin-releases/#/checks) for missing image descriptions, skipped heading levels, terminology from Vale rules and properties that disagree with a JSON Schema.

### Read and share

- [Preview while writing](https://tayler-id.github.io/margin-releases/#/preview) with both panes scrolling together. Double-click a word to return to its source. Render LaTeX, Mermaid diagrams, callouts, footnotes and numbered figures, equations and tables. Present sections as slides.
- [Compare Markdown flavors](https://tayler-id.github.io/margin-releases/#/flavors) before sending a note elsewhere. Choose CommonMark, GitHub, Obsidian, Pandoc, MultiMarkdown or All for the folder or a single note.
- [Add images](https://tayler-id.github.io/margin-releases/#/images) by dropping, pasting or choosing a file. Add captions and alt text, choose the attachments folder and recover missing files from a backup.
- [Import documents](https://tayler-id.github.io/margin-releases/#/import) from Word, OpenDocument, RTF, HTML or plain text. Bring in Markdown folders, TextBundles, TextPacks, zip archives and Evernote exports, including attachments.
- [Export or share](https://tayler-id.github.io/margin-releases/#/export) a section, a note, the current list or a folder. Save HTML, Markdown, plain text or PDF. Choose print templates, covers, page numbers, headers and footers. Save a diagram as SVG or PNG, or send a note through the macOS share sheet.

### Math and code

- [Calculate in a note](https://tayler-id.github.io/margin-releases/#/calc) with a `calc` block. Type `10% off 200` to see `180` beside it. Reuse variables and earlier results, add subtotals, convert units and work with fractions, dates, durations and currencies. The bundled exchange rates carry a date. You can supply your own.
- [Write code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks) with language highlighting, indentation from `.editorconfig` and Emmet abbreviations for HTML and CSS. Copy just the code from the preview.

### SQL and databases

- [Design a schema](https://tayler-id.github.io/margin-releases/#/schema-blocks) in a `sql` block. Expand `table:users>id:uuid.pk` with Tab, complete names, inspect definitions and follow the diagram back to a table. Rename a column across notes or copy the schema as another SQL dialect, DBML or a data dictionary.
- [Review queries](https://tayler-id.github.io/margin-releases/#/schema-review) for missing keys, unindexed foreign keys and writes without a `WHERE` clause. Paste an `EXPLAIN` plan to inspect row estimates and costly steps. Review a suggested fix before applying it.
- [Connect to PostgreSQL, MySQL or SQLite](https://tayler-id.github.io/margin-releases/#/databases). Run SQL from a note, cancel a query, insert results as a table or copy CSV. Connections start read-only. Writes require permission and confirmation. Import a schema or compare the tables in a note with the database.

### AI and automation

AI starts off. Writing, preview and text search work offline without an account.

- [Work on a note](https://tayler-id.github.io/margin-releases/#/ai) with Apple's on-device model or Claude. Open ⌘J to summarize, translate, adjust tone, extract a checklist or explain code. Compare proposed edits, accept individual changes and inspect the authorship record. Save custom prompts and set folder rules.
- [Ask about your notes](https://tayler-id.github.io/margin-releases/#/ai-across-notes) and follow cited passages back to the text. Chat with a draft and add notes or folders with `@`. Check a draft against a checklist, find outdated dependent notes and review changes across files together.
- [Find by meaning](https://tayler-id.github.io/margin-releases/#/ai-across-notes/search-by-meaning) runs locally even with AI off. Enable it and prefix a query with `?`. Related notes suggests passages near the topic of the section you're editing.
- [Connect a coding agent](https://tayler-id.github.io/margin-releases/#/agents) such as Claude Code or Codex over MCP. Homebrew includes the `margin` command. With Agents enabled, try `margin search coffee`. Agents can list, read and outline notes, then propose edits for you to review. Inspect which instruction files an agent loads.
- [Add plugins or record a macro](https://tayler-id.github.io/margin-releases/#/plugins) to extend the command palette, draw custom blocks and replay a sequence of commands. Hooks can run commands when you open or save a note.

### Files and privacy

- [Choose a notes folder](https://tayler-id.github.io/margin-releases/#/notes-folder) on disk or in iCloud Drive. Margin reads `.md`, `.markdown` and `.base` files in subfolders. You can also enable `.mdx`, `.rmd`, `.qmd` and `.txt`.
- [Recover earlier text](https://tayler-id.github.io/margin-releases/#/safety) from snapshots or hourly backups. Margin saves after 400 ms of inactivity and every three seconds during continuous typing. It reloads outside edits and keeps a conflict copy if both versions changed.
- [Review network use](https://tayler-id.github.io/margin-releases/#/privacy) before enabling online services. Remote images and daily update checks start on. Turn them off in Settings. Hosted AI sends content to the provider you select. You can exclude notes and protect individual passages.

## New in 0.1.11

[Margin 0.1.11](https://github.com/tayler-id/margin-releases/releases/tag/v0.1.11) includes these changes since 0.1.9.

- [Switch workspaces](https://tayler-id.github.io/margin-releases/#/notes-folder/work-in-several-folders) with a shortcut for each folder. Use Spotlight and Shortcuts to find, create and append to notes. ⌘T starts a blank note.
- [Encrypt notes and folders](https://tayler-id.github.io/margin-releases/#/encrypted-notes) as age files and unlock them with Touch ID or your password. Export your key before moving to another Mac. Attachments and backups made before encryption remain separate.
- [Capture text and audio](https://tayler-id.github.io/margin-releases/#/images). Recognize text in an image or scanned PDF, record or import audio, and transcribe it locally. Turn a transcript into meeting notes or ask Claude for an image description.
- [Export tagged PDFs](https://tayler-id.github.io/margin-releases/#/export/export-a-tagged-pdf) with headings, links, tables and image descriptions for screen readers. Margin adds PDF/UA-1 metadata when the document passes its checks.
- [Run Python, JavaScript, shell or Swift](https://tayler-id.github.io/margin-releases/#/code-blocks/run-a-code-block) and see the result below the block. Code can read local files, writes only in a temporary folder and has no network access. Generate tests, format code with Prettier and render [interactive HTML](https://tayler-id.github.io/margin-releases/#/html-blocks) in an isolated frame.
- [Link to repository files](https://tayler-id.github.io/margin-releases/#/links/link-to-code-in-a-repository) and find snippets that changed upstream. Review SQL strings in code, inspect Prisma, Rails, Django and SQLAlchemy models, check MySQL schemas and [connect through SSH](https://tayler-id.github.io/margin-releases/#/databases/connect-through-an-ssh-host).
- [Choose a model](https://tayler-id.github.io/margin-releases/#/ai) from OpenAI, Gemini, OpenRouter, Claude, Ollama or LM Studio. Set a model per command, complete sentences on device and fill table properties with AI. Chat can search across notes and linked PDFs, check quotes, save a conversation or propose an edit. Claude can use web search and MCP tools when enabled.

The repository also includes an [iPhone app](Phone) for development. The Homebrew cask installs the Mac app.

## Keyboard and window controls

| Shortcut | Action |
| --- | --- |
| ⌃⌥N | Open Margin or bring its window forward |
| ⌘L | Focus search |
| Return / ⌘Return | Open the selection / create a note |
| ⌘1 / ⌘2 / ⌘3 | Editor / split view / preview |
| ⇧⌘P | Search all commands and cheat sheets |
| ⌘/ | Show your keyboard shortcuts |
| ⌃⌘P | Keep the window on top |
| ⌘, | Open Settings |
| ⌘W | Save and close the window |

[Tour the window](https://tayler-id.github.io/margin-releases/#/window-tour), [change how it opens](https://tayler-id.github.io/margin-releases/#/panel) or [customize shortcuts, menus and launch at login](https://tayler-id.github.io/margin-releases/#/settings). Choose **Help > Margin Help** for the searchable guide, even offline.

## Updates and removal

Choose **Check for Updates…** from Margin's menu. To update through Homebrew, quit Margin and run `brew update` followed by `brew upgrade --cask --greedy tayler-id/margin/margin`.

Run `brew uninstall --cask margin` to remove the app. Your notes stay in their folder. The optional `--zap` flag also removes local snapshots and backups.

## Documentation and development

[Documentation index](docs/README.md) · [Build and test](CONTRIBUTING.md) · [Report a bug](https://github.com/tayler-id/margin-app/issues/new/choose) · [Report a vulnerability](SECURITY.md)

The Mac app uses Swift and AppKit. The editor runs CodeMirror in a WKWebView. The [build guide](CONTRIBUTING.md) covers the Mac app, iPhone simulator and local documentation site.

## License

Margin uses the [MIT License](LICENSE). See [Third-party notices](THIRD_PARTY.md) for the licenses of bundled software and data.
