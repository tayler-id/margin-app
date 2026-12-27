<h1 align="center">Margin for Mac</h1>

<p align="center"><strong>A free, open-source Markdown notebook in your Mac's menu bar.</strong></p>

<p align="center">
  <a href="https://tayler-id.github.io/margin-app/">Website</a> ·
  <a href="https://tayler-id.github.io/margin-app/download">Download</a> ·
  <a href="https://tayler-id.github.io/margin-app/tour.html">Two-minute tour</a> ·
  <a href="https://tayler-id.github.io/margin-releases/">User guide</a>
</p>

<p align="center">
  <a href="https://tayler-id.github.io/margin-app/tour.html"><img src="docs/site/tour.gif" width="100%" alt="A note open in Margin's split view. Typing a task on the left adds it to the preview on the right, where a timer written in HTML counts down from five seconds."></a>
</p>

Press <kbd>⌃⌥N</kbd> from any app. Type a few words to find a note, or press <kbd>⌘Return</kbd> to create one. Your notes are `.md` files in a folder you choose. Margin works offline and needs no account.

## Install

You need macOS 26 Tahoe or later, on Apple silicon or Intel.

```sh
brew install --cask tayler-id/margin/margin
open -a Margin
```

Or [download the zip](https://github.com/tayler-id/margin-releases/releases/latest), unzip it and drag Margin to Applications. Both give you the same signed and notarized app. Homebrew also installs the `margin` command.

[Installation guide](https://tayler-id.github.io/margin-releases/#/install) · [Troubleshooting](https://tayler-id.github.io/margin-releases/#/troubleshooting)

### Write your first note

1. Choose **Use ~/Documents/Margin**, or **Choose Folder…** to open Markdown files you already have.
2. Type `Groceries` in the search field and press <kbd>⌘Return</kbd>.
3. Type `- [ ] Buy coffee` and press <kbd>⌘2</kbd> to see the checkbox beside your Markdown.

## What a note can do

### Complete your SQL

<img src="docs/site/sql.gif" width="720" alt="In a sql block, a one-line abbreviation expands into CREATE TABLE users. In the next block, typing REFERENCES suggests users (id).">

Type this in a `sql` block and press <kbd>Tab</kbd>. Margin writes the whole `CREATE TABLE` statement.

```text
table:users>id:uuid.pk+email:text.required.unique
```

Completion reads every SQL block in the note, so `REFERENCES` in a second table suggests `users (id)`. The preview draws the foreign keys as a diagram. None of this needs a database.

[Try it in your browser](https://tayler-id.github.io/margin-app/#demo) · [Abbreviation reference](docs/schema-abbreviations.md)

### Run a query

<img src="docs/site/query.png" width="720" alt="The Margin window with a list of notes on the left. A query in the open note has returned three rows, with buttons to insert them as a table or copy them as CSV.">

Name a saved connection at the top of the note, then press <kbd>⇧⌘Return</kbd> in the block.

````markdown
---
connection: shop
---

```sql
SELECT print, qty FROM orders;
```
````

Margin connects to PostgreSQL, MySQL and SQLite. Connections start read-only, and opening a file never runs its SQL. PostgreSQL and MySQL passwords stay in the Mac's Keychain.

To try this example, download [shop.sqlite](https://tayler-id.github.io/margin-app/site/shop.sqlite) and add it as `shop` in **Settings → Databases → Add Connection**.

### Do the math

````markdown
```calc
prints = 24
price = $15
prints * price
10% off prev
```
````

Margin shows each answer beside its line, and the last one here is `$324.00`. Change `24` to `30` and it becomes `$405.00`. Units, dates and currencies work too.

[Edit this quote in your browser](https://tayler-id.github.io/margin-app/#math) · [Download more examples](https://tayler-id.github.io/margin-app/site/Math.md)

### Run HTML, CSS and JavaScript

The timer in the recording at the top is a block in [this note](docs/site/Darkroom.md?plain=1#L54). Label a fence `{=html}` and Margin runs it in the editor and the preview. Paste this one and click the number.

````markdown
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

Each block runs in an isolated frame with no network access. A fence labeled `html` shows its source instead, and inline tags such as `<kbd>` render inside a sentence. [HTML.md](docs/site/HTML.md) has all three.

### Expand Emmet abbreviations

Type one in an `html` or `css` block and press <kbd>Tab</kbd>.

| Block | Type | Result |
| --- | --- | --- |
| `html` | `ul>li*3` | A list with three empty items |
| `html` | `div.card>h2+p` | A `div` with class `card`, holding a heading and a paragraph |
| `css` | `p10-20` | `padding: 10px 20px;` |

[Emmet cheat sheet](https://tayler-id.github.io/margin-releases/#/code-blocks/expand-html-and-css-abbreviations)

## Features

Each link opens that page of the user guide.

### Find and organize

- [Search and create](https://tayler-id.github.io/margin-releases/#/find-and-create) in one field, with filters for tags, dates, file types and regular expressions.
- [Browse notes](https://tayler-id.github.io/margin-releases/#/manage-notes) by day or folder. Pin or merge them. Rename one and Margin updates the links to it.
- [Switch folders](https://tayler-id.github.io/margin-releases/#/notes-folder/work-in-several-folders) with a shortcut for each. Spotlight and Shortcuts can find, create and append to notes.
- [Link notes](https://tayler-id.github.io/margin-releases/#/links) with `[[wikilinks]]`. See backlinks, embed a section and find broken links.
- [Follow the outline](https://tayler-id.github.io/margin-releases/#/outline-and-sections) to jump between headings, fold or move sections, or split one into its own file.
- [Collect tasks](https://tayler-id.github.io/margin-releases/#/tasks) from every note, with owners, due dates and priorities.
- [Set properties](https://tayler-id.github.io/margin-releases/#/properties-and-bases) across notes. A `.base` file shows a search as a table or a board you can edit.
- [Keep tabs and layouts](https://tayler-id.github.io/margin-releases/#/tabs-and-layouts), with a read-only reference note beside your draft.

### Write and edit

- [Edit Markdown](https://tayler-id.github.io/margin-releases/#/editor) with highlighting, multiple cursors, spelling and undo history for each note.
- [Hide the punctuation](https://tayler-id.github.io/margin-releases/#/edit-without-marks) with Edit Without Marks, which also shows tables as grids.
- [Format text](https://tayler-id.github.io/margin-releases/#/formatting) with shortcuts or a toolbar you arrange. Paste rich text as Markdown.
- [Continue lists](https://tayler-id.github.io/margin-releases/#/lists-and-tasks) with Return and check off items in the editor or the preview.
- [Edit tables](https://tayler-id.github.io/margin-releases/#/tables) with the keyboard, sort columns and convert CSV or TSV.
- [Type `/`](https://tayler-id.github.io/margin-releases/#/slash-menu) on an empty line for snippets, diagrams and templates.
- [Find and replace](https://tayler-id.github.io/margin-releases/#/find-and-replace) in one note or a whole folder, with a preview of each changed line.
- [Set the look](https://tayler-id.github.io/margin-releases/#/appearance) with light, dark, sepia or your own themes, and focus on one paragraph at a time.
- [Check a draft](https://tayler-id.github.io/margin-releases/#/checks) for missing image descriptions, skipped heading levels and Vale terminology rules.

### Read and share

- [Preview as you type](https://tayler-id.github.io/margin-releases/#/preview) with LaTeX, Mermaid diagrams, callouts and footnotes. Present sections as slides.
- [Pick a Markdown flavor](https://tayler-id.github.io/margin-releases/#/flavors). Margin reads CommonMark, GitHub, Obsidian, Pandoc and MultiMarkdown.
- [Add images and audio](https://tayler-id.github.io/margin-releases/#/images). Margin reads the text in a scan and transcribes recordings on your Mac.
- [Import](https://tayler-id.github.io/margin-releases/#/import) Word, OpenDocument, RTF, HTML, TextBundle and Evernote files with their attachments.
- [Export](https://tayler-id.github.io/margin-releases/#/export) a section, a note or a folder as HTML, Markdown, plain text or PDF.
- [Export tagged PDFs](https://tayler-id.github.io/margin-releases/#/export/export-a-tagged-pdf) that screen readers can follow.

### Math, code and SQL

- [Calculate](https://tayler-id.github.io/margin-releases/#/calc) with variables, subtotals, units, fractions, dates and currencies.
- [Highlight code](https://tayler-id.github.io/margin-releases/#/code-blocks) in fenced blocks and indent it by your `.editorconfig`.
- [Run Python, JavaScript, shell or Swift](https://tayler-id.github.io/margin-releases/#/code-blocks/run-a-code-block) and read the output below the block. Code has no network access and writes only to a temporary folder.
- [Insert HTML blocks](https://tayler-id.github.io/margin-releases/#/html-blocks) that stay interactive when you export to HTML.
- [Design a schema](https://tayler-id.github.io/margin-releases/#/schema-blocks) and copy it as another SQL dialect, DBML or a data dictionary.
- [Complete names, types and options](https://tayler-id.github.io/margin-releases/#/schema-blocks/complete-names-types-and-options) from the tables in your note.
- [Review SQL](https://tayler-id.github.io/margin-releases/#/schema-review) for missing keys, unindexed foreign keys and writes without a `WHERE` clause.
- [Connect to a database](https://tayler-id.github.io/margin-releases/#/databases), directly or [through SSH](https://tayler-id.github.io/margin-releases/#/databases/connect-through-an-ssh-host). Writes need your permission and a confirmation.
- [Link to code in a repository](https://tayler-id.github.io/margin-releases/#/links/link-to-code-in-a-repository) and find snippets that have changed since.

### AI and automation

AI is off until you turn it on and choose a model.

- [Edit with AI](https://tayler-id.github.io/margin-releases/#/ai) using Apple's on-device model, Claude, OpenAI, Gemini, OpenRouter, Ollama or LM Studio. You accept or reject each change.
- [Ask about your notes](https://tayler-id.github.io/margin-releases/#/ai-across-notes) and follow each citation back to the text.
- [Find by meaning](https://tayler-id.github.io/margin-releases/#/ai-across-notes/search-by-meaning) on your Mac, even with AI off. Turn it on and start a search with `?`.
- [Connect Claude Code or Codex](https://tayler-id.github.io/margin-releases/#/agents) over MCP. Agents read notes and propose edits for you to review.
- [Add plugins and record macros](https://tayler-id.github.io/margin-releases/#/plugins), or run a command when you open or save a note.

### Files and privacy

- [Keep notes in any folder](https://tayler-id.github.io/margin-releases/#/notes-folder), including iCloud Drive.
- [Encrypt notes](https://tayler-id.github.io/margin-releases/#/encrypted-notes) as age files and unlock them with Touch ID or your password.
- [Recover earlier text](https://tayler-id.github.io/margin-releases/#/safety) from snapshots and hourly backups. Margin saves 400 ms after you stop typing.
- [See what goes online](https://tayler-id.github.io/margin-releases/#/privacy). Remote images and a daily update check start on, and you can turn both off in Settings.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| ⌃⌥N | Open Margin or bring its window forward |
| ⌘L | Focus search |
| Return / ⌘Return | Open the selection / create a note |
| ⌘1 / ⌘2 / ⌘3 | Editor / split view / preview |
| ⇧⌘P | Search all commands and cheat sheets |
| ⌃⌘P | Keep the window on top |
| ⌘W | Save and close the window |

[All shortcuts](https://tayler-id.github.io/margin-releases/#/keyboard-shortcuts) · [Window tour](https://tayler-id.github.io/margin-releases/#/window-tour) · [How the window opens](https://tayler-id.github.io/margin-releases/#/panel) · [Settings](https://tayler-id.github.io/margin-releases/#/settings)

## Update or remove

Choose **Check for Updates…** from Margin's menu, or quit Margin and use Homebrew.

```sh
brew update
brew upgrade --cask --greedy tayler-id/margin/margin
```

`brew uninstall --cask margin` removes the app and leaves your notes in their folder. Adding `--zap` also removes local snapshots and backups. [See what changed](https://tayler-id.github.io/margin-releases/#/whats-new) in each version.

## Contribute

[Build Margin and send a change](CONTRIBUTING.md), [report a bug](https://github.com/tayler-id/margin-app/issues/new/choose) or [report a vulnerability privately](SECURITY.md). The app is Swift and AppKit, with a CodeMirror editor in a WKWebView. An [iPhone app](Phone) is in development. The [technical reference](docs/README.md) covers Markdown flavors, formulas and SQL rules.

## License

[MIT](LICENSE). [Third-party notices](THIRD_PARTY.md) list the licenses of bundled software and data.
