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

## Encrypt a folder

An encrypted folder keeps every note in it, and in the folders inside it, encrypted.

1. Choose the folder in the folder list, or open a note in it.
2. Choose Note > Encrypt Folder…, then Encrypt.

Margin writes a file named `.encrypted` in the folder, then encrypts each note in it as Encrypt Note does, and says how many, such as "Encrypted 12 notes in Work." A note iCloud has not downloaded yet is encrypted when it opens.

Only `.md` notes are encrypted. A base, a `.markdown` file or another kind of file in the folder stays as it is, and the message names it, since Decrypt Note gives back a `.md` file.

From then on:

- A note you make in the folder, or save there from Chat, an import or Move Section to New Note…, is encrypted from its first byte.
- A note that Finder or another app puts in the folder is encrypted once its file has been still for 2 seconds, so a copy still being written is never encrypted half done. With the key locked, it is encrypted when you open it.
- A note that cannot be encrypted, such as `Plan.md` beside an existing `Plan.md.age`, opens as it is and says why. Rename one of them, and Margin encrypts it.
- Decrypt Note leaves a note in the folder encrypted, and AI across notes writes no new note there.

To stop encrypting new notes in a folder, delete its `.encrypted` file in Finder, where ⇧⌘. shows hidden files. The notes already in it stay encrypted until you decrypt each one.

## Open an encrypted note

Choose it in the list as you would any note. The first time in a session, Margin asks for Touch ID or your password. It keeps the key unlocked until you lock it, the Mac sleeps or locks its screen, or Margin quits, so the next encrypted note opens without asking.

If the key stays locked, or this Mac has no key, or the note was encrypted with another key, the note stays closed and Margin says which.

## Lock encrypted notes

Choose Note > Lock Encrypted Notes. Margin saves the open encrypted note, closes it, and forgets the key and every decrypted word it held. The next encrypted note you open asks for Touch ID or your password again. Margin does the same when the Mac sleeps or locks its screen.

## Use your key on another Mac

Each Mac makes its own key the first time it encrypts a note. To open the same notes on a second Mac, move the key there:

1. On the first Mac, choose Note > Export Encryption Key…, read the warning, choose Export…, and save the file. If the key is locked, Margin asks for Touch ID or your password first.
2. Move the file to the other Mac somewhere only you can open, such as a password manager or AirDrop.
3. On the other Mac, choose Note > Import Encryption Key… and choose the file.

The file is an age identity file, which the `age` tool reads as well: `age -d -i "Margin key.txt" Plan.md.age`. Anyone with it can read every note encrypted with that key, so delete the copy you moved once it is imported.

Import the key before the other Mac encrypts a note of its own, and it becomes that Mac's key, so both Macs encrypt new notes for the same key. If the other Mac already made a key, the imported one joins it. Notes encrypted for either key open there, and its new notes are encrypted for its own key, so the first Mac needs that key imported too before it opens them.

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

Some things that belong to the note stay outside its age file:

- Its attachments. A pasted image, a recording, and the original of a document you imported go into the attachments folder as they are, unencrypted.
- A code block you run. Margin writes the block to a temporary file for the run and deletes it when the run ends, or at its next launch if it quit during the run.

Export, Print and Copy as Markdown still write the open note's words, since you asked for them. Share offers its words and its age file. Export Notes Folder… keeps each encrypted note sealed. An HTML export leaves it out and says how many, and a Markdown export copies its age file as it is.

## When another app changes it

When the file changes on disk, such as from another Mac through iCloud Drive, Margin opens the new version with the key and shows it in place. When you have unsaved typing, the version on disk is kept beside it as `Plan (conflict 2026-11-22 0905).md.age`, still encrypted.

If the new version was encrypted with a key this Mac does not have, Margin says so and leaves your text in the editor. Your next save keeps that version as a conflict copy.

## Good to know

- Margin's hourly [backups](safety.md#backups), Time Machine and any sync service keep the copies they made before you encrypted the note. Encrypting a note does not reach into them.
- The key stays on this Mac until you export it. iCloud Keychain does not sync the login keychain.

## See also

- [How Margin keeps your notes safe](safety.md)
- [Manage notes](manage-notes.md)
- [Privacy](privacy.md)
