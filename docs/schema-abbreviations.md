# Schema abbreviations

An abbreviation describes one table in one line. In a sql block, Tab puts the table's SQL in place of the abbreviation the caret is in, and one undo brings the abbreviation back. While the caret is in one, a preview under it shows the SQL that Tab would put in. Expand Abbreviation in the command palette does what Tab does.

This file is generated from `web/src/schema/abbrev-fixtures.ts` by `make schema-doc`, and the tests assert every example in it.

## Grammar

```text
table:name>item+item+...

item      name:type with any modifiers, or the name of a group of columns
name      letters, digits and underscores, not starting with a digit
type      a word, with its size in parentheses when it has one: varchar(80), numeric(10,2)
modifier  .pk  .required  .unique  .index  .ref(table)  .ref(table.column)
```

## Rules

`table:name>` starts a table, and `+` joins its columns, each `name:type`.

```text
table:users>id:uuid+email:text
```

```sql
CREATE TABLE users (
  id uuid,
  email text
);
```

A type keeps its size, and a comma in it gets a space.

```text
table:prices>code:varchar(8)+amount:numeric(10,2)
```

```sql
CREATE TABLE prices (
  code varchar(8),
  amount numeric(10, 2)
);
```

`.required` makes a column `NOT NULL`.

```text
table:users>email:text.required
```

```sql
CREATE TABLE users (
  email text NOT NULL
);
```

`.pk` makes the column the table's primary key, named by the convention.

```text
table:users>id:uuid.pk
```

```sql
CREATE TABLE users (
  id uuid,
  CONSTRAINT pk_users PRIMARY KEY (id)
);
```

`.pk` on several columns makes one key of all of them, in the order written.

```text
table:members>team_id:bigint.pk+user_id:bigint.pk
```

```sql
CREATE TABLE members (
  team_id bigint,
  user_id bigint,
  CONSTRAINT pk_members PRIMARY KEY (team_id, user_id)
);
```

`.unique` adds a unique constraint on the column.

```text
table:users>email:text.unique
```

```sql
CREATE TABLE users (
  email text,
  CONSTRAINT uq_users_email UNIQUE (email)
);
```

`.ref(table.column)` adds a foreign key to that column, and `.ref(table)` one to the table's own key.

```text
table:orders>user_id:uuid.ref(users.id)+team_id:bigint.ref(teams)
```

```sql
CREATE TABLE orders (
  user_id uuid,
  team_id bigint,
  CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_orders_team_id FOREIGN KEY (team_id) REFERENCES teams
);
```

`.index` adds an index on the column, after the table.

```text
table:users>email:text.index
```

```sql
CREATE TABLE users (
  email text
);
CREATE INDEX idx_users_email ON users (email);
```

A name with no type is a shortcut for several columns. Margin comes with `audit`, two timestamps. Your own go in `.margin/schema.json`, and you never need one.

```text
table:users>id:uuid.pk+audit
```

```sql
CREATE TABLE users (
  id uuid,
  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_users PRIMARY KEY (id)
);
```

Modifiers combine in any order. Constraints follow the columns: the key, then unique constraints, then foreign keys.

```text
table:users>id:uuid.pk+email:text.required.unique+team_id:bigint.ref(teams.id).index.required
```

```sql
CREATE TABLE users (
  id uuid,
  email text NOT NULL,
  team_id bigint NOT NULL,
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT uq_users_email UNIQUE (email),
  CONSTRAINT fk_users_team_id FOREIGN KEY (team_id) REFERENCES teams (id)
);
CREATE INDEX idx_users_team_id ON users (team_id);
```

## Names

A constraint's or an index's name is made by the convention in `.margin/schema.json`. With no file a primary key is `pk_{table}`, a foreign key `fk_{table}_{column}`, a unique constraint `uq_{table}_{column}` and an index `idx_{table}_{column}`. The groups of columns are that file's too, and `audit` is built in.

In the expansion the table's name and each column's name are fields. Tab goes to the next one and Shift-Tab to the one before, Esc leaves them, and a name typed over changes in every constraint and index named after it.

## What Margin refuses

An abbreviation with a fault expands to nothing, and Tab leaves it as it is. The preview says what is wrong, and a dotted line under the abbreviation starts at the character below, counting from 1. A fault at the end has no line, since nothing is there to stand under. Text that does not start with `table:` is not an abbreviation to the editor, so the first row below gets no preview there, and Tab does what it does anywhere else.

| Abbreviation | What Margin says | Character |
| --- | --- | --- |
| `users>id:uuid` | An abbreviation starts with table: and the table's name. | 1 |
| `table:>id:uuid` | The table needs a name. | 7 |
| `table:users` | A table needs columns after >, as in table:users>id:uuid. | 12 |
| `table:users>` | A column or a group goes here. | 13 |
| `table:users>id:uuid+` | A column or a group goes here. | 21 |
| `table:users>id` | No group is named id. A column needs a type, as in id:uuid. | 13 |
| `table:users>id:` | A type goes here. | 16 |
| `table:users>total:numeric(10` | The type's size needs a closing parenthesis. | 29 |
| `table:users>name:varchar(x)` | A type's size is digits, as in varchar(80) or numeric(10,2). | 26 |
| `table:users>id:uuid.primary` | No modifier is named primary. The modifiers are pk, required, unique, index and ref. | 21 |
| `table:users>id:uuid.` | A modifier goes after the dot: pk, required, unique, index or ref. | 21 |
| `table:users>team_id:bigint.ref` | A reference names a table, as in ref(teams) or ref(teams.id). | 31 |
| `table:users>team_id:bigint.ref()` | A reference names a table, as in ref(teams) or ref(teams.id). | 32 |
| `table:users>team_id:bigint.ref(teams.)` | A reference names a table, as in ref(teams) or ref(teams.id). | 38 |
| `table:users>team_id:bigint.ref(teams` | The reference needs a closing parenthesis. | 37 |
| `table:users>id:uuid+id:text` | The column id is here twice. | 21 |
| `table:users>id:uuid!` | This character does not belong in an abbreviation. | 20 |
