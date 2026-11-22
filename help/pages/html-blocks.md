---
title: HTML blocks
section: Writing
order: 13
summary: Draw a block of HTML as the page it makes, its styles and scripts included, walled off from your notes and the network.
---

# HTML blocks

An HTML block is a fenced block whose info string is `{=html}`, the raw HTML block that Pandoc and Quarto read. Margin draws it as the page its HTML makes, in the editor and the [preview](preview.md), with its styles and scripts running. A fence named `html` stays [code](code-blocks.md), so HTML you keep as a sample is shown and never run.

````markdown
```{=html}
<style>.card { padding: 12px; border-radius: 8px; background: #f2f2f2; }</style>
<div class="card">Visits <button id="count">Count</button> <span id="n">0</span></div>
<script>
  const n = document.getElementById("n");
  document.getElementById("count").onclick = () => (n.textContent = String(Number(n.textContent) + 1));
</script>
```
````

## Add an HTML block

Do one of these:

- Type `/` at the start of a line and choose HTML block in the [slash menu](slash-menu.md#insert-a-block-from-the-slash-menu).
- Choose Insert HTML Block in the command palette, ⇧⌘P.
- Type ` ```{=html} ` on a line of its own, then the HTML, then a line of three backticks.

## What a block can do

- Its scripts run and its styles apply to it alone, so its buttons, forms and timers work in the editor and the preview.
- It takes the preview's type and colors, light or dark, unless its CSS styles `body`, `html` or `:root`, which gives it a look of its own.
- It grows to the height of what it draws, up to 4,000 pixels, and scrolls past that.
- A link you click in it opens as a link in the preview does, and a `#` link scrolls inside the block.

## What a block cannot reach

Each block runs in a frame of its own, sandboxed so that it shares no origin with Margin's page. So a block cannot:

- read or change the note it sits in, your other notes, or Margin's page;
- reach Margin itself, its settings or its files;
- keep anything in storage;
- load anything from the network. A library from a CDN or a web font is left out, and the block shows without it. Put a script inline, and an image in as a `data:` URL;
- open a link unless you click it.

## Edit a block

With [Markdown marks hidden](editor.md#hide-markdown-marks), a block's lines hide while the caret is outside them, and you see only what it draws. To change it, click `</>` above its top right, which puts the caret on the first line of its HTML. With marks shown, the HTML stays above what it draws. When you stop typing, the block draws again.

## Export a note with HTML blocks

- [Export as HTML](export.md#export-a-note) keeps each block running in the exported file, in any browser, and it still loads nothing from the network.
- PDF, print, Copy as HTML (⌥⌘C) and Share keep each block's markup without its scripts or styles, as they keep raw HTML, since they run no scripts.
- Plain text keeps the block's words.

## See also

- [Code blocks](code-blocks.md), for HTML you keep as a sample
- [Preview](preview.md)
- [Export](export.md)
- [Slash menu](slash-menu.md)
