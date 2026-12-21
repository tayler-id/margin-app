# What's new in Margin

Choose Check for Updates… in Margin's menu to install a new release. Versions 0.1.2, 0.1.3 and 0.1.10 were never distributed separately.

## 0.1.11, 2026-12-21

### New

- **Tagged PDFs that name themselves PDF/UA-1.** A tagged PDF now says it meets PDF/UA-1, the standard for accessible PDFs, when every image in the note has alt text and its headings start at level 1 and skip no level. A note that misses one exports as before, without the mark. See [Export a tagged PDF](https://tayler-id.github.io/margin-releases/#/export/export-a-tagged-pdf).
- **Reach a database through an SSH host.** A PostgreSQL or MySQL connection can name an SSH host, such as a bastion. Margin runs your own `ssh` to it, with your SSH config and keys, for as long as the connection is open. See [Connect through an SSH host](https://tayler-id.github.io/margin-releases/#/databases/connect-through-an-ssh-host).

- **Encrypted notes.** Note > Encrypt Note saves a note as an age file that only this Mac's key opens, after Touch ID or your login password. An encrypted note stays out of search and AI. Encrypt Folder… keeps every note in a folder encrypted, and Export Encryption Key… takes the key to another Mac. See [Encrypted notes](https://tayler-id.github.io/margin-releases/#/encrypted-notes).
- **Chat across all your notes.** In Chat, type @ and choose All notes. Each question searches your notes on this Mac, by their words and, with Find by meaning on, by meaning, and lists the passages it would send before you send them. The PDFs your notes link are searched too, and Search Harder asks again more widely. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/chat-about-a-note).
- **Run a code block.** A Python, JavaScript, shell or Swift block has a Run button, and ⇧⌘↩ runs the block at the caret. The code runs on your Mac with no network, can write only in a temporary folder, and shows its output under the block without changing the note. Write Tests for Block asks AI for tests that run the same way. See [Code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks/run-a-code-block).
- **HTML that renders in the note.** A block fenced as `{=html}` draws as the page its HTML makes, in the editor and the preview, with its styles and scripts running. It cannot reach your notes, your files or the network. See [HTML blocks](https://tayler-id.github.io/margin-releases/#/html-blocks).
- **Several workspaces.** Each folder you choose as the notes folder becomes a workspace. Switch from the status item's menu, the folder menu or Switch Workspace… in the palette, and Margin opens the note you last had open there. Give a workspace its own hotkey in Settings, Shortcuts. See [Set up your notes folder](https://tayler-id.github.io/margin-releases/#/notes-folder/work-in-several-folders).
- **Schema checks for ORM models and MySQL.** The schema check, Review and the diagram read Prisma, Rails, Django and SQLAlchemy models as tables. `sql: mysql` in a note's front matter reads its SQL as MySQL, and Import Schema and Compare with Database read a MySQL connection. See [SQL schema blocks](https://tayler-id.github.io/margin-releases/#/schema-blocks/use-orm-models).
- **Review SQL inside code.** Review reads SQL written as a string in a TypeScript, JavaScript, Python, Go or Ruby block. See [Review SQL](https://tayler-id.github.io/margin-releases/#/schema-review/review-sql-inside-code).
- **Link to code in a repository.** Connect a repository in Settings, General, link to a file in it with `repo:`, and insert its lines as a snippet that records where they came from. Affected Docs… lists the snippets whose code has changed since. See [Links and wikilinks](https://tayler-id.github.io/margin-releases/#/links/link-to-code-in-a-repository).
- **Read the text in an image or a scanned PDF.** Recognize Text reads an image in the note, or each page of a PDF it links, on your Mac, and puts the words below it as a proposal, with lists and tables kept. See [Images](https://tayler-id.github.io/margin-releases/#/images/read-the-text-in-an-image-or-a-scanned-pdf).
- **Format code blocks with Prettier.** Format Code Blocks now runs Prettier on JavaScript, TypeScript, JSON, CSS, YAML, HTML, Markdown and GraphQL blocks, with your project's Prettier settings and `.editorconfig`. Other blocks are indented by `.editorconfig` as before. See [Code blocks](https://tayler-id.github.io/margin-releases/#/code-blocks/format-code-with-prettier-or-editorconfig).
- **Chat answers you can check and use.** A chat answer's quotes link to their notes, and one a note does not hold says Not found in note. A change it suggests to the open note shows with Apply, which puts it in as a proposal. Save writes the chat as a note. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/chat-about-a-note).
- **New Tab is a blank note.** ⌘T opens a new tab with a new, empty note, ready to type in. If you go to another note without typing anything, Margin moves the empty note to the Trash. See [Tabs and layouts](https://tayler-id.github.io/margin-releases/#/tabs-and-layouts).
- **OpenAI.** Choose OpenAI in Settings, AI, add your API key, and pick a model. Margin keeps the key in your Keychain, and the Send bar names OpenAI and what a run should cost. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/turn-on-ai).
- **Your MCP servers as chat tools.** Add an MCP server in Settings, AI, Tools, and with Claude a chat can call its tools. A tool that only reads runs, and any other asks first with Allow Once or Deny. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/chat-about-a-note).
- **Web search in chat.** With Claude, Chat's Web Search switch lets Claude search the web, at most five times a question. Each search shows its query and pages, and the answer lists its sources. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/chat-about-a-note).
- **A model for each command.** A saved command can name its own model in its front matter, and `.margin/ai.json` can name one for a built-in command, such as a cheaper model for Summarize. The estimate and the AI log use that model's price. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/choose-a-model-for-a-command).
- **Models on your Mac.** Choose Local in Settings, AI, to run Ollama or LM Studio on your Mac. Pick the server and a model it lists. It needs no key and nothing leaves your Mac. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/turn-on-ai).
- **OpenRouter.** Choose OpenRouter in Settings, AI, add your API key, and pick a model from Anthropic, OpenAI, Google or others. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/turn-on-ai).
- **Gemini.** Choose Gemini in Settings, AI, add your API key from Google AI Studio, and pick a model. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/turn-on-ai).
- **Shortcuts and Spotlight.** The Shortcuts app and Spotlight offer New Note, Append to Note, Find Notes, Open Note and Ask About Notes, and Spotlight lists your notes by title. See [Find and create notes](https://tayler-id.github.io/margin-releases/#/find-and-create/use-shortcuts-and-spotlight).
- **Fill a base column with AI.** With AI on, a property's column in a base table has a menu with Fill Property with AI…. Say what to write, such as a one-line summary, and Margin asks for each note the table shows, then lists one change a note on that property's line for you to accept before anything is written. See [Tags, properties and bases](https://tayler-id.github.io/margin-releases/#/properties-and-bases/fill-a-column-with-ai).
- **Finish a sentence as you type.** With On this Mac chosen, Complete as I type shows the rest of the sentence in grey when you pause at the end of a paragraph, and Tab takes it. It is off until you turn it on in Settings, AI. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/finish-a-sentence-as-you-type).
- **Record audio.** Note > Record Audio records from the microphone, with the time and a Stop button over the note, then links the recording and transcribes it on your Mac. See [Images](https://tayler-id.github.io/margin-releases/#/images/transcribe-a-recording).
- **Meeting notes from a transcript.** Meeting Notes from Transcript, in the AI commands, turns a transcript into Summary, Decisions and Action items below it, as a proposal. It reads only text with a transcript's times. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/write-meeting-notes-from-a-transcript).
- **Transcribe a recording.** Transcribe Audio… copies an audio file into the attachments folder, links it so the preview plays it, and writes its words below the link on your Mac, in paragraphs at each pause with their times. See [Images](https://tayler-id.github.io/margin-releases/#/images/transcribe-a-recording).
- **Describe an image with Claude.** Describe Image sends the image at the caret to Claude after a bar shows what goes and what it should cost, and Claude's alt text and caption fill the Alt text and caption sheet for you to save or change. See [Images](https://tayler-id.github.io/margin-releases/#/images/describe-an-image-with-claude).
- **Tagged PDF.** Export… and Export Section… can save a tagged PDF, which marks each heading, list, table, link and image so VoiceOver and other screen readers can move through it and read image descriptions. It keeps your template's fonts and margins and the PDF's header, footer and cover. See [Export](https://tayler-id.github.io/margin-releases/#/export/export-a-tagged-pdf).

### Fixed

- A tagged PDF keeps a list item's own words when the item also holds a list. It left them out.
- A tagged PDF keeps words written straight into an HTML quote. It left them out.
- A tagged PDF marks display math as a formula with its TeX as its text. It marked it as a paragraph.
- In split view, the preview stays where you scrolled it when the Mac is busy. A slow moment could push it back by a line.

## 0.1.9, 2026-11-21

### New

- **Related notes.** With Find by meaning on, a Related list under the note list shows the five notes closest in meaning to the section you are writing in, each with its closest passage. Click one to open it, or click Link to put a link to it after the caret. It runs on your Mac and works with AI off. See [AI across notes](https://tayler-id.github.io/margin-releases/#/ai-across-notes/related-notes).
- **Chat about a note.** Press ⌘J and choose Ask in Chat. A pane opens beside the note, and each question takes the note along as it is when you ask, with the earlier turns. Type @ to add another note or a folder to what goes along. Recent lists your saved chats. See [AI in a note](https://tayler-id.github.io/margin-releases/#/ai/chat-about-a-note).

### Fixed

- A note whose record of AI-written text is still in iCloud opens at once. Margin waited on that file's download inside its note store, so for up to two minutes no other note in the list would open.
- A note iCloud keeps in the cloud shows "Margin is downloading this note from iCloud." and opens with its text once it is here. Margin used to wait on the download, and no other note would open meanwhile. It also stops waiting on a project's `.editorconfig`, Vale files, agent files, macros and plugins that are still in iCloud.
- The window opens where macOS opens a new window, centered across the screen with the pointer and a little above the middle.
- ⌘M and Minimize in the Window menu minimize the window.
- ⌃⌥N, the menu bar icon and the Dock bring a minimized window back where it was, and bring an open window forward where you left it.
- The green button at the window's top left fills the screen, as it does in Apple's apps, so the text fills the width.
- The Update to button stays readable while another window is in front.
- The shortcut sheet and the guide say Esc clears the search, since Esc no longer closes the window.

## 0.1.8, 2026-11-17

### New

- **Margin opens as a window.** ⌃⌥N, the menu bar icon, the Dock, Applications and Finder open Margin's window in the middle of the screen, and it stays open until you click its close button or press ⌘W. A click elsewhere or Esc leaves it open. While it is in front, Margin's menus show in the menu bar. A launch at login opens no window.
- **The version and a purple Update button in the title bar.** The right end of the title bar shows the version you have. When a new version is ready, a purple Update to button beside it shows what changed and installs it.
- **Keep on Top.** Press ⌃⌘P, click the pin glyph or choose Keep on Top in the Window menu to keep the window above other apps' windows.

## 0.1.7, 2026-11-16

### New

- **Short forms in your writing.** Type `;table3x4` and press Tab for a table of 3 columns and 4 rows, or `;task3` for three tasks. `;ul3`, `;ol3`, `;link`, `;img`, `;code`, `;callout`, `;math`, `;fm`, `;date` and `;time` work too. Press ⇧⌘P and choose Short Forms Cheat Sheet for the list.
- **Merge Note Into…** Press ⇧⌘P and choose it to add the open note's text to the end of another note. Margin moves the open note to the Trash and points every link at the note that remains.
- **Three more cheat sheets.** Slash Menu, Bases and Search Filters, each in the palette (⇧⌘P).
- **About Margin.** In Margin's menu and the status item's menu, it shows the version you have.

## 0.1.6, 2026-11-16

### New

- **Updates from inside Margin.** Margin checks once a day for a new version. When one is ready, an Update to button shows in the editor's footer and at the top of Margin's menu. Click it to see what changed and install. Check for Updates… looks now, and Settings, General turns the daily check off.
- **Margin in the Dock.** Margin has a Dock icon, which opens the panel, so you can reach it even when macOS hides the menu bar icon. Turn off Show Margin in the Dock in Settings, General to keep it in the menu bar alone.
- **Emmet in HTML and CSS blocks.** Type `ul>li*3` in an html block, or `m10` in a css block, and press Tab. Press ⇧⌘P and type `cheat` for the HTML and CSS Abbreviations Cheat Sheet.
- **Markdown Cheat Sheet.** Press ⇧⌘P and choose Markdown Cheat Sheet for every mark Margin reads, with the key that writes it.
- **Add Front Matter.** Press ⇧⌘P and choose Add Front Matter to write the block at the top of a note with the cursor inside it. Turn On Math for This Note writes `calc: true` for you.
- **Roots and recipe fractions in math.** `√50000` and `∛27` work. `1/3 cup` is a third of a cup, and `1 1/3 cups in ml` is 315.45 ml.

### Fixed

- The palette's Review is now Review SQL, the name the guide uses, so typing `review sql` finds it.
- Code comments, punctuation and strings in the preview were too light to read easily. They now meet WCAG AA contrast in every theme.
- The Schema Settings sheet says what `naming` and `groups` hold, with an example group.

## 0.1.5, 2026-11-15

### New

- **Margin Help.** The whole guide inside Margin, offline. Choose Margin Help in the menu bar icon's menu, the panel's ⋯ menu or the command palette (⇧⌘P). Open in Browser shows the same page on the docs site.
- **Open Schema Settings.** Press ⇧⌘P and type `schema settings` to edit your notes folder's `.margin/schema.json` in a sheet. Margin writes the file with its defaults when you have none, and uses a saved change right away.
- **The panel opens on first launch.** A new install drops the panel down to ask for your notes folder, so you see Margin even when macOS hides its menu bar icon.

### Fixed

- In the Sepia theme, code punctuation and strings in the preview were too light to read easily. They now meet WCAG AA contrast.

## 0.1.4, 2026-11-15

### New

- **Cheat sheets.** Press ⇧⌘P and type `cheat`. The Schema Abbreviations sheet lists every abbreviation with the SQL Tab writes, and the Math sheet lists every kind of calculation with its answer. Each has a filter.
- **Fractions in math.** Fraction characters such as ½ and ¾, and mixed numbers such as `1 1/2 pounds`, work as Soulver reads them.
- **More percent phrases.** `50 as % of 200` and `what % of 200 is 50` both answer 25%.

### Fixed

- The block menu changed the line after a selection that ended at that line's start.
- The block menu put a prefix on table rows, `* * *` and a heading's underline.
- Backspace on the last letter of bold text left `****` in the file.
- Typing `|` after a `\` in a table cell split the cell.
- macOS capitalized `table:` in a SQL block, so the abbreviation did not expand. `Table:` works too.
- `1½ * 2` answered 2.

## 0.1.1, 2026-11-15

- Notarized by Apple, so Margin opens on its first launch with no extra step.

## 0.1.0, 2026-11-15

- The first version published, installed with Homebrew from the tap `tayler-id/margin`. It was signed with Developer ID but not notarized, so macOS stopped its first launch until you clicked Open Anyway in System Settings, Privacy & Security.
