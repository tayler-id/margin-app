# Schema review rules

Review reads a note for fifteen things a careful reader would raise: six about its SQL schema, six about the queries beside it, and three about a plan pasted into it as `EXPLAIN (FORMAT JSON)` prints one. Each rule below says what it looks for and why it matters, shows what it speaks about and what it says there, and gives its fix when one answer is always right. A rule about the schema also gives a query that looks for the same thing in a real PostgreSQL.

A rule stays quiet where the note cannot settle the question: about a table that takes columns from a parent, and about one that an `ALTER TABLE` Margin does not read has touched. When a query reads a table the note does not define, the two rules that need the table's columns say "Cannot determine from the note" and guess nothing. The queries to run read PostgreSQL's catalogs, so a note in another dialect gets findings without one, and no finding about a foreign key's index.

Two findings depend on how large a table is: a foreign key with no index, and a filtered or joined column with no index. A note says how large with `workload:` in its front matter, each table with the rows it is expected to hold. Above 100,000 rows such a finding is a warning in place of a note, and it ends with the number it went by, as "and this note expects 2,000,000 rows in orders".

```yaml
---
workload:
  orders: 2000000
  users: 50000
---
```

This file is generated from `web/src/schema/review/` by `make schema-doc`. The tests assert every finding and fix in it. `make review-live` runs every query in a real PostgreSQL, where it must give a row for the schema shown and none for the same schema without the problem, and it tries there what each explanation says PostgreSQL does.

## no-primary-key

A table with no primary key.

Listed under keys. Its evidence is structural, which means the note's own text proves it.

Without a primary key nothing says which columns tell two rows apart, so two rows can be alike in every column, and then one cannot be changed or removed without the other. Another table can reference this one only through a unique constraint. Once the table is in a publication, PostgreSQL refuses its updates and deletes until it has a key or a replica identity. Give the table a key, such as a column that counts up or a uuid, when no column of its own is unique and never changes.

```sql
CREATE TABLE events (
  name text NOT NULL,
  at timestamptz NOT NULL
);
```

It says, at `events`, as a warning: events has no primary key.

It offers no fix, since no one answer is right every time.

To look for the same thing in the database:

```sql
SELECT c.oid::regclass AS table_without_key FROM pg_class c WHERE c.oid = 'events'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p');
```

## unique-nullable

A unique constraint or a unique index over a column that can be null.

Listed under keys. Its evidence is structural, which means the note's own text proves it.

PostgreSQL takes two nulls for two different values, so a unique column that can be null takes any number of rows with no value. If every row must have one, add NOT NULL. If a row may have none and only one row may be like that, PostgreSQL 15 and later take UNIQUE NULLS NOT DISTINCT, which refuses the second. If many rows with no value are what you mean, nothing needs to change.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text UNIQUE
);
```

It says, at `UNIQUE`, as a note: users.email is unique and can be null.

It offers no fix, since no one answer is right every time.

To look for the same thing in the database:

```sql
SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = 'users'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND NOT i.indnullsnotdistinct AND NOT a.attnotnull;
```

## foreign-key-no-index

A foreign key in PostgreSQL whose columns no index starts with.

Listed under indexes. Its evidence is inferred, which means it follows from the note's text and from how the database works.

PostgreSQL has an index on the key a foreign key points at, since that key is a primary key or a unique constraint, and makes none for the columns that point. Without one, a delete in the referenced table reads the whole referencing table to look for rows that point at the row going. An index that starts with the foreign key's columns answers that from the index, and a join between the two tables can use it too.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id)
);
```

