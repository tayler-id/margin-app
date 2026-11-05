# Reveal rule spike (M12b.3)

Throwaway. It answers one question for hidden Markdown marks: do they come back for the caret's whole line, or only for the span the caret touches? `run.sh` builds the page and measures both rules on `tools/shot-notes/Showcase.md` in headless WebKit, so nothing reaches the screen. The switcher at the top right of the page, or `?mode=span`, changes the rule. `results.json` holds every click.

The spike hides heading, emphasis, strikethrough, inline code and link marks. It leaves highlights, wikilinks and the rest showing, since M12b.4 builds those.

## Result

The pick is line reveal.

| 40 clicks on letters in emphasis, links and headings | Line | Span |
| --- | --- | --- |
| Median caret error, characters | 0 | 0 |
| Largest caret error, characters | 0 | 0 |
| Median sideways shift of the clicked text, px | 5 | 5 |
| Upper quartile of that shift, px | 50 | 9 |
| Largest shift with no change of row, px | 397 | 14 |
| Clicks that added a row, px down | 3 at 24 | 3 at 24 |
| Clicks leaving the pointer 3 or more characters off | 16 | 2 |
| Clicks leaving the pointer 10 or more characters off | 7 | 0 |

| → across Showcase's heaviest line, 235 steps | Line | Span |
| --- | --- | --- |
| Steps that reflowed the line | 0 | 10 |
| Largest shift of the line's end, px | 0 | 166 |
| Largest caret move in one step, px | 13 | 157 |

## How the pick was made

M12b.3's rule was the smaller median caret error, then line reveal on a tie because it is simpler. The medians tie at 0, so the rule picks line.

That tie says less than it looks. CodeMirror places the caret on mouse down, before any mark shows, so caret error reads 0 under either rule. A planted 30 px offset on every click read median 4 and largest 28, so the measure itself works. The rules also differ, on 16 of the 40 clicks.

The click table favors span, and "simpler" turned out to be one comparison in `shown()`, so the tie-break alone was weak. The keyboard table then favors line. A caret walking a line under span reveal reflows it at each span and can jump 157 px on one key press. A click enters a line once, and the arrows and typing that follow run many times, so line reveal's cost is the one to pay.

Showcase's paragraph puts every inline mark on one line, so both tails are worse here than in a usual note.

## What M12b.4 has to do about it

A pointer left 10 characters off matters for the next click, not this one. Under line reveal a double-click or a drag on a hidden line would act on text that moved between its two events. M12b.4 holds the reveal until the mouse is up and the double-click window has passed, and tests a double-click on a word after a link.

## Screenshots

`reveal-line.png` and `reveal-span.png` show the caret in `*italic*` on the same line. Line reveal opens every mark and adds a row. Span reveal opens only `*italic*`.
