---
title: Links and wikilinks
section: Writing
order: 4
summary: Link to web pages and other notes, preview and follow links, and see which notes link to the one you are in.
---

# Links and wikilinks

Margin reads two kinds of links between notes: wikilinks such as `[[Plan]]`, and ordinary Markdown links to a `.md` file. It keeps a map of every link in your notes, so it can show what links to a note, fix links when you [rename one](manage-notes.md#rename-a-note), and find links that lead nowhere.

## Add a link

- Select text and press ⌘K. The text becomes the link's text, and Margin selects the place for the address so you can type or paste it.
- Select a web address and press ⌘K. The address becomes both the text and the target, with the text selected so you can type over it.
- Select text and paste a web address over it. The text becomes a link to that address.
- Put the caret in a link, or in its text, and press ⌘K to take the link off.

A paste counts as a web address when it is a single `http`, `https`, `mailto` or `www.` address with no spaces. A paste into code or into a link stays text.

## Link to another note

1. Type `[[`. A list of note titles opens.
2. Type to narrow the list.
3. Press Return to put in the wikilink and its closing brackets.

Press Esc to close the list. When two notes share a title, the list shows each one's folder and the link names the note by its path.

A wikilink can point at a heading, `[[Plan#Budget]]`, or show other text, `[[Plan|the plan]]`. Wikilinks work in the Obsidian and All flavors, and the list does not open in code. See [Markdown flavors](flavors.md).

## Open a link

⌘-click a link in the editor, or click it in the [preview](preview.md#click-in-the-preview).

- A web address opens in your default browser.
- A wikilink or a relative `.md` link opens that note in Margin.
- A wikilink to a note that does not exist [creates the note](find-and-create.md#create-a-note) at the top of your notes folder.
- A linked image follows its link, and a reference link follows its definition.

Press ⌘[ to go back to the note you came from.

## Link to code in a repository

A repository is a folder of code you connect to a workspace in Settings, General, under Repositories, with Add Repository…. Margin reads its files and never writes to them.

Write a link to a file in it as `repo:` and then the repository's name and the file's path, with lines if you want them:

```markdown
See [the user model](repo:api/src/user.ts#L10-L20).
```

Clicking the link opens the file without running it. A text file, scripts included, opens in your editor, or in the app that opens plain text when its own app is one that would run it, such as Terminal for a `.command` file. A program, an app, an installer or a file marked executable shows in Finder instead. A link that leaves the repository's folder, through `..` or a link inside it, goes nowhere. A link to an issue or an API page is an ordinary web link.

To copy code into the note, choose Insert Snippet from Repository… in the palette, pick a repository and a file, and type the lines, such as `10-20`. The snippet arrives as a code block that records where it came from and a hash of its lines:

````markdown
```ts origin=api/src/user.ts#L10-L20 sha=6c516cfc306e
...
```
````

When the code changes, choose Affected Docs… in the palette. It lists, under each note, every snippet whose lines no longer match their hash, every snippet whose file or lines are gone, and every `repo:` link whose file is gone. A snippet from a repository this workspace has not connected says Not connected. Press Return on a row to open the note at it.

To bring a snippet up to date, put the caret in it and choose Update Snippet. Margin reads the lines again and proposes them with their new hash, and the note changes only when you accept.

## Preview a linked note

In the editor, hold ⌘ and rest the pointer on a link to another note. In the preview, rest the pointer on the link for a moment. A popover shows the linked note, or the section a heading link names, and scrolls on its own.

Move the pointer into the popover to keep it open. Move away, let go of ⌘, click or press Esc to close it. Click the link itself to open the note.

## Embed a note

Write `![[Plan]]` on a line of its own to show the whole note Plan in the preview, or `![[Plan#Budget]]` to show one section. The embed sits in a box under an Embedded label and the source's name. Click the name to open the note. The embed updates when you edit its source.

An embed among other words stays a link. A note cannot embed itself, and an embed inside an embedded note stays a link, so no note draws itself in a loop.

## See which notes link here

When other notes link to the open note, the [footer](window-tour.md#the-footer) says so, such as "3 notes link here". Click it to list those notes. Use the arrow keys and Return, or click, to open one. Press Esc to close the list.

## Find unlinked mentions

The footer also counts notes that name the open note without linking to it, such as "2 notes mention this". The list shows them under Unlinked mentions, each with how many times it names the note.

A mention is the note's title as whole words, ignoring case and accents. So `Plan` counts in "plan" and "PLAN" but not in "planning". Margin does not count the title in front matter, code or an existing link.

## Link the mentions in a note

In the footer's list, click the Link button beside a note under Unlinked mentions. Margin makes each mention in that note a wikilink and keeps the sentence reading as before. A mention written "plan" becomes `[[Plan|plan]]`. Margin takes a [snapshot](safety.md#snapshots) of the note first, then says, for example, "Linked 2 mentions of Plan in Draft".

## Fix broken links

1. Press ⇧⌘P and choose Note Health.
2. Margin saves the note and lists, with their lines, links that lead nowhere: a note no link can find, a file or image that is not in the notes folder, and a heading the linked note does not have.
3. Click a row to go to its line, or use its buttons:
   - Create Note makes and opens a missing note.
   - Remove Link keeps the link's text, or removes an image or an embed.
   - Restore brings back [a missing file](images.md#restore-a-missing-attachment) from a backup, when one holds it.

The list updates as you edit. A note with no problems shows "No broken links or missing images." Press Esc or click Done to close it. Margin does not check web links, since it [does not go online](privacy.md#when-margin-goes-online) to test them.

## Rename a heading without breaking links

To rename a heading and update every link that points at it, see [Outline, headings and sections](outline-and-sections.md#rename-a-heading).

## See also

- [Outline, headings and sections](outline-and-sections.md), to rename headings and move sections without breaking links
- [Rename, delete and organize notes](manage-notes.md), to rename or merge notes with their links updated
- [Tags, properties and bases](properties-and-bases.md), to group notes by tag and property