It says, at `REFERENCES users (id)`, as a note: orders.user_id references users and has no index.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id)
);
CREATE INDEX idx_orders_user_id ON orders (user_id);
```

To look for the same thing in the database:

```sql
SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'orders'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);
```

## cascade-depth

An ON DELETE CASCADE that reaches more than two tables below the one a delete starts in.

Listed under deletes. Its evidence is structural, which means the note's own text proves it.

One DELETE on the first table removes rows in every table down the chain, in one transaction, with nothing in the statement to say so. A long chain makes a small delete slow and a wrong one hard to see until the rows are gone. Break the chain where the rows have a life of their own: ON DELETE RESTRICT makes the caller remove them first, and SET NULL keeps them.

```sql
CREATE TABLE accounts (id bigint PRIMARY KEY);
CREATE TABLE projects (id bigint PRIMARY KEY, account_id bigint NOT NULL REFERENCES accounts (id) ON DELETE CASCADE);
CREATE TABLE tasks (id bigint PRIMARY KEY, project_id bigint NOT NULL REFERENCES projects (id) ON DELETE CASCADE);
CREATE TABLE comments (id bigint PRIMARY KEY, task_id bigint NOT NULL REFERENCES tasks (id) ON DELETE CASCADE);
```

It says, at `accounts`, as a warning: A delete from accounts cascades through projects and tasks to comments.

It offers no fix, since no one answer is right every time.

To look for the same thing in the database:

```sql
WITH RECURSIVE reached AS (SELECT k.conrelid AS child, 1 AS depth, ARRAY[k.confrelid, k.conrelid] AS path FROM pg_constraint k WHERE k.contype = 'f' AND k.confdeltype = 'c' AND k.confrelid = 'accounts'::regclass UNION ALL SELECT k.conrelid, r.depth + 1, r.path || k.conrelid FROM reached r JOIN pg_constraint k ON k.confrelid = r.child AND k.contype = 'f' AND k.confdeltype = 'c' WHERE k.conrelid <> ALL (r.path)) SELECT child::regclass AS reached_table, depth FROM reached WHERE depth > 2;
```

## mixed-types

Columns of one name with different types in different tables.

Listed under types. Its evidence is inferred, which means it follows from the note's text and from how the database works.

Two columns of one name most often hold the same thing. When their types differ, a value from one may not fit the other, and PostgreSQL refuses a join or a foreign key between two types it cannot compare, such as uuid and bigint, until one side is cast. Give them one type, or two names if they are two things.

```sql
CREATE TABLE orders (id bigint PRIMARY KEY, user_id uuid NOT NULL);
CREATE TABLE logins (id bigint PRIMARY KEY, user_id bigint NOT NULL);
```

It says, at `bigint`, as a note: user_id is uuid in orders and bigint in logins.

It offers no fix, since no one answer is right every time.

To look for the same thing in the database:

```sql
SELECT column_name, string_agg(DISTINCT data_type, ', ') AS types FROM information_schema.columns WHERE column_name = 'user_id' AND table_schema NOT IN ('pg_catalog', 'information_schema') GROUP BY column_name HAVING count(DISTINCT CASE WHEN data_type IN ('text', 'character varying', 'character') THEN 'text' ELSE data_type END) > 1;
```

## naming-mismatch

A key's, a constraint's or an index's name that is not what the folder's naming gives.

Listed under names. Its evidence is structural, which means the note's own text proves it.

This folder's .margin/schema.json states how a primary key, a foreign key, a unique constraint, a check or an index is named. A name made another way is harder to find in an error message and harder to guess in a migration. Only a kind of name the file states is checked, and a check constraint's name is not, since its last part is yours to choose.

With `{"naming":{"pk":"pk_{table}","fk":"fk_{table}_{column}"}}` in `.margin/schema.json`:

```sql
CREATE TABLE users (
  id bigint,
  CONSTRAINT users_pkey PRIMARY KEY (id)
);
CREATE TABLE orders (
  id bigint,
  user_id bigint,
  CONSTRAINT pk_orders PRIMARY KEY (id),
  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT orders_user_key UNIQUE (user_id)
);
```

It says, at `users_pkey`, as a note: users_pkey would be pk_users by this folder's naming.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint,
  CONSTRAINT pk_users PRIMARY KEY (id)
);
CREATE TABLE orders (
  id bigint,
  user_id bigint,
  CONSTRAINT pk_orders PRIMARY KEY (id),
  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT orders_user_key UNIQUE (user_id)
);
```

To look for the same thing in the database:

```sql
SELECT conname FROM pg_constraint WHERE conrelid = 'users'::regclass AND conname = 'users_pkey';
```

It says, at `orders_user_fk`, as a note: orders_user_fk would be fk_orders_user_id by this folder's naming.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint,
  CONSTRAINT users_pkey PRIMARY KEY (id)
);
CREATE TABLE orders (
  id bigint,
  user_id bigint,
  CONSTRAINT pk_orders PRIMARY KEY (id),
  CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT orders_user_key UNIQUE (user_id)
);
```

To look for the same thing in the database:

```sql
SELECT conname FROM pg_constraint WHERE conrelid = 'orders'::regclass AND conname = 'orders_user_fk';
```

## write-no-where

An UPDATE or a DELETE with no WHERE.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

With no WHERE the statement reaches every row of the table. That is sometimes meant, and far more often it is a WHERE that was lost in an edit. If every row is meant, nothing needs to change.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
UPDATE users SET active = false;
DELETE FROM users;
```

It says, at `UPDATE`, as a warning: This UPDATE has no WHERE, so it changes every row of users.

