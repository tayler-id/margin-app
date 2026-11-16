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

## Copy code from the preview

In the preview, each code block has a row above it with its language and a Copy button. Click Copy to put the block's text on the clipboard, as written. The button reads Copied for a moment. [Exports and print](export.md) leave this row out.

## Indent code by .editorconfig

If your project has `.editorconfig` files, Margin can indent code blocks the way they say.

1. Put the caret in a code block, or outside every block to format them all.
2. Press ⇧⌘P and choose Format Code Blocks.

Margin reads each `.editorconfig` from the note's folder upward, and stops at one that says `root = true`. It matches sections against a file named for the block's language, such as `block.py` for a `python` block. Then it applies these settings:

| Setting | What Margin does |
| --- | --- |
| `indent_style`, `indent_size`, `tab_width` | Rewrites each line's indent as tabs or spaces |
| `trim_trailing_whitespace` | Removes spaces and tabs at the ends of lines |

The notice says "Formatted the code block by .editorconfig.", or that no `.editorconfig` applies. One ⌘Z undoes it. Format Code Blocks changes only indents and line ends, not the code itself.

## Paste code from a chat or a developer tool

Code you copy from a chat app or a developer tool [pastes](formatting.md#paste-formatted-text) as one fenced block. Margin keeps its language label as the fence's language and leaves out the text of copy buttons.

## Explain a block with AI

With AI on, Explain describes the code block at the caret. See [AI in a note](ai.md#explain-code-or-an-equation).

## Run SQL

A ` ```sql ` block can hold a database schema or queries you run against a database. See [SQL schema blocks](schema-blocks.md) and [Database connections](databases.md).

## See also

- [SQL schema blocks](schema-blocks.md), for what Margin reads and checks in a sql block
- [Math in notes](calc.md), for calc blocks, which show an answer beside each line
- [Plugins, macros and hooks](plugins.md), to draw a fenced block of your own language
