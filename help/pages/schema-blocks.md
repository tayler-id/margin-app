---
title: SQL schema blocks
section: SQL and databases
order: 1
summary: Write a database schema in sql blocks with completion, checks, snippets, diagrams and copies for other databases.
---

# SQL schema blocks

A note's ` ```sql ` blocks are its schema. Margin reads the tables, columns, keys and indexes they define, checks them as you type, completes names and types, and draws a diagram in the [preview](preview.md). The `.md` file stays the source, and Margin never drops a statement it cannot read.

## Write a schema

Type `/` and choose SQL block, or open a ` ```sql ` fence yourself, and write your schema in it. All of a note's SQL blocks make one schema, in note order, so a table in one block can reference a table in another.

Margin reads `CREATE TABLE`, `CREATE INDEX`, `ALTER TABLE ... ADD`, `CREATE TYPE ... AS ENUM`, `DROP` and `COMMENT ON`. It keeps every other statement as written and marks it Not checked.

To start from a template, choose Schema, Data dictionary, Migration plan or Decision record in the slash menu. See [Slash menu, snippets and templates](slash-menu.md#insert-a-template).

## Use ORM models

Margin reads a ` ```prisma ` block, a ` ```ruby ` block of Rails `create_table` calls as `db/schema.rb` writes them, and a ` ```python ` block of Django models or SQLAlchemy classes as a schema too. The schema check, Review, the diagram, Compare with Database and the data dictionary read their tables beside any ` ```sql ` block in the note.

- **Prisma.** Each `model` is a table, named by `@@map` when it has one. A field's `?` makes its column nullable, `@id`, `@unique`, `@@id`, `@@unique` and `@@index` make keys and indexes, `@default` gives the default, `@db.VarChar(255)` and the other `@db.` types give the column's type, and a `@relation` with `fields` and `references` is a foreign key. Each `enum` is an enum type.
- **Rails.** Each `create_table` is a table with the bigint `id` Rails adds, unless it says `id: false`. `null: false`, `default:`, `limit:`, `precision:` and `scale:` carry over, `t.index` is an index, and `add_foreign_key "posts", "users"` is a foreign key on `user_id`.

- **Django.** Each `models.Model` class is a table, named by `Meta.db_table` or else by the model's name in lower case, since a block has no app label. Django's own `id` comes first unless a field says `primary_key=True`. `null=True`, `unique=True`, `db_index=True`, `default=` and `db_column=` carry over, a `ForeignKey` is a `_id` column with its foreign key and `on_delete`, and `Meta.unique_together` and `Meta.indexes` are a unique constraint and indexes.
- **SQLAlchemy.** Each class with `__tablename__` is a table, in the `Column(...)` form or the `Mapped[...]` and `mapped_column(...)` form. A `Column` may be null unless it says `nullable=False` or is the primary key, and a `Mapped` one may be null when its type is `Optional[...]` or `... | None`. `ForeignKey("users.id", ondelete=...)` is a foreign key, and `index=True` an index.

A Python or Ruby block with no model is code, and reads as no schema. A line Margin cannot read, such as a Prisma `Unsupported(...)` field or a Django field type it does not know, gets the Not checked mark, and the rest of the block still reads.

## Choose the dialect

Add `sql:` to the note's [front matter](properties-and-bases.md#edit-a-notes-properties) with the dialect and version:

```yaml
---
sql: postgresql 16
---
```

Margin knows PostgreSQL 13 to 17, each with its own types, the version each feature arrived in, and its 63-byte limit on names. `sql: sqlite` reads the note as SQLite, which takes any word as a type. `sql: mysql` reads it as MySQL 8, including what `SHOW CREATE TABLE` and mysqldump write: backtick names, `AUTO_INCREMENT`, and the `KEY` and `UNIQUE KEY` lines inside a table, which count as its indexes. [Settings](settings.md#sql) sets the dialect for notes that do not name one. An unknown dialect falls back to the default, and Margin says so.

## See problems as you type

Margin marks problems inside SQL blocks with a dotted underline, a glyph in the margin, and a tooltip that starts with Error, Warning or Note. It flags:

- A table or column that does not exist.
- A foreign key whose type differs from the column it references.
- A name used twice.
- A name longer than the dialect allows.
- A type the dialect does not have.
- A feature newer than the note's version.

Margin stays quiet when the note cannot settle a question. It does not check the columns of a table that an `ALTER TABLE` it cannot read has touched, and a note with `CREATE EXTENSION` may use any type.

## Complete names, types and options

In a SQL block, the completion list knows your schema:

- After `REFERENCES`, it lists your tables with their primary keys, and puts in `users (id)`.
- Inside the parentheses after a table, it lists that table's columns with their types.
- After `PRIMARY KEY (`, `FOREIGN KEY (` and `UNIQUE (`, it lists the table's columns so far.
- After a column's name, once you type a letter, it lists your enums and the dialect's types for the note's version.
- After a column's type, it lists the options the column can still take, and after `ON DELETE` or `ON UPDATE` it lists the actions.
- In `CREATE INDEX`, it lists tables after `ON`, methods after `USING`, and the table's columns.

Nothing is offered where you name something new, such as a new column, or in a comment, a string or a number.

## Look up a table or column

- Point at a table's name to see its columns and types. Point at a column's name to see its type, its default and its keys.
- ⌘-click a name, or press ⇧⌘P and choose Go to Definition, to jump to where it is defined.
- Press ⇧⌘P and choose Find References to mark every place the name is written. A notice counts them, such as "3 uses of users". Press Esc or edit to clear the marks.

## Set naming conventions and column groups

Put a `.margin/schema.json` file in your [notes folder](notes-folder.md#files-margin-keeps-in-the-margin-folder) to set how constraint and index names are made, and to define groups of columns a table can take whole. Margin 0.1.5 and later open the file for you. In 0.1.4, open it in any text editor.

1. Press ⇧⌘P to open the [command palette](window-tour.md#the-command-palette).
2. Type "schema settings" and choose Open Schema Settings. A sheet over the panel shows `.margin/schema.json` as plain text. When the folder has no file, Margin first writes one with the defaults below.
3. Change a pattern or a group.
4. Click Save. Margin uses the change in your SQL blocks right away. Cancel or Esc leaves the file as it was.

With no file, Margin uses these defaults:

```json
{
  "version": 1,
  "naming": {
    "pk": "pk_{table}",
    "fk": "fk_{table}_{column}",
    "unique": "uq_{table}_{column}",
    "index": "idx_{table}_{column}",
    "check": "ck_{table}_{rule}"
  },
  "groups": {
    "audit": [
      "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
      "updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"
    ]
  }
}
```

A pattern holds letters, digits, underscores and the parts `{table}`, `{column}` and `{rule}`. Each pattern must hold the part that tells two names apart, such as `{column}` for a unique constraint. A key you leave out keeps its default. A group's name can be letters, digits and underscores, but not `table`, `pk`, `fk`, `uq`, `check` or `idx`.

If Margin cannot use the file, it keeps every default and says why in a notice, such as "Margin could not use .margin/schema.json. It is not valid JSON."

## Use SQL snippets

In a SQL block, type one of these words and press Tab:

| Type | To put in |
| --- | --- |
| `table` | A `CREATE TABLE` statement |
| `pk` | A primary key constraint |
| `fk` | A foreign key constraint, offering your tables and their columns |
| `uq` | A unique constraint |
| `check` | A check constraint |
| `idx` | An index |
| `audit`, or any group's name | The group's columns, one to a line |

Each constraint's and index's name follows your naming convention, and fills in as you type the table and column. Press Tab to go from field to field. See [Slash menu, snippets and templates](slash-menu.md#fill-in-a-snippets-fields).

## Write a table in one line

Type an abbreviation on a line of a SQL block and press Tab. It becomes a full `CREATE TABLE`. Nothing needs setting up first: every column is typed right in the line.

```text
table:users>id:uuid.pk+name:text.required+email:text.unique+team_id:uuid.ref(teams)
```

becomes

```sql
CREATE TABLE users (
  id uuid,
  name text NOT NULL,
  email text,
  team_id uuid,
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT uq_users_email UNIQUE (email),
  CONSTRAINT fk_users_team_id FOREIGN KEY (team_id) REFERENCES teams
);
```

| Part | What it does |
| --- | --- |
| `table:users>` | Names the table. `Table:` works too, since macOS capitalizes a line's first letter. |
| `name:type` | One column, such as `email:text` or `price:numeric(10,2)` |
| `+` | Joins one column to the next |
| `.pk` | Makes the column the primary key. On several columns, one key over all of them. |
| `.required` | `NOT NULL` |
| `.unique` | A unique constraint |
| `.index` | An index on the column |
| `.ref(teams)` or `.ref(teams.id)` | A foreign key to that table's primary key, or to that column |

While the caret is in an abbreviation, a preview under the line shows "Tab expands to" and the SQL, or "Cannot expand yet" and what is wrong. After Tab, the table's name is selected, and Tab steps through the names, so a name you type over changes everywhere it appears. One ⌘Z brings the abbreviation back. You can also choose Expand Abbreviation in the palette, and Schema Abbreviations Cheat Sheet lists every form with its SQL.

### Shortcuts for columns you use often (optional)

A name with no type is a shortcut for several columns. Margin comes with one, `audit`, which adds `created_at` and `updated_at` timestamps. These two lines give the same table:

```text
table:users>id:uuid.pk+audit
table:users>id:uuid.pk+created_at:timestamp.required+updated_at:timestamp.required
```

You never need a shortcut. They exist only to save typing. To save your own, such as `soft_delete` for a `deleted_at` column, add it under `"groups"` in `.margin/schema.json`, as [Set naming conventions and column groups](#set-naming-conventions-and-column-groups) shows. If you never touch that file, nothing is missing.

## See the diagram

In the preview, every SQL block that defines a table gets an entity relationship diagram under it, in every flavor. Each table shows its columns, their types and PK, FK and UK marks, with a line for each foreign key. [Exports](export.md#export-a-diagram) and copies carry the diagram.

Click a table in the diagram to jump to where it is defined. A schema too large to draw shows "This schema is too large to draw as a diagram."

## Copy a schema for another database

Press ⇧⌘P and choose Copy as SQLite or Copy as MySQL. Margin writes the note's PostgreSQL schema for the other database and puts it on the clipboard.

- Types the target lacks become ones it has. For SQLite, `uuid` and `jsonb` become `TEXT` and `boolean` becomes `INTEGER`. For MySQL, `uuid` becomes `CHAR(36)` and `jsonb` becomes `JSON`.
- An enum becomes `ENUM(...)` in MySQL, and `TEXT` with a `CHECK` in SQLite.
- What the target cannot hold is left out.

The copy starts with a report, as SQL comments, of each thing Margin changed or left out and the note lines it came from, so the report goes wherever you paste. A notice gives the count.

## Copy as DBML or a data dictionary

Press ⇧⌘P and choose Copy as DBML or Copy as Data Dictionary, for any dialect.

- DBML is for diagram tools. It lists each table, its columns and settings, its indexes and its references.
- A data dictionary is Markdown for people. It has a heading for each table, its comment, and a table with each column's name, type, whether it can be null, its default, its keys and its comment.

Each copy starts with what it left out.

## Rename a table or column across notes

1. Put the caret on a table's or column's name.
2. Press ⇧⌘P and choose Rename Table or Column….
3. Type the new name and press Return.
4. If other notes use the name, a sheet asks `Rename "users" to "people" in other notes?` and counts the references. Click Update References, Don't Update or Cancel.

Margin renames the name only where the schema uses it, and leaves prose, strings and inline code alone. It takes a [snapshot](safety.md#snapshots) of each other note first. One ⌘Z undoes the rename in the open note. Margin refuses a name the note already has.

To review a schema for missing keys and indexes, see [Review SQL](schema-review.md).

## See also

- [Review SQL](schema-review.md), to find missing keys, unindexed foreign keys and risky queries
- [Database connections](databases.md), to run a block's SQL against a real database
- [Slash menu, snippets and templates](slash-menu.md), for snippet fields and the schema templates
- [Export, print and share](export.md), to save the diagram as SVG or PNG