It offers no fix, since no one answer is right every time.

It says, at `DELETE`, as a warning: This DELETE has no WHERE, so it removes every row of users.

It offers no fix, since no one answer is right every time.

## equals-null

A comparison with NULL written with =, <> or !=.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

NULL stands for a value that is not known, so = NULL and <> NULL are never true, whatever the column holds, and the query finds no row. IS NULL and IS NOT NULL ask what was meant. After SET, = NULL is an assignment and is left alone.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT id FROM users WHERE email = NULL;
UPDATE users SET email = NULL WHERE email <> NULL;
```

It says, at `= NULL`, as a warning: = NULL is never true, so this finds no row.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT id FROM users WHERE email IS NULL;
UPDATE users SET email = NULL WHERE email <> NULL;
```

It says, at `<> NULL`, as a warning: <> NULL is never true, so this finds no row.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT id FROM users WHERE email = NULL;
UPDATE users SET email = NULL WHERE email IS NOT NULL;
```

## not-in-nullable

NOT IN over a subquery whose column can be null.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

A NOT IN whose list holds a null is never true. For a value that is in none of the others the answer is not known, since the null might have been it. So one null in the subquery's column makes the whole NOT IN find no row. NOT EXISTS has no such trap, and neither has the same subquery with WHERE column IS NOT NULL.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint,
  state text
);
SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders);
```

It says, at `NOT IN`, as a warning: NOT IN over orders.user_id, which can be null, finds no row once one of them is null.

It offers no fix, since no one answer is right every time.

## limit-no-order

A LIMIT or an OFFSET with no ORDER BY.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

Without ORDER BY the database gives rows in whatever order it comes to them, and that order moves: in PostgreSQL an update alone puts a row somewhere else. So LIMIT takes whichever rows come first that time and OFFSET skips whichever, and two pages can repeat a row or miss one. Order by something that tells every row apart, such as the key.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT id FROM users LIMIT 10 OFFSET 20;
```

It says, at `LIMIT`, as a note: LIMIT with no ORDER BY takes whichever rows come first.

It offers no fix, since no one answer is right every time.

## select-star

SELECT * that reads a table, other than under EXISTS.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

SELECT * reads every column the table has now and every one added later, so the query's result changes when the table does, and columns travel that nobody reads. Name the columns the query needs. Under EXISTS the list is not what is asked for, and count(*) counts rows, so neither is raised.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT * FROM users WHERE id = 1;
```

It says, at `*`, as a note: SELECT * takes every column of users, and any added later.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
SELECT id, email, active FROM users WHERE id = 1;
```

## filter-no-index

A column a query filters or joins on that no index of its table starts with.

Listed under queries. Its evidence is inferred, which means it follows from the note's text and from how the database works.

A WHERE or a join on a column with no index reads the whole table to find its rows, each time the query runs. An index that starts with the column lets the database go to them. A table of a few rows is read whole either way, and an index is one more thing to keep up on every write, so this is a note and the size of the table decides.

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL,
  state text
);
SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';
```

It says, at `o.user_id`, as a note: orders.user_id is joined on, and no index starts with it.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL,
  state text
);
CREATE INDEX idx_orders_user_id ON orders (user_id);
SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';
```

It says, at `u.email`, as a note: users.email is filtered on, and no index starts with it.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
CREATE INDEX idx_users_email ON users (email);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL,
  state text
);
SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';
```

It says, at `o.state`, as a note: orders.state is filtered on, and no index starts with it.

Its fix leaves the schema as:

```sql
CREATE TABLE users (
  id bigint PRIMARY KEY,
  email text,
  active boolean
);
CREATE TABLE orders (
  id bigint PRIMARY KEY,
  user_id bigint NOT NULL,
  state text
);
CREATE INDEX idx_orders_state ON orders (state);
SELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';
```

## plan-row-estimate

A node of a plan whose real number of rows is ten times the planned one or more, either way.

Listed under plans. Its evidence is observed, which means a plan the database gave shows it.

The planner chose this plan for the number of rows it expected. When the real number is ten times off or more, the plan may be the wrong one for what happened. Two usual causes: the table's statistics are out of date, which ANALYZE renews, and two columns that move together are taken as if they did not, which CREATE STATISTICS tells the planner about.

