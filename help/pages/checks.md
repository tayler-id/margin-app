---
title: Check a note
section: Writing
order: 12
summary: Check a note's accessibility, style rules and front matter before you publish or share it.
---

# Check a note

Margin has commands that check the open note against a set of rules and list what they find above the editor. Each list works like the [outline](outline-and-sections.md#open-the-outline). Type to filter it, use the arrow keys to choose a row, press Return to go to the problem, and press Esc to close the list. Nothing is checked until you run a command.

## Check accessibility

1. Press ⇧⌘P and choose Check Accessibility.
2. The list shows two kinds of problem:
   - An Error for each image with no [alt text](images.md#add-alt-text-and-a-caption), with its line and path.
   - A Warning for each heading that skips a level, such as a level 4 heading under a level 2.
3. Choose a row and press Return. For an image, Margin opens the Alt text and caption sheet. For a heading, it puts the caret at the heading's start.

The list also names the language the [HTML export](export.md#export-a-note) will declare, from the note's `lang` property or else your Mac's language. A note with neither problem says "No accessibility problems." and the language.

The HTML export writes that language into the page, and writes a [numbered table's caption](preview.md#number-figures-equations-and-tables) as the table's own caption.

## Check style with Vale rules

If your project uses Vale for terms and style, Margin can run its rules on a note.

1. Press ⇧⌘P and choose Check Style.
2. Margin finds the nearest `.vale.ini`, `_vale.ini` or `vale.ini` in the note's folder or a folder above it, and the styles it names.
3. The list shows each alert with its level, its rule, the text it matched and its message. Press Return to select the match.

While the list is open, a dotted line marks each match in the editor, with the message as its tooltip. Fix a match and its row goes away.

Margin runs Vale's existence and substitution rules, and its Vale.Terms and Vale.Avoid rules with your vocabulary. It names any other rule types it did not run. It leaves out front matter, code, math, HTML, comments and link addresses.

If no `.vale.ini` applies, or the note raises no alerts, the list says so. Margin reads up to 2,000 style files and 8 MB, and passes over hidden files and files over 1 MB.

## Check front matter against a schema

You can describe the [properties](properties-and-bases.md#edit-a-notes-properties) a note should have in a JSON Schema, and check the note against it.

1. Name the schema in one of two ways:
   - In the note's front matter, as `$schema: schemas/post.yaml`.
   - In `.margin/frontmatter.json`, by which notes it applies to:

     ```json
     {"version": 1, "schemas": [{"files": "Blog/**", "schema": "schemas/post.yaml"}]}
     ```

2. Press ⇧⌘P and choose Check Front Matter.
3. The list shows each problem by its key, such as `tags[1]` or `author.name`, and what is wrong, such as Missing, Must be a string, or Not in the schema. Press Return to go to the key.

A path is read from the notes folder, or from the note's folder when it starts with `./` or `../`. Margin refuses a path that leads out of the notes folder. The schema can be YAML or JSON.

Margin checks these keywords: `type`, `enum`, `const`, `required`, `properties`, `additionalProperties`, `items`, `minItems`, `maxItems`, `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `allOf`, and `$ref` to the schema's own definitions. The list's last line names any keyword it did not check, such as `format`. A note that passes says "The front matter follows schemas/post.yaml."

## Other checks

- To list a note's hard line breaks, see [Write and edit](editor.md#see-where-lines-break).
- To find links that lead nowhere, see [Links and wikilinks](links.md#fix-broken-links).
- To review the SQL in a note, see [Review SQL](schema-review.md).
- To check the instruction files for coding agents, see [Connect a coding agent](agents.md#check-agent-instruction-files).

## See also

- [Images and attachments](images.md), to add alt text and captions
- [Export, print and share](export.md), to export the checked note as HTML or PDF
- [Tags, properties and bases](properties-and-bases.md), to edit the front matter a schema checks
