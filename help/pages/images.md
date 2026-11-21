---
title: Images and attachments
section: Writing
order: 5
summary: Add images by pasting, dropping or choosing a file, write alt text and captions, and recover missing files.
---

# Images and attachments

Margin stores images as files in your notes folder and links to them from the note, so any Markdown app can show them. It shows each image in the editor and the preview.

## Add an image

Paste an image, or drag one into a note. Margin saves it in the [attachments folder](notes-folder.md#set-the-attachments-folder) under a name made from the date and time, such as `2026-11-14 09.30.12.png`, and puts a link to it at the caret. The link is relative to the note's folder.

Margin takes PNG, JPEG, GIF, WebP, HEIC and TIFF images up to 20 MB. When the clipboard holds an image and text, the image wins.

## Insert an image without dragging

1. Put the caret where the image should go.
2. Press ⇧⌘P and choose Insert Image….
3. Choose an image file.

Margin copies the image into the attachments folder, as it does for a paste, and puts the link at the caret.

## See images in the editor

A line that holds an image, `![alt](path)` or `![[image.png]]`, shows the image under the line, up to 320 pixels tall. With [Markdown marks hidden](editor.md#hide-markdown-marks), the syntax hides when the caret is elsewhere, so the image stands alone.

An image that does not load shows "Image not found" and its path. If you copy the file in later, the image appears the next time its line redraws.

## Add alt text and a caption

Alt text describes an image for a reader who cannot see it. A caption shows under the image.

1. Put the caret on the image.
2. Press ⇧⌘P and choose Alt text and caption….
3. Type the alt text, then the caption.
4. Click Save or press Return. Press Esc or click Cancel to leave the image as it was.

Margin writes the caption as the image's Markdown title, `![alt](path "caption")`. The editor shows it under the image. The preview and every export show the image as a figure with the caption under it. Clear the caption field to remove the caption.

If the caret is not on an image with a path, Margin says "Put the caret on an image that has a path."

To number figures, such as "Figure 1", see [Read the preview](preview.md#number-figures-equations-and-tables).

## Describe an image with Claude

With Claude chosen in Settings, AI, Claude can write an image's alt text and caption.

1. Put the caret on the image.
2. Press ⌘J and choose Describe Image.
3. The Alt text and caption sheet opens with a bar that names the image, its size and what it should cost. Click Send or press ⌘↩ to send the image to Claude.
4. Claude's alt text and caption fill the fields. Change them as you like, then click Save, or click Cancel to leave the image as it was.

Nothing leaves your Mac before you click Send. The on-device model reads no images, so with it chosen Margin says "Describe Image needs Claude." Margin sends PNG, JPEG, GIF and WebP images from your notes folder, up to 7.5 MB and 8000 pixels a side. A note with `ai: false`, or in a folder `.margin/ai.json` keeps out of AI, sends nothing. Each run goes in the [AI log](ai.md#check-the-ai-log) with its counts and no words.

## Read the text in an image or a scanned PDF

Recognize Text reads the words in an image, or in each page of a PDF your note links, on your Mac. Nothing leaves it, and it needs no AI setting.

1. Put the caret on an image, or on a line that links a PDF.
2. Press ⇧⌘P and choose Recognize Text.

The text lands below that line as a proposal, so you accept or reject it before the note changes. Paragraphs come in as paragraphs, a list as a list and a table as a Markdown table. A title comes in bold. A PDF page that holds its own text is read as it is, and a scanned page is read from its image, each page under its number. Margin reads the first 50 pages of a long PDF.

It reads images and PDFs in your notes folder, and says so when a file is missing or still downloading from iCloud.

## Transcribe a recording

Transcribe Audio… turns a recording into text on your Mac. Nothing leaves it, and it needs no AI setting.

1. Put the caret where the recording should go.
2. Choose Note > Transcribe Audio…, or press ⇧⌘P and choose it.
3. Pick an M4A, MP3, WAV, AIFF or CAF file, and the language it is spoken in. Your Mac's language comes chosen.
4. Click Transcribe.

Margin copies the recording into the attachments folder, named for the date and time as a pasted image is, and links it on a line of its own as `![Recording](attachments/…)`. The preview plays it. The transcript lands below the link as a proposal, so you accept or reject it before the note changes. A pause of two seconds or more starts a new paragraph, and each paragraph starts with its time, such as `[01:15]`. English writes numbers as digits, such as 40 for forty.

The first time you transcribe a language, macOS downloads its speech model, and Margin shows how far the download has come. Margin labels no speakers.

To record a meeting or a thought, choose Note > Record Audio. The first time, macOS asks whether Margin may use the microphone. While Margin records, the bar over the note shows a red dot, the time so far and Stop. Click Stop, or choose Record Audio again, and the recording is linked and transcribed as above, in your Mac's language. If you said no to the microphone, turn Margin on in System Settings, Privacy & Security, Microphone.

## Show images from the web

Margin shows images from web addresses in the editor and the preview while Load remote images is on in [Settings](settings.md#editor), which it is at first. Turn it off, and Margin [loads no image from the web](privacy.md#when-margin-goes-online), in the editor, the preview or an export.

## Restore a missing attachment

Margin never deletes an attachment itself, but a file can go missing through Finder, a sync service or another app. If a backup still holds it, you can get it back.

1. Press ⇧⌘P and choose [Note Health](links.md#fix-broken-links).
2. A missing image or file that a backup holds shows a Restore button. Its tooltip names the backup, such as "From the backup of Today 10:30".
3. Click Restore.

Margin puts the file back at its old path without overwriting anything, and says, for example, "Restored attachments/pier.png". The image shows again in the editor and the preview. See [How Margin keeps your notes safe](safety.md#backups).

## Export a note with its images

To send a note somewhere else with its pictures, export it as Markdown. Margin copies each image into an `attachments/` folder beside the note. See [Export, print and share](export.md#export-a-note).

## See also

- [Check a note](checks.md), to find every image that has no alt text
- [Edit Without Marks](edit-without-marks.md), to work with an image line as one block
- [Export, print and share](export.md), to export a note with its images bundled
