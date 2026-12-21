---
title: Review SQL
section: SQL and databases
order: 2
summary: Find missing keys, unindexed foreign keys, risky queries and slow plans in a note's SQL, and fix them.
---

# Review SQL

Review reads the [SQL in a note](schema-blocks.md) the way a careful reviewer would, and lists what it would raise: a table with no key, a foreign key with no index, an `UPDATE` with no `WHERE`. Each finding says why it matters, and many come with a fix you can apply in one step.

## Open the Review list

Press ⇧⌘P, type `review sql` and choose Review SQL. A list opens above the editor, grouped as Keys, Indexes, Deletes, Types, Names, Queries and Plans.

Each row starts with its severity, as a glyph and a word: × Error, ! Warning or i Note. Under the title is the kind of evidence behind it:

| Evidence | Means |
| --- | --- |
| Structural | Read from the schema itself |
| Inferred | Read from how a query uses the schema |
| Observed | Read from a real query plan or a database |
| Needs context | The note does not say enough to decide |

Choose a row and press Return to select the finding's text in the note. The list updates as you edit, so a finding goes away when you settle it. Press Esc to close the list. A note with nothing to raise says "Review found nothing to raise in this note."

## What Review checks in a schema

- A table with no primary key.
- A unique constraint or index on a column that can be null.
- In PostgreSQL, a foreign key that no index starts with.
- An `ON DELETE CASCADE` that reaches more than two tables down.
- Columns with one name and different kinds of type in different tables.
- A constraint or index name that breaks the naming in `.margin/schema.json`.

## What Review checks in queries

Review also reads the queries a note keeps beside its schema:

- An `UPDATE` or `DELETE` with no `WHERE`.
- A comparison written `= NULL` or `<> NULL`, which finds no rows.
- `NOT IN` over a subquery whose column can be null.
- `LIMIT`, `OFFSET` or `FETCH` with no `ORDER BY`.
- `SELECT *`.
- A column a `WHERE` or `ON` filters on that no index starts with.

When a query reads a table the note does not define, Review says it cannot decide from the note, and guesses nothing.

## Review SQL inside code

Review also reads SQL written as a string in a TypeScript, JavaScript, Python, Go or Ruby code block, such as:

````markdown
```python
cursor.execute("DELETE FROM sessions")
```
````

A string counts as SQL when it starts with `SELECT`, `INSERT INTO`, `UPDATE ... SET`, `DELETE FROM`, `WITH ... AS (` or `MERGE INTO`, written all in capitals or all in lower case, so a sentence such as "Select a file from the list" stays a sentence. Template strings, f-strings and Ruby heredocs count too. An interpolation such as `${id}` or `{uid}` reads as a value, and an escape such as `\n` reads as the character it stands for. A string whose table name is interpolated, such as `FROM {table}`, is left alone, since Review cannot name the table.

Return on a finding selects the SQL inside the string. A finding in a code string, or in a Prisma, Rails, Django or SQLAlchemy model, has no Apply Fix, Dismiss or Propose Fix, since each would write SQL into a block that is not SQL. Margin loads the reader for a language the first time Review meets a block in it, and nothing reaches the network.

## Review a pasted query plan

Run `EXPLAIN (FORMAT JSON)` in PostgreSQL and paste its output into a ` ```json ` block in the note. Review finds:

- A step whose real number of rows is ten times its planned number or more, either way.
- A sequential scan with a filter, and how many rows it read to keep how many.
- A sort that spilled to disk, and how much it wrote.

A plan without `ANALYZE` holds only what was planned, so only the scan rule can speak about it.

## Tell Review how big tables get

A missing index matters more on a big table. Add the rows you expect to the note's [front matter](properties-and-bases.md#edit-a-notes-properties):

```yaml
---
workload:
  orders: 2000000
---
```

Above 100,000 rows, a missing index on a foreign key or a filtered column becomes a Warning instead of a Note, and its title ends with the number, such as "and this note expects 2,000,000 rows in orders".

## See why a finding matters

Under the list, the chosen row's actions show as buttons with their keys.

- Explain, ⌥↩, opens the rule's explanation and an example under the row.
- Copy Check, ⇧⌘C, copies a PostgreSQL query that returns a row when the finding holds in a real database. It shows only for findings that have one.

## Apply a fix

Five kinds of finding come with a fix: a foreign key's missing index, a filtered column's missing index, a name that breaks the naming convention, `= NULL`, and a `SELECT *` over one table the note defines. The chosen row shows the lines before and after the fix.

Press ⌘↩, or click Apply Fix, to make the change in one step of undo. The list stays open on the findings that are left.

## Dismiss a finding

When a finding is fine where it is:

1. Choose it and press ⌘D, or click Dismiss.
2. Type why it is fine, and press Return.

Margin writes a comment above the statement, such as `-- margin-review: ignore <rule> [<title>] <reason>`. Because the reason lives in the note, the finding stays dismissed on any Mac. The list's last line counts dismissed findings. Delete the comment, or press ⌘Z, to bring the finding back. A finding in a pasted plan cannot be dismissed, since JSON has no comments.

## Ask a model about a finding

With [AI on](ai.md#turn-on-ai), Review can ask a model too.

- Explain also asks the model about the finding and shows its answer under the rule's own, marked AI. Margin keeps the answer until you edit the note.
- Propose Fix, ⇧⌘↩, closes the list and runs a proposal over the finding's statement, which you accept or reject like any AI change. With Claude, Margin always asks first, however short the statement is.

A statement that holds a protected passage is never sent.

## Read sizes and plans from a database

If the note names a [database connection](databases.md#name-a-connection-in-a-note), Review can read facts from it. Nothing is read until you run one of these commands.

- Read Table Sizes, in the [palette](window-tour.md#the-command-palette) or as Read Sizes, ⌥⌘S, under a finding that depends on size, asks the database how many rows each table holds. Those numbers take the place of the note's `workload:`, and the list's last line names where they came from.
- Run Plan asks PostgreSQL for the plan of the statement at the caret, without running it, and adds the plan's findings to Review.
- Run Plan with ANALYZE runs the statement to measure it, so a statement that writes asks first, the same as Run.

The plan never goes into the note. While a read waits, a notice says so. Press Esc to stop it.

## See also

- [SQL schema blocks](schema-blocks.md), to write the schema and set the naming convention Review checks
- [Database connections](databases.md), to connect the database Review reads sizes and plans from
- [Check a note](checks.md), for Margin's other checks of a note
