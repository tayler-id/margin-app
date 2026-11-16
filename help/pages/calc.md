---
title: Math in notes
section: Math in notes
order: 1
summary: Work out sums, percentages, units, dates and currencies in a note, with each answer beside its line.
---

# Math in notes

Write arithmetic in plain words and Margin shows the answer at the right of each line, the way Numi and Soulver do. Answers never go into the file, so the note stays plain Markdown.

## Start a calculation

Margin works out lines only inside a calculation, so a list item such as `1. Buy milk` or a date such as `2026-11-03` elsewhere in your notes stays as it is. Start one in either of these ways:

- Add a ` ```calc ` block. Type `/` and choose [Calc block](slash-menu.md#insert-a-block-from-the-slash-menu), or type the fence yourself. Margin works out every line in the block.
- Add `calc: true` to a note's [front matter](properties-and-bases.md#write-front-matter). Margin works out every line from the end of the front matter to the end of the note, except tables, HTML and other code blocks. In Margin 0.1.6 and later, Turn On Math for This Note in the palette (⇧⌘P) writes it for you, and Turn Off Math for This Note takes it out.

A ` ```math ` block is still [LaTeX math](preview.md#write-math), not a calculation.

## Write lines Margin can read

Margin finds the arithmetic in each line and passes over the words around it.

| Line | Answer |
| --- | --- |
| `$19 for breakfast + $22 for the uber` | $41.00 |
| `Rent: 1,850` | 1,850 |
| `- [ ] Rent 1,850` | 1,850 |
| `6 (3)` | 18 |

- Text before a colon and a space is a label.
- Everything after `//` is a comment.
- Margin skips text in double quotes.
- List markers, task boxes, quote marks, emphasis and link addresses come off first.
- A heading shows no answer, even when it holds numbers.
- A line with nothing Margin can read shows no answer and no error.

## Do arithmetic

Use symbols or words. `and` and `with` add, `without` subtracts, and `mul` and `times` multiply. `6 (3)` multiplies too.

- `2 ^ 3 ^ 2` is 512, since powers group from the right.
- `square root of 50000`, `sqrt 50000`, `sqrt(50000)` and `50000^0.5` are all 223.60679775, and `cube root of 27`, `cbrt 27` and `root 3 of 27` are 3. From Margin 0.1.6 the signs work too, `√50000` and `∛27`.
- `sqrt`, logarithms and trigonometry work in radians unless a value says `°` or `degrees`.
- `larger of 100 and 200` is 200.
- `random number between 1 and 10` draws a new whole number each time Margin reads the line.
- `0.1 + 0.2` is 0.3, since Margin counts in decimal.

Answers show up to 10 decimal places. A line Margin cannot work out, such as `1 / 0`, shows no answer.

## Work with percentages

| Line | Answer |
| --- | --- |
| `200 + 10%` | 220 |
| `10% of 200` | 20 |
| `10% off 200` | 180 |
| `30% + 0.4` | 70% |
| `20/200 %` | 10% |
| `20 is 10% of what` | 200 |
| `50 to 75 is what %` | 50% |
| `5% of what is $6` | $120.00 |
| `2/3 of 600` | 400 |
| `1/4 off $100` | $75.00 |
| `2/10 as fraction` | 1/5 |
| `0.534 to nearest 16th` | 9/16 |
| `20/5 as multiplier` | 4x |

`as %` makes a number a percent, and `as dec` makes a percent a number again.

## Use variables and earlier lines

- `name = value` sets a variable. A name can be several words, and works on the lines below it.
- `+=` and `-=` change a variable.
- `prev` is the answer on the line above. A line that starts with an operator, such as `* 2`, carries on from it.
- A `---` line clears your variables.

Variables carry on through every calculation in a note, top to bottom. Type two letters of a variable's name to have Margin offer it.

## Add up totals

Write `sum` or `total` to add the answers above it, `average` or `avg` to average them, or `subtotal` to add them as a subtotal. Each stops at the nearest blank line, heading, `---` line or earlier total.

While the caret is in a calculation, the [footer](window-tour.md#the-footer) shows its Total. Select lines to total only those, under Selection. Click the footer total to copy it. Answers that do not add, such as 5 km and 3 kg, show no total.

## Convert units

Use `in`, `into`, `as` or `to` to convert.

| Line | Answer |
| --- | --- |
| `1km + 1,000m` | 2 km |
| `1 meter 20 cm` | 120 cm |
| `5 km in 25 min` | 05:00/km |
| `time to upload 3GB at 10 MB/s` | The time, in the largest whole unit |
| `12h 30m in degrees` | An angle, at 15° an hour |

- Data sizes count 1,000 for `kB` and 1,024 for `KiB`, with `b` for bits and `B` for bytes.
- Temperatures read `°C`, `C`, `celsius`, the same for Fahrenheit, and `K` or `kelvin`.
- `em` is 16 px and `ppi` is 96 until a line sets them. `at 326 ppi` sets the density for its own line.
- `cast` changes a unit without converting.
- A fraction before a unit is that much of the unit, as in a recipe. `1 1/2 pounds` is 1.5 lb, and from Margin 0.1.6 `1/3 cup` is 0.33 cup and `1 1/3 cups in ml` is 315.45 ml. After a currency it stays a price, so `$10/2 kg` is $5.00/kg.

When two amounts of one kind add, the larger unit wins. A plain number takes the other amount's unit.

## Work with dates and times

| Line | Answer |
| --- | --- |
| `today + 3 weeks` | The date three weeks from today |
| `days between 3 March and 30 May` | The days between them |
| `January 31 2020 + 1 month` | 29 February 2020 |
| `6pm Sydney in Chicago` | The time in Chicago |
| `time in Tokyo` | Tokyo's time now |

- A date without a year is this year's, unless that is more than nine months ago.
- A date in digits needs a four-digit year, and reads in your region's order.
- A clock time needs am or pm. A city counts as a time zone only beside a time, so `flight to Paris $500` is $500.00.
- One date minus another gives the span between them in years, months, weeks and days.

## Use rates

A rate is an amount per unit, such as `3 hours / day`, `$99 per week` or `$24 a day`.

| Line | Answer |
| --- | --- |
| `$50/week × 12 weeks` | $600.00 |
| `$24 a day for a year` | $8,765.82 |
| `30 hours at $30/hour` | $900.00 |
| `$500 at $20/hour` | 25 hours |

Write `as / month`, `in €/month` or `is what per year` to restate a rate. In time arithmetic a year is 365.2425 days and a month is a twelfth of one.

## Convert currencies

Write money with a sign such as `$`, `€`, `US$` or `C$`, a code after the amount such as `50 CHF`, a common code before it such as `EUR 50`, or a name such as `dollars` or `yen`.

Margin finds a rate for a conversion in this order:

1. A rate on the line itself, such as `50 EUR in USD at 1.05 USD/EUR`.
2. A rate line above it in the note or the definitions note, such as `EUR = 1.09 USD`.
3. A currency both have a rate to.
4. The European Central Bank's reference rates for about 30 currencies, bundled with Margin on the day it was built.

Point at an answer converted with the bundled rates to see their date. A sum of two currencies converts into the first. Without a rate, the line reads, for example, "no EUR rate". Margin [never fetches rates](privacy.md#when-margin-goes-online) from the internet.

## Format numbers

Margin uses your Mac's region for decimal points, thousands separators and clock times, and reads your lines the same way. `1_000_000`, `1e3` and `5 300` all read as numbers.

Add a format to any line, such as `in hex`, `in binary`, `as base 8`, `in sci`, `to 2 dp`, `to 5 digits`, `to nearest 10`, `rounded down` or `rounded up to nearest 5`. Large answers show as `1.7M`. Money rounds to its currency's places, so yen show none.

To set defaults, open [Settings](settings.md#math) and find Math. Turn large answers as 1.5M on or off, and choose decimal places from 0 to 10 or automatic.

## Copy answers

- Click an answer to copy it. It reads Copied for a second.
- Press ⌥⇧⌘C to copy the answer on the caret's line, as shown.
- Choose Copy Unformatted Answer in the palette to copy the number without separators, units or notation.
- Choose Copy with Answers to copy the selected lines, or the whole calculation, as `expression | answer` lines lined up on the bar.
- Choose Insert Answer to add the answer to the caret's line as a comment, such as ` // 1,850`. The `//` keeps it out of later sums.

A long answer ends in an ellipsis. Point at it to see all of it.

## Define your own units and values

Pick one note to hold the values and units you use everywhere:

1. Open Settings and find Math.
2. Choose a definitions note.

Its variables, units and rates apply in every calculation in that notes folder, below each note's own. A unit is written in terms of one Margin knows, such as `1 watermelon = 20 lb`, and its plural works too, so `40 lb in watermelons` is 2 watermelons. If you [rename](manage-notes.md#rename-a-note) the definitions note in Margin, the choice follows it.

## See answers in the preview and exports

The preview shows a ` ```calc ` block with its answers in a second column, and each answer of a `calc: true` note at the right of its line. [Printing, HTML and PDF exports](export.md), Copy as HTML and Share carry the answers. Export as plain text writes `expression | answer` lines.

## What Margin leaves out

Margin does not do math that needs the internet, such as weather, stocks or live crypto rates. It has no numbered line references, since a plain file has nowhere to keep them when lines move, and no scripting. For custom units and values, use the definitions note.

## See also

- [Read the preview](preview.md), for LaTeX math, which draws formulas and works nothing out
- [Export, print and share](export.md), to print or export a note with its answers
- [Settings](settings.md), for the Math settings and the definitions note
