# Calculation engine spike

Throwaway. It answers M14.2's question: a hand-written parser on a pinned decimal library, or mathjs? It measures three options over the first 120 rows of `web/src/calc/fixtures.ts`, by rows passed, bundle size and the time to evaluate a 500-line note. `evaluate.ts`, `lexer.ts`, `line.ts`, `num.ts` and `format.ts` seed `web/src/calc/`.

Run `node spikes/calc/check.ts` to list the rows the BigInt option fails. To compare, install `mathjs@15.2.0` and `decimal.js@10.6.0` with `--ignore-scripts` into a folder outside this repository, then run `node spikes/calc/compare.ts <that folder>`.

## Result

The hand-written parser on a BigInt decimal wins, so M14.3 to M14.11 build on it and Margin gains no dependency.

| Over the first 120 rows | Hand-written, BigInt decimal | Hand-written, decimal.js 10.6.0 | mathjs 15.2.0 behind a rewrite |
| --- | --- | --- | --- |
| Rows passed | 118 | 118 | 117 |
| Bundle, minified | 17.6 KB | 48.3 KB | 736.2 KB |
| Bundle, gzip | 6.6 KB | 18.8 KB | 197.8 KB |
| 500-line note, median of 40 runs | 2.65 and 2.60 ms | 3.13 and 3.49 ms | 12.90 and 16.91 ms |
| 500-line note, p95 of 40 runs | 3.18 and 3.22 ms | 3.75 and 5.49 ms | 16.98 and 20.95 ms |
| New dependency | None | decimal.js, which needs the owner's yes under AGENTS.md's install rule | mathjs and its 9 packages, 19 MB installed |

Two runs each, in Node 24 at a load average of 9 to 10. The bundle sizes count each option's own code, the shared formatter and the library, built minified by the rolldown in `web/`. The mathjs option keeps one mathjs instance across runs, so its time is evaluation alone.

The two hand-written options fail the same two rows, `June 12 + 3 weeks` and `7:45am - 4:20pm`, since the spike reads no dates or clock times. M14.9 builds those. decimal.js gives the same answers as the BigInt decimal at three times the size, because every row's arithmetic fits in 40 digits and the functions that need more than + − × ÷ run in float64 in both.

mathjs fails the same two rows and one more: it answers the proportion `5 km is to 500m as 5 cm is to what` in centimeters, 0.5 cm, where Soulver steps down to 5 mm. It gets there with 242 lines of rewrite around it, where the hand-written evaluator, lexer, line passes and decimal take 829, so mathjs saves code but not the phrase work. mathjs has no type for money or percent, so the rewrite carries both beside the expression and tracks which variables hold them, since a variable that holds 10% otherwise subtracts as 0.1. It reads `40/day` as a frequency in µHz until the rewrite asks for the number in the units the line wrote. The first run of this option passed 107 rows, and the 10 it gained came from fixing my rewrite, such as an underscore left between hex letters and no fallback to the last valid expression, not from mathjs.

## What the spike taught

- **Sentence forms are literal words with slots.** One matcher reads the 17 percentage, proportion and power sentences on Soulver's pages, such as `$ is $ % off what`, by trying each slot's split. The mathjs option needed one regular expression per form.
- **Prose words drop before parsing, and leftover words after a whole expression are prose too.** That gives `I spent $128 + $45 on clothes` its $173.00 and `$19 for breakfast + $22 for the uber` its $41.00, where `on` and `the` are words the grammar knows but cannot use there.
- **The last valid expression is the longest tail that parses.** Dropping leading tokens until the rest parses gives `Boing "747" is $386.8M` its $386.8M.
- **A `%` after a space converts, a `%` against a number is a percent.** `20/200 %` answers 10%, and `10%` stays a percent literal.
- **That fallback answers lines it should not.** `June 12 + 3 weeks` drops `June` as prose and answers 15 weeks. M14.9 must read dates before the prose filter, and the filter must never drop a month or weekday name.
- **Notation follows a rule no page states.** Soulver shows 1,002,000 in full but 300k, 3.3M and 3.406G. The spike abbreviates from 10⁹, from 10⁵ when the value has two significant digits or fewer, and whenever the line wrote a scale such as `$386.8M`. That fits every published row, and M14.10 must test it against more.
- **Square roots, roots and logarithms in float64 match every published digit**, rounded to 10 places, as `root 5 of 100` gives 2.5118864315. Addition, subtraction, multiplication, division and rounding stay decimal, so `0.1 + 0.2` answers 0.3.
- **A pixel as a float factor is not exact.** `1 inch in px` comes out 95.999… and rounds to 96 only at 10 places. M14.8 should hold each factor as a ratio.
- **A full evaluation is close to the keystroke budget.** 3.2 ms p95 in Node for 500 lines against M14.17's 4 ms p95 in WebKit. The evaluator must start again from the scope that holds the changed line, as PLAN says, and the sentence matcher should skip forms whose literal words the line lacks.
