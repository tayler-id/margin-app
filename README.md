<h1 align="center">Margin for Mac</h1>

<p align="center">
  <strong><a href="https://tayler-id.github.io/margin-app/">Website</a></strong> ·
  <a href="https://github.com/tayler-id/margin-releases/releases/download/v0.1.11/Margin-0.1.11.zip">Download for Mac</a> ·
  <a href="https://tayler-id.github.io/margin-app/tour.html">Full tour (2:16)</a> ·
  <a href="https://tayler-id.github.io/margin-app/#demo">Live demo</a> ·
  <a href="https://tayler-id.github.io/margin-releases/">User guide</a> ·
  <a href="#features">Features</a>
</p>

**Margin is a free, open-source Markdown notebook in your Mac's menu bar.** Press <kbd>Control</kbd> <kbd>Option</kbd> <kbd>N</kbd> from any app. Type a few words to find a note or press <kbd>⌘Return</kbd> to create one.

Open your existing folder of `.md` files. [Run SQL inside Markdown](#run-sql-inside-markdown), [calculate a quote](#calculate-a-quote), [expand HTML and CSS with Emmet](#emmet-for-html-and-css) or [build a timer with JavaScript](#put-live-html-in-a-note). You can work offline without an account.

## Install

On **macOS 26 Tahoe or later**, paste both lines into Terminal.

```sh
brew install --cask tayler-id/margin/margin
open -a Margin
```

[Homebrew](https://brew.sh/) installs the app and the `margin` command. You can also [download the zip](https://github.com/tayler-id/margin-releases/releases/latest), unzip it and drag Margin to Applications. Both methods install the same signed and notarized app for Apple silicon and Intel.

[Installation guide](https://tayler-id.github.io/margin-releases/#/install) · [Homebrew tap](https://github.com/tayler-id/homebrew-margin) · [Troubleshooting](https://tayler-id.github.io/margin-releases/#/troubleshooting)

<details>
<summary><strong>Write your first note</strong></summary>

1. Select **Use ~/Documents/Margin** or **Choose Folder…** to open an existing notebook.
2. Type `Groceries` in the search field and press **⌘Return**.
3. Type `- [ ] Buy coffee` and press **⌘2**. The preview shows a checkbox beside your Markdown.
4. Close the window with **⌘W**. Press **Control-Option-N**, then **⌘L** and search for `kind:todo`. Your grocery list appears alongside other notes with unfinished tasks.

</details>

## Try a print order

[Watch the nine chapters or follow the written steps](https://tayler-id.github.io/margin-app/tour.html). Start with a checklist, price 24 prints, make a working button and bring the order quantities back from SQLite. [Download the finished note](https://tayler-id.github.io/margin-app/site/Print-sale.md) to follow along in split view with **⌘2**.

### Run SQL inside Markdown

Download [shop.sqlite](https://tayler-id.github.io/margin-app/site/shop.sqlite). In **Settings → Databases → Add Connection**, select SQLite, choose that file and name the connection `shop`. Leave writes off, click **Test**, then **Save**.

Paste this into an empty note. The first three lines tell Margin which saved connection to use. For PostgreSQL and MySQL, Margin keeps passwords in the Mac's Keychain.

````markdown
---
connection: shop
---

```sql
SELECT print, qty FROM orders;
```
````

Click **Run** inside the `sql` block or press **⇧⌘Return**. Opening a file never runs its SQL. Choose **Insert as Table** to save these rows in your note or **Copy as CSV** to use them in a spreadsheet.

| print | qty |
| --- | ---: |
| Cedar | 8 |
| Dunes | 10 |
| Orchard | 6 |

### Calculate a quote

Paste this block below the table. Margin shows the answers beside the expressions. Change `24` to `30` and the discounted total changes from **$324** to **$405**.

````markdown
```calc
prints = 24
price = $15
prints * price
10% off prev
```
````

`prev` refers to the previous answer. Use `calc` for calculations and `math` for typesetting LaTeX. [Edit the quote in your browser](https://tayler-id.github.io/margin-app/#math) or [download Math.md](https://tayler-id.github.io/margin-app/site/Math.md) for unit conversions, costs, dates and the area formula.

## SQL autocomplete and one-line tables

[Watch Margin suggest a foreign key across two SQL blocks](https://tayler-id.github.io/margin-app/site/sql.mp4) in 12 seconds.

[Try SQL in the browser](https://tayler-id.github.io/margin-app/#demo) or [download the example note](https://tayler-id.github.io/margin-app/site/Examples.md). No database connection is needed to design a schema.

Type this in a `sql` block and press <kbd>Tab</kbd>.

```text
table:users>id:uuid.pk+email:text.required.unique
```

Margin previews the statement as you type. The `+` starts the next column. `.pk` sets the primary key. `.required.unique` makes the email address mandatory and unique.

```sql
CREATE TABLE users (
  id uuid,
  email text NOT NULL,
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT uq_users_email UNIQUE (email)
);
```

The table name is selected after expansion. Type `accounts` and the constraint names change too. Press <kbd>Tab</kbd> to step through the column names. To undo the expansion, press <kbd>⌘Z</kbd> immediately after expanding.

**Autocomplete reads every SQL block in the note.** Keep the name `users` and type `REFERENCES` followed by a space in a second table. Margin suggests `users (id)`. It also suggests column names, types, index methods and actions after `ON DELETE`. The preview draws the foreign keys as a diagram. Click a table to jump to its definition.

[Abbreviation reference](docs/schema-abbreviations.md) · [SQL completions](https://tayler-id.github.io/margin-releases/#/schema-blocks/complete-names-types-and-options) · [Query review and database connections](#sql-and-databases)

## Emmet for HTML and CSS

Margin uses [Emmet](web/src/emmet/expand.ts) in `html` and `css` blocks. Type an abbreviation and press <kbd>Tab</kbd>. In HTML, Tab then moves between the empty fields. <kbd>Esc</kbd> stops and <kbd>⌘Z</kbd> restores the abbreviation.

| Block | Type | Result |
| --- | --- | --- |
| `html` | `ul>li*3` | A list containing three empty `<li>` elements |
| `html` | `div.card>h2+p` | A `div` with class `card` containing a heading and paragraph |
| `css` | `m10` | `margin: 10px;` |
| `css` | `p10-20` | `padding: 10px 20px;` |
| `css` | `df` | `display: flex;` |

[Try HTML or CSS](https://tayler-id.github.io/margin-app/#demo) in the demo. In Margin, press <kbd>⇧⌘P</kbd> and search for `cheat` to open the [Emmet cheat sheet](https://tayler-id.github.io/margin-releases/#/code-blocks/expand-html-and-css-abbreviations) or the SQL abbreviation reference. SQL uses Margin's own shorthand.

## Put live HTML in a note

[Watch a five-second timer run in a note](https://tayler-id.github.io/margin-app/site/tour.mp4?v=24). [Download Darkroom.md](https://tayler-id.github.io/margin-app/site/Darkroom.md), open it in Margin and press **⌘2** for split view. Click **Start** in the preview. The [JavaScript in the note](docs/site/Darkroom.md?plain=1#L54) updates the timer on each animation frame. When it reaches zero, check off the exposure. Margin writes `[x]` back to the Markdown.

[Try the order calculator](https://tayler-id.github.io/margin-app/#preview). Change the number of copies, then choose **Source** to see the Markdown behind the total. [Download the same note](https://tayler-id.github.io/margin-app/site/Order-total.md) to use it offline.

| What you want | What to write | What Margin does |
| --- | --- | --- |
| Format words in a sentence | `Press <kbd>Return</kbd>` | Renders sanitized inline HTML in the preview. |
| Show a code sample | A fence labeled `html` | Displays the source as code. |
| Run a widget | A fence labeled `{=html}` | Runs the block's CSS and JavaScript in an isolated frame in the editor and preview. |

[Open HTML.md](docs/site/HTML.md) to compare all three in one note. Or paste this counter into a note, press **⌘3** and click the number.

````markdown
Press <kbd>Return</kbd> to open the selected note.

```{=html}
<button id="count">0</button>
<script>
  const button = document.getElementById("count");
  button.onclick = () => {
    button.textContent = String(Number(button.textContent) + 1);
  };
</script>
```
````

Type `/` on a blank line and choose [**HTML block**](https://tayler-id.github.io/margin-releases/#/html-blocks) to insert another one. Blocks have no network access. An HTML export keeps them interactive. Print and PDF exports omit their scripts.

## Features

[Find and organize](#find-and-organize) · [Write and edit](#write-and-edit) · [Read and share](#read-and-share) · [Math and code](#math-and-code) · [SQL and databases](#sql-and-databases) · [AI and automation](#ai-and-automation) · [Files and privacy](#files-and-privacy) · [Shortcuts](#keyboard-and-window-controls)

### Find and organize

- [Search and create](https://tayler-id.github.io/margin-releases/#/find-and-create) in one field. Search titles, folders, headings and text. Combine phrases, tags, dates and file types, or use a regular expression. Use `#` to jump to a heading across notes.
- [Browse notes](https://tayler-id.github.io/margin-releases/#/manage-notes) by day or folder. Pin a note, merge two drafts, rename a file and update its links, or undo a move to the Trash. Reveal a file in Finder with ⇧⌘R.
- [Switch workspaces](https://tayler-id.github.io/margin-releases/#/notes-folder/work-in-several-folders) with a shortcut for each folder. Use Spotlight and Shortcuts to find, create and append to notes. ⌘T starts a blank note.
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
- [Capture text and audio](https://tayler-id.github.io/margin-releases/#/images). Recognize text in an image or scanned PDF, record or import audio, and transcribe it locally. Turn a transcript into meeting notes or ask Claude for an image description.
- [Import documents](https://tayler-id.github.io/margin-releases/#/import) from Word, OpenDocument, RTF, HTML or plain text. Bring in Markdown folders, TextBundles, TextPacks, zip archives and Evernote exports, including attachments.
- [Export or share](https://tayler-id.github.io/margin-releases/#/export) a section, a note, the current list or a folder. Save HTML, Markdown, plain text or PDF. Choose print templates, covers, page numbers, headers and footers. Save a diagram as SVG or PNG, or send a note through the macOS share sheet.
- [Export tagged PDFs](https://tayler-id.github.io/margin-releases/#/export/export-a-tagged-pdf) with headings, links, tables and image descriptions for screen readers. Margin adds PDF/UA-1 metadata when the document passes its checks.

### Math and code

- [Calculate in a note](https://tayler-id.github.io/margin-releases/#/calc) with a `calc` block. Type `10% off 200` to see `180` beside it. Reuse variables and earlier results, add subtotals, convert units and work with fractions, dates, durations and currencies. The bundled exchange rates carry a date. You can supply your own.
- [Write code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks) with language highlighting, indentation from `.editorconfig` and Emmet abbreviations for HTML and CSS. Copy just the code from the preview.
- [Run Python, JavaScript, shell or Swift](https://tayler-id.github.io/margin-releases/#/code-blocks/run-a-code-block) and see the result below the block. Code can read local files, writes only in a temporary folder and has no network access. Generate tests for a block or format it with Prettier.

### SQL and databases

- [Design a schema](https://tayler-id.github.io/margin-releases/#/schema-blocks) in a `sql` block. Expand `table:users>id:uuid.pk` with Tab, complete names, inspect definitions and follow the diagram back to a table. Rename a column across notes or copy the schema as another SQL dialect, DBML or a data dictionary.
- [Review queries](https://tayler-id.github.io/margin-releases/#/schema-review) for missing keys, unindexed foreign keys and writes without a `WHERE` clause. Paste an `EXPLAIN` plan to inspect row estimates and costly steps. Review a suggested fix before applying it.
- [Connect to PostgreSQL, MySQL or SQLite](https://tayler-id.github.io/margin-releases/#/databases). Run SQL from a note, cancel a query, insert results as a table or copy CSV. Connections start read-only. Writes require permission and confirmation. Import a schema or compare the tables in a note with the database.
- [Link to repository files](https://tayler-id.github.io/margin-releases/#/links/link-to-code-in-a-repository) and find snippets that changed upstream. Review SQL strings in code, inspect Prisma, Rails, Django and SQLAlchemy models, check MySQL schemas and [connect through SSH](https://tayler-id.github.io/margin-releases/#/databases/connect-through-an-ssh-host).

### AI and automation

AI is off by default. Choose a provider only if you want to use these commands.

- [Work on a note](https://tayler-id.github.io/margin-releases/#/ai) with Apple's on-device model or Claude. Press ⌘J to summarize, translate, adjust tone, extract a checklist or explain code. Compare proposed edits, accept individual changes and inspect the authorship record. Save custom prompts and set folder rules.
- [Choose a model](https://tayler-id.github.io/margin-releases/#/ai) from OpenAI, Gemini, OpenRouter, Claude, Ollama or LM Studio. Set a model per command, complete sentences on device and fill table properties with AI. Chat can search across notes and linked PDFs, check quotes, save a conversation or propose an edit. Claude can use web search and MCP tools when enabled.
- [Ask about your notes](https://tayler-id.github.io/margin-releases/#/ai-across-notes) and follow cited passages back to the text. Chat with a draft and add notes or folders with `@`. Check a draft against a checklist, find outdated dependent notes and review changes across files together.
- [Find by meaning](https://tayler-id.github.io/margin-releases/#/ai-across-notes/search-by-meaning) runs locally even with AI off. Enable it and prefix a query with `?`. Related notes suggests passages near the topic of the section you're editing.
- [Connect a coding agent](https://tayler-id.github.io/margin-releases/#/agents) such as Claude Code or Codex over MCP. Homebrew includes the `margin` command. With Agents enabled, try `margin search coffee`. Agents can list, read and outline notes, then propose edits for you to review. Inspect which instruction files an agent loads.
- [Add plugins or record a macro](https://tayler-id.github.io/margin-releases/#/plugins) to extend the command palette, draw custom blocks and replay a sequence of commands. Hooks can run commands when you open or save a note.

### Files and privacy

- [Choose a notes folder](https://tayler-id.github.io/margin-releases/#/notes-folder) on disk or in iCloud Drive. Margin reads `.md`, `.markdown` and `.base` files in subfolders. You can also enable `.mdx`, `.rmd`, `.qmd` and `.txt`.
- [Encrypt notes and folders](https://tayler-id.github.io/margin-releases/#/encrypted-notes) as age files and unlock them with Touch ID or your password. Export your key before moving to another Mac. Attachments and backups made before encryption remain separate.
- [Recover earlier text](https://tayler-id.github.io/margin-releases/#/safety) from snapshots or hourly backups. Margin saves after 400 ms of inactivity and every three seconds during continuous typing. It reloads outside edits and keeps a conflict copy if both versions changed.
- [Review network use](https://tayler-id.github.io/margin-releases/#/privacy) before enabling online services. Remote images and daily update checks start on. Turn them off in Settings. Hosted AI sends content to the provider you select. You can exclude notes and protect individual passages.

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

[See all keyboard shortcuts](https://tayler-id.github.io/margin-releases/#/keyboard-shortcuts), [tour the window](https://tayler-id.github.io/margin-releases/#/window-tour), [change how it opens](https://tayler-id.github.io/margin-releases/#/panel) or [customize shortcuts, menus and launch at login](https://tayler-id.github.io/margin-releases/#/settings).

## Updates and removal

[Margin 0.1.11](https://github.com/tayler-id/margin-releases/releases/tag/v0.1.11) includes all changes since 0.1.9. See [what changed](https://tayler-id.github.io/margin-releases/#/whats-new).

Choose **Check for Updates…** from Margin's menu. To update through Homebrew, quit Margin and run `brew update` followed by `brew upgrade --cask --greedy tayler-id/margin/margin`.

Run `brew uninstall --cask margin` to remove the app. Your notes stay in their folder. The optional `--zap` flag also removes local snapshots and backups.

## Documentation and development

- [Use Margin](https://tayler-id.github.io/margin-releases/) or open **Help > Margin Help** offline.
- [Read the technical reference](docs/README.md) for Markdown flavors, formulas and SQL rules.
- [Contribute a change](CONTRIBUTING.md), [report a bug](https://github.com/tayler-id/margin-app/issues/new/choose) or [report a vulnerability privately](SECURITY.md).

The Mac app uses Swift and AppKit. The [iPhone app](Phone) is available for development. Homebrew installs the Mac app. The editor runs CodeMirror in a WKWebView. Follow the [build guide](CONTRIBUTING.md) to run a development copy or preview changes to Help.

## License

Margin uses the [MIT License](LICENSE). See [Third-party notices](THIRD_PARTY.md) for the licenses of bundled software and data.
