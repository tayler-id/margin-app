# Margin

Margin is a Markdown notebook in the macOS menu bar. Click its icon or press ⌃⌥N from any app, and a panel drops down with one field. Type to find a note, press Enter to land in it or to create it, write, and close the panel. There is no save button. Every note is a plain `.md` file in a folder you pick, so Obsidian, git, iCloud Drive and any other editor keep working on the same files.

It follows Notational Velocity and nvALT, where one field both searches and creates.

## What it does

- **Find.** The search field filters on every keystroke, across titles, folder paths and full text, ignoring case and accents. An exact title ranks first. A 5,000-note folder searches in about 5 ms.
- **Create.** Enter on the `Create "<text>"` row, ⌘Enter, ⌘N, New Note in the status item menu, or a click on a wikilink to a missing note. The title becomes the file name, `/` and `:` become `-`, and a taken name gets a number: `Groceries 2.md`.
- **Write.** A CodeMirror editor styled like a Mac text view: list continuation, Tab nesting, formatting keys, `[[` completion, ⌘K links, pasted and dropped images saved to an attachments folder, find and replace, an outline, and undo that survives switching notes. Text pasted from a web page or Google Docs arrives as Markdown, and ⌥⇧⌘V pastes plain text.
- **Read.** ⌘2 puts a rendered preview beside the editor and ⌘3 shows the preview alone. Math, highlighted code and Mermaid diagrams render in it. Task boxes and links in the preview work.
- **Manage.** ⌘R or a double-click renames a note and offers to update the links that point to it, with their count shown first. ⌘⌫ in the list moves a note to the Trash, with Undo for 8 seconds. A folder menu above the list scopes it to one folder.
- **Share.** ⌥⌘C copies the note as HTML, Export… writes HTML or PDF, and ⌘P prints.
- **Keep files safe.** Saves are atomic and keep Finder tags and creation dates. A change made in another app shows up in place. If both sides changed, the disk version goes to a conflict copy next to the note. Snapshots of earlier versions are kept for 7 days.

## Install

Margin needs macOS 26 and builds from source with Xcode, XcodeGen and Node in `~/.local/node/bin`.

```sh
make bootstrap   # npm packages from the lockfile, Playwright's WebKit, the Xcode project
make release     # signed Release build at build/DerivedData/Build/Products/Release/Margin.app
```

`make install` builds it, copies it to `/Applications`, and opens it. Its first launch from there turns on launch at login. `make run` instead starts a Debug build against a fresh temporary notes folder, which is the safe way to try it.

## Settings

⌘, or Settings… in the status item menu opens Settings:
- the notes folder and the global shortcut, ⌃⌥N until you record another
- the default Markdown flavor, the editor font and size, an optional line width limit, line numbers, spell check, and remote images in the preview
- the attachments folder's name, and `.mdx`, `.rmd`, `.qmd` or `.txt` files listed beside `.md`
- launch at login, which the first launch from /Applications turns on once

## Where your notes live

On first run the panel asks for a notes folder and suggests `~/Documents/Margin`, which it creates when you confirm. Margin reads and writes only `.md` and `.markdown` files in that folder and its subfolders. It skips hidden folders such as `.git` and `.obsidian`, `node_modules`, and the attachments folder. Pasted images go to `attachments/` at the top of the notes folder.

Snapshots go to a folder per notes folder under `~/Library/Application Support/Margin/Snapshots/`, and Browse Snapshots… in the status item menu opens the one for your notes. Margin uploads nothing. Its only network traffic is an image on the web that a note links to, which the preview loads.

## Shortcuts

⌘/ shows the full list inside the panel, ⇧⌘P searches every command, and Settings, Shortcuts changes any key. The ones you will use most:

| Keys | Action |
| --- | --- |
| ⌃⌥N | Show or hide Margin, from any app |
| ⌘L | Focus the search field |
| Enter, ⌘Enter | Open the selected note, create a note from the search text |
| ⌘N | New note |
| ⌘R | Rename the note |
| ⌘⌫ | Move the selected note to the Trash (list or search field) |
| ⌘⇧R | Reveal the note in Finder |
| ⌘\ | Show or hide the note list |
| ⌘1 ⌘2 ⌘3 | Editor, editor and preview, preview |
| ⌘F, ⌥⌘F | Find, find and replace |
| ⌘⇧O | Outline |
| ⌘B ⌘I ⌘K | Bold, italic, link |
| ⌃⌘P | Pin the panel open |
| ⌘, | Settings |
| ⌥⇧⌘V | Paste as plain text |
| ⌘W, Esc | Close the panel |

Esc first clears the search, then closes the panel.

## Markdown flavors

A note renders as All by default, which turns on every extension. A note can pick CommonMark, GitHub, Obsidian, Pandoc or MultiMarkdown with `flavor:` in its front matter. [docs/flavors.md](docs/flavors.md) lists which extensions each profile turns on, generated from the code.

## Development

All work goes through `make`. `make help` lists the targets.

- `make check` runs the tool tests, the design lint, the typecheck, Vitest, Playwright WebKit and the Swift unit tests. It needs no screen.
- `make e2e` runs the XCUITests, which drive the real panel and take over the mouse and keyboard.
- `make perf` measures every budget in the spec and rewrites [docs/perf.md](docs/perf.md).

[docs/SPEC.md](docs/SPEC.md) says what Margin does and how it is built, [docs/PLAN.md](docs/PLAN.md) is the ordered list of work, and [docs/trail.tsv](docs/trail.tsv) logs each decision.
