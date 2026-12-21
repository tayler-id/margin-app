---
title: Code blocks
section: Writing
order: 7
summary: Write fenced code with highlighting, set its language, copy it from the preview, and indent it by .editorconfig.
---

# Code blocks

A fenced code block starts and ends with a line of backticks. Margin highlights the code inside by its language, in the editor and the [preview](preview.md), using grey tones: keywords in bold, strings and punctuation lighter, comments in italic.

## Add a code block

Do one of these:

- Select lines and press ⇧⌘K. Margin puts fences around them. Its fence is one backtick longer than any run of backticks inside, so code that holds backticks stays whole.
- Type `/` at the start of a line and choose Code block in the [slash menu](slash-menu.md#insert-a-block-from-the-slash-menu).
- Type three backticks and a language name, such as ` ```python `, on a line of its own.

To take the fences off a block, put the caret inside it and press ⇧⌘K.

## Set a block's language

1. Put the caret in the block, or on either of its fence lines.
2. Press ⇧⌘P and choose Set Code Language….
3. Type to narrow the list of languages, each shown by the name a fence uses with its full name below it.
4. Press Return.

Margin writes the name on the opening fence and keeps anything after it, such as a title. If the caret is not in a block, Margin says "Put the caret in a fenced code block to set its language."

## Expand HTML and CSS abbreviations

In Margin 0.1.6 and later, Tab expands an Emmet abbreviation, the shorthand many code editors take, in a block whose language is html, htm, xml, svg or vue, or css, scss, less or sass.

1. Type the abbreviation inside the block, such as `ul>li*3`.
2. Press Tab. Margin puts the HTML or CSS in its place, with the caret in the first empty spot.
3. Type there, then press Tab to go to the next empty spot. After the last one, Tab types a tab again. Esc stops sooner.

One ⌘Z brings the abbreviation back as you typed it. Tab with no abbreviation before the caret types a tab, as before, and Tab in prose, a sql block or a calc block never expands one. In a jsx or tsx block, start the abbreviation with `<`, as in `<div.card`, so Tab after a word of JavaScript still types a tab.

| You type | Tab gives |
| --- | --- |
| `ul>li*3` | A `ul` holding three empty `li` items, one to a line |
| `div.card>h2+p` | `<div class="card">` holding an `h2` and a `p` |
| `a[href=#]` | `<a href="#"></a>`, with the caret inside the link |
| `m10` | `margin: 10px;` |
| `p10-20` | `padding: 10px 20px;` |
| `df` | `display: flex;` |

To see every form with what Tab gives, press ⇧⌘P and choose HTML and CSS Abbreviations Cheat Sheet.

## Copy code from the preview

In the preview, each code block has a row above it with its language and a Copy button. Click Copy to put the block's text on the clipboard, as written. The button reads Copied for a moment. [Exports and print](export.md) leave this row out.

## Format code with Prettier or .editorconfig

Format Code Blocks writes a block's code the way your project says. A block in a language Prettier formats goes through Prettier. Any other block is indented by your `.editorconfig` files.

1. Put the caret in a code block, or outside every block to format them all.
2. Press ⇧⌘P and choose Format Code Blocks.

Margin reads each `.editorconfig` from the note's folder upward, and stops at one that says `root = true`. It matches sections against a file named for the block's language, such as `block.py` for a `python` block. Then it applies these settings:

| Setting | What Margin does |
| --- | --- |
| `indent_style`, `indent_size`, `tab_width` | Rewrites each line's indent as tabs or spaces |
| `trim_trailing_whitespace` | Removes spaces and tabs at the ends of lines |

The notice says "Formatted the code block by .editorconfig.", or that no `.editorconfig` applies. One ⌘Z undoes it.

### Prettier

For JavaScript, TypeScript, JSON, CSS, SCSS, Less, YAML, HTML, Vue, Markdown and GraphQL blocks, Margin runs Prettier 3.9.10 on your Mac, and it rewrites the code itself, not only its indents. It reads your Prettier settings as Prettier does: the nearest folder above the note with a `.prettierrc`, `.prettierrc.json`, `.prettierrc.yaml` or `.yml`, or a `package.json` or `package.yaml` with a `prettier` key, with that config's `overrides` matched against a file named for the block. Your `.editorconfig`'s indent, line width and quote style apply under the Prettier config, as in Prettier. With no config at all, Prettier's defaults apply.

Margin never runs a script config such as `prettier.config.js`, and does not read `.prettierrc.json5` or `.prettierrc.toml`. With one of those, the block is indented by `.editorconfig` alone and the notice says why. If Prettier cannot read the code, the block stays as it was and the notice gives Prettier's reason. A block in a list or a quote keeps its indent or its `>` marks. The note keeps its own line endings.

## Paste code from a chat or a developer tool

Code you copy from a chat app or a developer tool [pastes](formatting.md#paste-formatted-text) as one fenced block. Margin keeps its language label as the fence's language and leaves out the text of copy buttons.

## Explain a block with AI

With AI on, Explain describes the code block at the caret. See [AI in a note](ai.md#explain-code-or-an-equation).

## Run a code block

A block in Python, JavaScript, a shell or Swift has Run at the end of its first line. Click it, or put the caret in the block and press ⇧⌘↩. Fences named `python` or `py`, `javascript` or `js`, `zsh`, `shell`, `bash` or `sh`, and `swift` run.

The first run in a note asks first, and names what the code may do. It runs on this Mac, it can read your files, it can write only in a temporary folder that Margin deletes after the run, and it cannot reach the network, not even this Mac's own. After you choose Run, other blocks in that note run without asking until you quit Margin.

The output shows under the block, with standard error under Errors, and the line above it says how the run ended, such as Exit 0 · 84 ms. It never goes into the note. Close takes it away, and running the block again replaces it. A run stops after 10 seconds, and Esc stops it sooner, along with anything it started. Each stream keeps its first 256 KB, and at most four blocks run at once. Quitting Margin ends every run. Code that asks for the user's name gets the number macOS keeps for you, such as 501, since the run cannot reach the directory service.

JavaScript runs in JavaScriptCore, which comes with macOS and has no `fetch`. Python and Swift need the Command Line Tools or Xcode. Without them, the result says so. Run `xcode-select --install` in Terminal to get them.

Margin never runs a block on its own, from the preview, or from an AI reply.

## Write tests for a block

With AI on, put the caret in a Python, JavaScript, shell or Swift block, press ⌘J and choose Write Tests for Block. The tests arrive as a proposal of a block under it, such as ` ```python test `, and the note changes only when you accept it. A note kept out of AI sends nothing, and a protected passage goes as a placeholder, as for every AI command.

Run a test block as any other, with its Run button or ⇧⌘↩. Margin runs the nearest block of the same language above it and then the tests, as one program, so the tests call its functions directly. The line over the output reads Passed when the program ends with exit status 0, and Failed with the status otherwise. The test values are not flagged as new numbers, since the run checks them.

## Run SQL

A ` ```sql ` block can hold a database schema or queries you run against a database. See [SQL schema blocks](schema-blocks.md) and [Database connections](databases.md).

## See also

- [SQL schema blocks](schema-blocks.md), for what Margin reads and checks in a sql block
- [Math in notes](calc.md), for calc blocks, which show an answer beside each line
- [Plugins, macros and hooks](plugins.md), to draw a fenced block of your own language
- [HTML blocks](html-blocks.md), to draw HTML in a note rather than show it as code
