---
title: Themes and writing comfort
section: Writing
order: 11
summary: Pick a theme, set type and spacing, use Focus Mode and typewriter scrolling, and write right-to-left text.
---

# Themes and writing comfort

Margin follows the system's light or dark appearance. You can change its colors with a theme, set the type and spacing, and dim everything but the paragraph you are writing.

## Choose a theme

1. Press ⌘, to open [Settings](settings.md#editor).
2. Under Editor, choose a Theme: Standard or Sepia.

Standard uses the system's own colors. Sepia sets the editor and the [preview](preview.md) on warm paper in light appearance and on warm dark brown in dark appearance. Both meet the WCAG 2.2 AA contrast ratio. Your highlight color still marks selected text.

A theme changes only the screen. [Exports, printing and Copy as HTML](export.md) stay black on white.

## Make your own theme

1. In your [notes folder](notes-folder.md#files-margin-keeps-in-the-margin-folder), put a CSS file in `.margin/themes/`, such as `.margin/themes/Harbour.css`.
2. Open Settings and choose Harbour under Theme. Your themes follow Standard and Sepia in the list.

Margin applies a theme as you save its file, so you can keep the file open in another editor and watch the change. A theme can set Margin's own color tokens, such as `--surface`, the color behind the editor and the preview, and anything else CSS can style.

- A theme file can be up to 1 MB.
- Margin passes over files whose names start with a dot, and files in folders inside `.margin/themes/`.
- A theme cannot load other style sheets with `@import` or use web fonts. It loads images from the web only while [Load remote images](images.md#show-images-from-the-web) is on.

## Set the font, size and spacing

Open Settings to change the editor's font, System, Monospaced or Serif, and these:

| Setting | Choices | At first |
| --- | --- | --- |
| Size | The text size in points | 15 |
| Line height | 1.2 to 2.0, in steps of 0.1 | 1.6 |
| Paragraph spacing | 0 to 1.5 text sizes, in steps of 0.25 | 0 |
| Maximum line width | Off, or 40 to 200 characters | Off, then 72 when you turn it on |
| Show line numbers | On or off | Off |

Paragraph spacing adds room between blocks and leaves the lines inside a paragraph, list, table or code block at their usual pitch. The preview uses the same spacing, a little tighter. Exports and print keep their own spacing.

Press ⌘+, ⌘- or ⌘0 to change the text size without opening Settings. See [Write and edit](editor.md#change-the-text-size).

## Focus on one paragraph

Press ⌘D to turn on Focus Mode. Margin dims every line outside the block the caret is in to 40 percent, and hides the footer, the note list and the [folder column](manage-notes.md#show-the-folder-column). The lit block is the caret's paragraph, heading, code block, table or list item. Select text across blocks to light all of them.

Press ⌘\ to bring the list back while you work. Press ⌘D again to leave Focus Mode. The list returns if it was showing when you started.

## Keep the caret in the middle

Press ⌥⌘T to turn on typewriter scrolling. As you type, delete, undo or use the arrow keys, Margin scrolls so the caret's line stays in the middle of the editor. A click or a drag scrolls nothing, so the text holds still under the pointer.

Focus Mode and typewriter scrolling each have a switch in Settings. Margin remembers both the next time it opens.

## Use Increase Contrast

Turn on Increase Contrast in System Settings, under Accessibility and then Display. Margin darkens its quiet colors so dimmed marks, bullets, checkbox edges, keycaps, [calculation answers](calc.md) and thin lines reach a contrast ratio of 4.5 to 1. A theme keeps the colors it sets.

## Write text that runs right to left

Margin runs each line in the direction of its first letter. A Hebrew or Arabic line runs right to left beside an English one, and the arrow keys move by where the letters sit. A right-to-left heading puts its marks in the right margin, and a right-to-left quote draws its bar on the right.

The preview, exports, print, Copy as HTML and slides do the same for each heading, paragraph, list, quote and table. A list or table takes the direction of its first letter, and its items and cells follow it. Code, rules, pictures and blocks with no letters keep the page's direction.

## Set a text direction

To set one direction for every line:

1. Open Settings.
2. Under Editor, choose Text direction: Automatic, Left to right or Right to left.

To set it for one note, add a `dir` property to its front matter with `auto`, `ltr` or `rtl`:

```yaml
---
dir: rtl
---
```

With a fixed direction, every line takes it, so a line that starts with a number or a Latin name in a right-to-left note stays right to left. Automatic reads each line on its own, as described above.

## See also

- [Write and edit](editor.md), for text size, spell check and input methods
- [Export, print and share](export.md), to set the look of PDFs and HTML with an export template
- [Open and close Margin's window](panel.md), to fill the screen with the window
