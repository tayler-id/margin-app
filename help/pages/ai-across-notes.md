---
title: AI across notes
section: AI
order: 2
summary: Ask questions about all your notes, change many notes at once, review drafts, and search by meaning.
---

# AI across notes

Some AI commands read more than the open note. They answer questions from your notes, apply one change to many notes, and check a draft against another note. As in a single note, nothing changes until you accept it, and notes you keep out of AI never take part. See [AI in a note](ai.md#set-rules-for-a-folder).

## Ask about your notes

1. Press ⌘J and choose Ask About Notes….
2. Type your question.
3. Margin [searches for its words](find-and-create.md#search-your-notes) and shows the best passage from each matching note. Remove any you do not want sent.
4. Send the question.

The answer cites each claim with a [link](links.md#link-to-another-note) to its passage, `[[Note#Heading]]`, and a short quote. A quote Margin cannot find in the note it names reads "Not found in note". On this Mac, the passages stay under 1,100 words in all, so one call can answer.

## Change several notes at once

1. Press ⌘J and choose Change Across Notes….
2. Describe the change, such as renaming a product.
3. Tick the notes to change.
4. Review the proposals. Every hunk appears in one list, grouped by note, with Accept and Reject for each hunk and each note.

Margin does not flag a detail you named in your request, so a rename needs no hand check of every hunk. When you apply the changes, Margin holds back any note that [changed meanwhile](safety.md#when-another-app-changes-a-note). To undo the whole set later, even after the review closes, press ⌘J and choose Undo Change Across Notes. A note changed since stays as it is.

## Review a draft

Press ⌘J and choose Review Draft. Margin reads the note and lists gaps, contradictions and terms the note never defines, above the editor. Each finding quotes the note. Margin keeps only findings whose quote it can find, and says how many it dropped. Choose a finding and press Return to select its quote. A finding goes away once you change the text it quotes.

## Check a draft against a checklist

1. Press ⌘J and choose Check Against….
2. Choose the note that holds the checklist or style rules.

Margin lists each item as Pass, Fail or Cannot tell. A pass must quote the draft, and a quote that is not in the draft turns the item into Cannot tell. Margin checks that the quoted words exist, not that they prove the verdict, so read the list with care.

## Keep dependent notes up to date

A note can say it depends on others in its [front matter](properties-and-bases.md#edit-a-notes-properties):

```yaml
---
depends: [[Spec]]
---
```

Use a list for several notes. In TOML front matter, write `depends = ["[[Spec]]"]`.

Press ⌘J and choose Notes Needing Review. Margin lists each note whose file is older than a note it depends on, and each note whose dependency is gone or kept out of AI. Choose a note to have AI propose an update, with the other note's text sent along and named on the Send line. Accept the update and the note's newer date clears its row.

## Search by meaning

Find by meaning searches for notes about an idea, even when they use other words. It runs on your Mac and works with AI off.

1. Press ⌘, and open the [AI settings](settings.md#ai).
2. Turn on Find by meaning. It is off at first.
3. In the search field, type `?` and then your words.

The list shows each note's closest passage. Delete the `?` to go back to ordinary search.

Margin reads each section of each note in the background, at low priority, and keeps what it learns in its [Application Support folder](privacy.md#where-margin-keeps-its-files). Notes kept out of AI are never read.

## Related notes

With Find by meaning on, a Related list sits under the note list. It shows up to five notes closest in meaning to the section your caret is in, each with its closest passage, and follows the caret half a second after it moves to another section. In a short window it shows fewer, so the note list keeps most of the room.

- Click a note to open it.
- Click Link to put a link to it after the caret, such as `[[Launch plan]]`, or `[[Team#Roles]]` when the closest passage sits under a heading. The note then leaves the list.

The list leaves out the open note, notes it already links to, and notes kept out of AI. A note kept out of AI shows no list, since Margin never reads it.

## Review proposals from coding agents

Edits from coding agents wait in the same review as Change Across Notes. See [Connect a coding agent](agents.md#review-what-an-agent-proposes).

## See also

- [AI in a note](ai.md), to turn on AI and run commands on one note
- [Check a note](checks.md), to check a note against Vale style rules, with no AI
- [Find and replace](find-and-replace.md), to replace exact text across notes, with no AI
