# Margin

Margin is a Markdown notebook in the macOS menu bar. Click its icon or press ⌃⌥N from any app, and a panel drops down with one field. Type to find a note, press Return to open it or create it, write, and close the panel. There is no save button. Every note is a plain `.md` file in a folder you pick, so Obsidian, git, iCloud Drive and any other editor keep working on the same files.

The guide explains every feature step by step: **https://tayler-id.github.io/margin-releases/**

## Install

Margin needs macOS 26 or later. It is signed with a Developer ID and notarized by Apple.

```sh
brew tap tayler-id/margin
brew trust tayler-id/margin
brew install --cask margin
```

Open Margin from Applications, click its icon in the menu bar, and pick a notes folder. `brew upgrade --cask margin` installs a newer version. See [Install Margin](https://tayler-id.github.io/margin-releases/#/install).

## What it does

Each line links to its page in the guide.

**Notes**
- [Find and create](https://tayler-id.github.io/margin-releases/#/find-and-create). One field searches titles, folders and full text on every keystroke, about 5 ms across 5,000 notes, and creates a note from the same text. Filter by date, tag or kind, or search with `/regular expressions/`.
- [Rename, delete and organize](https://tayler-id.github.io/margin-releases/#/manage-notes). A rename offers to update every link to the note. Delete has Undo, and notes can be pinned, scoped to a folder or merged.
- [Import](https://tayler-id.github.io/margin-releases/#/import). Word, RTF and HTML documents become notes, and folders come in from other apps.
- [Safety](https://tayler-id.github.io/margin-releases/#/safety). Saves are atomic. An edit from another app shows up in place, a clash goes to a conflict copy, and snapshots and backups bring back earlier versions, one section at a time if you want.

**Writing**
- [The editor](https://tayler-id.github.io/margin-releases/#/editor) continues lists, counts words per section, and keeps undo per note. [Edit Without Marks](https://tayler-id.github.io/margin-releases/#/edit-without-marks) hides the Markdown even on the line you are typing and draws tables as a grid.
- [Links and wikilinks](https://tayler-id.github.io/margin-releases/#/links). Type `[[` to link a note. ⌘-hover previews it, the footer lists the notes that link here and the ones that mention it without a link, and Note Health finds broken links.
- [Images](https://tayler-id.github.io/margin-releases/#/images), [tables](https://tayler-id.github.io/margin-releases/#/tables), [code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks), [find and replace](https://tayler-id.github.io/margin-releases/#/find-and-replace) across notes with a preview, and a [slash menu with snippets and templates](https://tayler-id.github.io/margin-releases/#/slash-menu).
- [Themes and writing comfort](https://tayler-id.github.io/margin-releases/#/appearance). Themes, Focus Mode, typewriter scrolling and right-to-left text. [Check a note](https://tayler-id.github.io/margin-releases/#/checks) for accessibility, style rules and front matter.

**Reading and sharing**
- [The preview](https://tayler-id.github.io/margin-releases/#/preview) draws math, Mermaid diagrams, highlighted code and slides. [Markdown flavors](https://tayler-id.github.io/margin-releases/#/flavors) let a note be read as CommonMark, GitHub, Obsidian, Pandoc, MultiMarkdown or All.
- [Export](https://tayler-id.github.io/margin-releases/#/export) to HTML, PDF, Markdown or plain text, with PDF headers, footers, page numbers and covers, or export the whole folder.

**Organize**
- [Tags, properties and bases](https://tayler-id.github.io/margin-releases/#/properties-and-bases) show notes as a table or a board. [Open tasks](https://tayler-id.github.io/margin-releases/#/tasks) lists every unchecked task with its owner and due date.
- [Outline and sections](https://tayler-id.github.io/margin-releases/#/outline-and-sections) jumps, folds, moves and splits sections. [Tabs and layouts](https://tayler-id.github.io/margin-releases/#/tabs-and-layouts) pin a reference note beside a draft.

**Math in notes**
- [Math](https://tayler-id.github.io/margin-releases/#/calc) works out sums, percentages, fractions, units, dates and currencies in a ```` ```calc ```` block, with each answer beside its line, the way Numi and Soulver do. Palette, Math Cheat Sheet lists every form.

**SQL and databases**
- [Schema blocks](https://tayler-id.github.io/margin-releases/#/schema-blocks). A note's ```` ```sql ```` blocks are checked as you type, complete names and types, draw a diagram, and copy to another database. Abbreviations such as `table:users>id:uuid.pk` expand with Tab, and Palette, Schema Abbreviations Cheat Sheet lists them all.
- [Review SQL](https://tayler-id.github.io/margin-releases/#/schema-review) finds missing keys, unindexed foreign keys and slow plans. [Database connections](https://tayler-id.github.io/margin-releases/#/databases) run a note's SQL against PostgreSQL, MySQL or SQLite, and ask before any write.

**AI and agents**
- [AI in a note](https://tayler-id.github.io/margin-releases/#/ai) and [across notes](https://tayler-id.github.io/margin-releases/#/ai-across-notes), on this Mac or with Claude. Every change arrives as a proposal you accept or reject.
- [Coding agents](https://tayler-id.github.io/margin-releases/#/agents) such as Claude Code and Codex search and read your notes through MCP or the `margin` command, and their edits arrive as proposals too.

**Plugins, macros and hooks**
- [Plugins](https://tayler-id.github.io/margin-releases/#/plugins) add commands and blocks from a sandbox with no network. Record a macro from the palette, or run a command when a note saves or opens.

## Privacy

Margin works offline and has no account. It goes online only for Claude after you add a key, for a database you connect, for an image a note loads from the web, and for a link you open in your browser. See [Privacy and network use](https://tayler-id.github.io/margin-releases/#/privacy).

## Keys to start with

⇧⌘P opens the command palette, which runs every command. ⌘/ lists every key, and Settings, Shortcuts changes any of them.

| Keys | Action |
| --- | --- |
| ⌃⌥N | Show or hide Margin from any app |
| Return, ⌘Return | Open the selected note, create a note from the search text |
| ⌘1, ⌘2, ⌘3 | Editor, editor and preview, preview |
| ⌘K | Link |
| ⌘F, ⌥⌘F | Find, find and replace |
| ⇧⌘O | Outline |
| ⌘, | Settings |

The full table is in [Keyboard shortcuts](https://tayler-id.github.io/margin-releases/#/keyboard-shortcuts).

## Build from source

Margin builds with Xcode, XcodeGen and Node in `~/.local/node/bin`. All work goes through `make`, and `make help` lists the targets.

```sh
make bootstrap   # npm packages from the lockfile, Playwright's WebKit, the Xcode project
make check       # lints, type checks, Vitest, Playwright WebKit and the Swift unit tests, with no window
make run         # a Debug build against a new temporary notes folder
make install     # a Release build in /Applications, launched, with launch at login
```

`make help-site` writes the guide as the static site above, from `help/pages/`.

[docs/SPEC.md](docs/SPEC.md) says what Margin does and how it is built, [docs/PLAN.md](docs/PLAN.md) is the ordered list of work, and [docs/trail.tsv](docs/trail.tsv) logs each decision.
