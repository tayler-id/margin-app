---
title: Encrypted notes
section: Notes
order: 5
summary: Keep a note's words in an age file that opens only with this Mac's key, behind Touch ID, and out of search and AI.
---

# Encrypted notes

An encrypted note is saved as an [age](https://age-encryption.org) file, `Plan.md.age`, next to your other notes. Only a key kept in this Mac's login keychain opens it, and Margin asks for Touch ID or your login password before it uses the key. The list shows the note under its name, Plan, with a lock after it.

The file stays an ordinary file. You can copy it, back it up, and open it outside Margin with the `age` tool and your key.

## Encrypt a note

1. Open the note.
2. Choose Note > Encrypt Note, or Encrypt Note in the [command palette](window-tour.md#the-command-palette), ⇧⌘P.

Margin saves what you typed, writes `Plan.md.age`, and opens it to check that it reads back the same. Only then does it delete `Plan.md` and the note's [snapshots](safety.md#snapshots). It deletes them for good rather than moving them to the Trash, since the Trash would keep the words in the clear. The note stays open, and you keep typing where you were.

The first note you encrypt makes this Mac's key. Margin keeps it in your login keychain as "Margin encrypted notes". Any other app that tries to read it makes the keychain ask you first, and Margin itself uses it only after Touch ID or your password.

If a note named `Plan.md.age` is already in the folder, Margin leaves both files as they are and says so.

## Open an encrypted note

Choose it in the list as you would any note. The first time in a session, Margin asks for Touch ID or your password. It keeps the key unlocked until Margin quits, so the next encrypted note opens without asking.

If the key stays locked, or this Mac has no key, or the note was encrypted with another key, the note stays closed and Margin says which.

## Decrypt a note

1. Open the encrypted note.
2. Choose Note > Decrypt Note.

Margin writes `Plan.md` with the note's text, checks it, then deletes `Plan.md.age`.

## What stays out

While a note is encrypted, Margin keeps its words to itself:

- Search, related notes and Ask About Notes never read it, so they find it by its title only.
- AI commands and [Chat](ai.md) refuse it, with "This note is encrypted, so it stays out of AI." A coding agent working through Margin cannot read it.
- Its links are not read for backlinks.
- A snapshot of it holds its age file, never its words.

Export and Print still write the note's words, since you asked for them. Share offers its words and its age file.

## When another app changes it

When the file changes on disk, such as from another Mac through iCloud Drive, Margin opens the new version with the key and shows it in place. When you have unsaved typing, the version on disk is kept beside it as `Plan (conflict 2026-11-22 0905).md.age`, still encrypted.

If the new version was encrypted with a key this Mac does not have, Margin says so and leaves your text in the editor. Your next save keeps that version as a conflict copy.

## Good to know

- Margin's hourly [backups](safety.md#backups), Time Machine and any sync service keep the copies they made before you encrypted the note. Encrypting a note does not reach into them.
- The key stays on this Mac. iCloud Keychain does not sync the login keychain.

## See also

- [How Margin keeps your notes safe](safety.md)
- [Manage notes](manage-notes.md)
- [Privacy](privacy.md)
