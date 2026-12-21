---
title: Showcase
---

# Showcase

A paragraph with **bold**, *italic*, `inline code`, a [link](https://example.com), ==a highlight==, ~~struck~~ and ~single~ strikethrough, ++inserted++ text, E = mc^2^, :tada: and #writing. See [[Groceries]] or [[Ideas|the idea list]].

- [x] Draft the outline
- [ ] Check every extension
  - [ ] Nested task

> [!TIP]
> A GitHub alert reads by its glyph and word.

```swift
let total = notes.reduce(0) { $0 + $1.size }
```

[Monthly totals]
| Month | Notes | Words |
|-------|------:|------:|
| October | 42 | 18,400 |
| Both halves ||  36,100 |

Euler: $e^{i\pi} + 1 = 0$, and on its own line:

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

[TOC]

## Callouts and admonitions

> [!warning] Mind the step
> An Obsidian callout with its own title.

!!! note "Admonition"
    MkDocs style, indented four spaces.

> A plain quote, set in the secondary label color.

## Diagrams

```mermaid
graph LR
  Idea --> Draft --> Note
```

## Reference

Term
: A definition list entry.

The HTML spec[^spec] is long. Raw HTML works too: <kbd>⌘</kbd> <kbd>P</kbd>.

<details>
<summary>Folded section</summary>

Hidden until opened.

</details>

{++Added++} {--removed--} {~~old~>new~~} {==noted==}{>>a comment<<} %%a hidden comment%%

Bare link: https://commonmark.org

### Custom id {#custom-anchor}

---

*[HTML]: Hyper Text Markup Language
[^spec]: The footnote sits at the end of the note.
