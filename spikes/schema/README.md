# Schema parser spike

Throwaway. `lexer.ts` and `parse.ts` seeded `web/src/schema/`, and the fixtures moved to `web/src/schema/fixtures/`. It answers M20.1's question: a hand-written tokenizer and recursive descent parser, or a pure JavaScript SQL parser?

Run `node spikes/schema/check.ts` to check each fixture against the statement counts in its first line. To compare, install `pgsql-ast-parser@12.0.2` with `--ignore-scripts` into a temp folder outside this repository, then run `node spikes/schema/compare.ts <that folder>`.

## Result

The hand-written parser wins on every measure, so M20.3 builds on it and Margin gains no dependency.

| Check, over 32 fixtures and 72 statements | Hand-written | pgsql-ast-parser 12.0.2 |
| --- | --- | --- |
| Whole fixture files parsed | 32 of 32 | 13 of 32 |
| Statements read, of the 51 in the subset | 51 | 35, and only when my splitter hands it one at a time |
| Spans on columns, column names, column types and constraints | 202 of 202 | 117 of 117 on the tables it read |
| Unknown text kept | Every statement keeps its bytes, with a reason | One statement it cannot read throws for the whole input |
| Bundle, minified | 13.9 KB | 350.6 KB |
| Bundle, gzip | 4.2 KB | 46.8 KB |
| Parse a 300-table note, 119 KB, median of three runs of 40 | 3.1 ms median, 5.3 ms p95 | 124 ms median, 155 ms p95 |

M20.6's budget is 8 ms p95 for parsing and checking. The AST parser misses that by about twenty times, and it could only be used behind the hand-written splitter anyway.

## Why not the others

- **sql-parser-cst** keeps every byte, which fits best, but it is GPL-2.0-or-later and 7 MB unpacked, so I did not install it.
- **PostgreSQL's own parser** is WebAssembly, which the page's CSP refuses (D19).

## What the spike taught

- **Split on every top-level semicolon, whatever the paren depth.** A semicolon never sits inside parens outside a string, so one missing `)` costs one statement, not the rest of the block. Fixture 30 holds that.
- **A string that never closes takes the rest of the source with it.** Fixture 32 reads one table, then one unknown statement. Nothing can do better, and the reason says why.
- **A fallback loop must always move.** A column clause Margin does not read first looped forever on `GENERATED`, because the word that stops `until` was the word it started on. It ran out of heap. M20.3 needs a test with each `constraintStart` word in a position no branch handles.
- **Commas inside `ARRAY[...]` belong to the default.** `until` has to skip brackets as well as parens.
- **`pgsql-ast-parser` refuses real PostgreSQL.** It failed on `NULLS NOT DISTINCT`, `INCLUDE`, `PARTITION BY`, `EXCLUDE`, `MATCH FULL`, `DEFERRABLE`, `E''` strings and dollar quotes in `COMMENT ON`.