```json
[
  {
    "Plan": {
      "Node Type": "Seq Scan",
      "Parallel Aware": false,
      "Async Capable": false,
      "Relation Name": "orders",
      "Alias": "orders",
      "Startup Cost": 0.00,
      "Total Cost": 2735.00,
      "Plan Rows": 11,
      "Plan Width": 8,
      "Actual Startup Time": 0.004,
      "Actual Total Time": 3.390,
      "Actual Rows": 1000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Filter": "((region = 1) AND (zone = 1))",
      "Rows Removed by Filter": 99000,
      "Shared Hit Blocks": 1235,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning": {
      "Shared Hit Blocks": 69,
      "Shared Read Blocks": 4,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.170,
    "Triggers": [
    ],
    "Execution Time": 3.424
  }
]
```

It says, at `"Node Type": "Seq Scan"`, as a warning: Seq Scan on orders was planned for 11 rows and gave 1,000.

It offers no fix, since no one answer is right every time.

## plan-seq-scan-filter

A sequential scan that filters the rows it reads.

Listed under plans. Its evidence is observed, which means a plan the database gave shows it.

A sequential scan reads every row of the table, and its filter then drops the rows the query did not ask for. When it keeps few of many, an index on what the filter compares lets the database go to those rows. When it keeps most of them, the scan is the right plan and nothing needs to change.

```json
[
  {
    "Plan": {
      "Node Type": "Seq Scan",
      "Parallel Aware": false,
      "Async Capable": false,
      "Relation Name": "orders",
      "Alias": "orders",
      "Startup Cost": 0.00,
      "Total Cost": 2735.00,
      "Plan Rows": 11,
      "Plan Width": 8,
      "Actual Startup Time": 0.004,
      "Actual Total Time": 3.390,
      "Actual Rows": 1000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Filter": "((region = 1) AND (zone = 1))",
      "Rows Removed by Filter": 99000,
      "Shared Hit Blocks": 1235,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning": {
      "Shared Hit Blocks": 69,
      "Shared Read Blocks": 4,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.170,
    "Triggers": [
    ],
    "Execution Time": 3.424
  }
]
```

It says, at `"Node Type": "Seq Scan"`, as a note: Seq Scan on orders read 100,000 rows to keep 1,000.

It offers no fix, since no one answer is right every time.

## plan-sort-disk

A sort that did not fit in memory.

Listed under plans. Its evidence is observed, which means a plan the database gave shows it.

A sort that does not fit in work_mem is written to temporary files and merged from them. Give the query fewer rows or narrower rows to sort, or give the session more work_mem for this query.

```json
[
  {
    "Plan": {
      "Node Type": "Sort",
      "Parallel Aware": false,
      "Async Capable": false,
      "Startup Cost": 20798.32,
      "Total Cost": 21048.32,
      "Plan Rows": 100000,
      "Plan Width": 49,
      "Actual Startup Time": 19.758,
      "Actual Total Time": 23.366,
      "Actual Rows": 100000.00,
      "Actual Loops": 1,
      "Disabled": false,
      "Sort Key": ["note", "id"],
      "Sort Method": "external merge",
      "Sort Space Used": 5848,
      "Sort Space Type": "Disk",
      "Shared Hit Blocks": 1241,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 2176,
      "Temp Written Blocks": 2351,
      "Plans": [
        {
          "Node Type": "Seq Scan",
          "Parent Relationship": "Outer",
          "Parallel Aware": false,
          "Async Capable": false,
          "Relation Name": "orders",
          "Alias": "orders",
          "Startup Cost": 0.00,
          "Total Cost": 2235.00,
          "Plan Rows": 100000,
          "Plan Width": 49,
          "Actual Startup Time": 0.004,
          "Actual Total Time": 3.969,
          "Actual Rows": 100000.00,
          "Actual Loops": 1,
          "Disabled": false,
          "Shared Hit Blocks": 1235,
          "Shared Read Blocks": 0,
          "Shared Dirtied Blocks": 0,
          "Shared Written Blocks": 0,
          "Local Hit Blocks": 0,
          "Local Read Blocks": 0,
          "Local Dirtied Blocks": 0,
          "Local Written Blocks": 0,
          "Temp Read Blocks": 0,
          "Temp Written Blocks": 0
        }
      ]
    },
    "Planning": {
      "Shared Hit Blocks": 84,
      "Shared Read Blocks": 0,
      "Shared Dirtied Blocks": 0,
      "Shared Written Blocks": 0,
      "Local Hit Blocks": 0,
      "Local Read Blocks": 0,
      "Local Dirtied Blocks": 0,
      "Local Written Blocks": 0,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0
    },
    "Planning Time": 0.113,
    "Triggers": [
    ],
    "Execution Time": 30.544
  }
]
```

It says, at `"Node Type": "Sort"`, as a warning: Sort did not fit in memory and wrote 5,848 kB to disk.

It offers no fix, since no one answer is right every time.
