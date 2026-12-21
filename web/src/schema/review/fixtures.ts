import type { NamingConvention } from "../config";
import { estimatePlan, indexPlan, memorySortPlan, plainPlan, sortPlan } from "./plan-fixtures";
import type { ReviewRuleId } from "./rule";

/** What a rule finds in its firing schema: where, what it says, and the note once its fix is made. */
export interface Expected {
  readonly at: string;
  readonly severity: "error" | "warning" | "info";
  readonly title: string;
  /** Left out for a rule over queries, which has none. */
  readonly check?: string;
  /** The SQL after the fix. Left out for a rule with no fix. */
  readonly fixed?: string;
}

/**
 * One schema a rule fires on and one it stays quiet on (M23.1). The tests assert `found`, the
 * rule's page prints `firing` as its example, and `make review-live` runs each `check` in a real
 * PostgreSQL that holds the firing schema, where it must give a row, and the quiet one, where it
 * must give none.
 */
export interface ReviewFixture {
  /** The rule's own id for its first fixture, which its page prints, and the id and a word for each harder one. */
  readonly name: string;
  readonly rule: ReviewRuleId;
  readonly firing: string;
  readonly quiet: string;
  /** What the two are fenced as. A plan is json, and everything else is sql. */
  readonly lang?: "json";
  readonly naming?: Partial<NamingConvention>;
  /** Rows the note's front matter expects in a table, under `workload:` (M23.4). */
  readonly workload?: Readonly<Record<string, number>>;
  readonly found: readonly Expected[];
}

export const reviewFixtures: readonly ReviewFixture[] = [
  {
    name: "no-primary-key",
    rule: "no-primary-key",
    firing: "CREATE TABLE events (\n  name text NOT NULL,\n  at timestamptz NOT NULL\n);",
    quiet: "CREATE TABLE events (\n  id bigint PRIMARY KEY,\n  name text NOT NULL\n);",
    found: [
      {
        at: "events",
        severity: "warning",
        title: "events has no primary key",
        check: "SELECT c.oid::regclass AS table_without_key FROM pg_class c WHERE c.oid = 'events'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p');",
      },
    ],
  },
  {
    name: "foreign-key-no-index",
    rule: "foreign-key-no-index",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);",
    found: [
      {
        at: "REFERENCES users (id)",
        severity: "info",
        title: "orders.user_id references users and has no index",
        check:
          "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'orders'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);",
      },
    ],
  },
  {
    name: "unique-nullable",
    rule: "unique-nullable",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text UNIQUE\n);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text NOT NULL UNIQUE\n);",
    found: [
      {
        at: "UNIQUE",
        severity: "info",
        title: "users.email is unique and can be null",
        check:
          "SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = 'users'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND NOT i.indnullsnotdistinct AND NOT a.attnotnull;",
      },
    ],
  },
  {
    name: "cascade-depth",
    rule: "cascade-depth",
    firing: "CREATE TABLE accounts (id bigint PRIMARY KEY);\nCREATE TABLE projects (id bigint PRIMARY KEY, account_id bigint NOT NULL REFERENCES accounts (id) ON DELETE CASCADE);\nCREATE TABLE tasks (id bigint PRIMARY KEY, project_id bigint NOT NULL REFERENCES projects (id) ON DELETE CASCADE);\nCREATE TABLE comments (id bigint PRIMARY KEY, task_id bigint NOT NULL REFERENCES tasks (id) ON DELETE CASCADE);",
    quiet: "CREATE TABLE accounts (id bigint PRIMARY KEY);\nCREATE TABLE projects (id bigint PRIMARY KEY, account_id bigint NOT NULL REFERENCES accounts (id) ON DELETE CASCADE);\nCREATE TABLE tasks (id bigint PRIMARY KEY, project_id bigint NOT NULL REFERENCES projects (id) ON DELETE CASCADE);\nCREATE TABLE comments (id bigint PRIMARY KEY, task_id bigint NOT NULL REFERENCES tasks (id));",
    found: [
      {
        at: "accounts",
        severity: "warning",
        title: "A delete from accounts cascades through projects and tasks to comments",
        check:
          "WITH RECURSIVE reached AS (SELECT k.conrelid AS child, 1 AS depth, ARRAY[k.confrelid, k.conrelid] AS path FROM pg_constraint k WHERE k.contype = 'f' AND k.confdeltype = 'c' AND k.confrelid = 'accounts'::regclass UNION ALL SELECT k.conrelid, r.depth + 1, r.path || k.conrelid FROM reached r JOIN pg_constraint k ON k.confrelid = r.child AND k.contype = 'f' AND k.confdeltype = 'c' WHERE k.conrelid <> ALL (r.path)) SELECT child::regclass AS reached_table, depth FROM reached WHERE depth > 2;",
      },
    ],
  },
  {
    name: "mixed-types",
    rule: "mixed-types",
    firing: "CREATE TABLE orders (id bigint PRIMARY KEY, user_id uuid NOT NULL);\nCREATE TABLE logins (id bigint PRIMARY KEY, user_id bigint NOT NULL);",
    quiet: "CREATE TABLE orders (id bigint PRIMARY KEY, user_id uuid NOT NULL);\nCREATE TABLE logins (id bigint PRIMARY KEY, user_id uuid NOT NULL);",
    found: [
      {
        at: "bigint",
        severity: "info",
        title: "user_id is uuid in orders and bigint in logins",
        check:
          "SELECT column_name, string_agg(DISTINCT data_type, ', ') AS types FROM information_schema.columns WHERE column_name = 'user_id' AND table_schema NOT IN ('pg_catalog', 'information_schema') GROUP BY column_name HAVING count(DISTINCT CASE WHEN data_type IN ('text', 'character varying', 'character') THEN 'text' ELSE data_type END) > 1;",
      },
    ],
  },
  {
    name: "naming-mismatch",
    rule: "naming-mismatch",
    // The file states names for keys and foreign keys only, so the unique constraint's name breaks nothing.
    naming: { pk: "pk_{table}", fk: "fk_{table}_{column}" },
    firing: "CREATE TABLE users (\n  id bigint,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);\nCREATE TABLE orders (\n  id bigint,\n  user_id bigint,\n  CONSTRAINT pk_orders PRIMARY KEY (id),\n  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id),\n  CONSTRAINT orders_user_key UNIQUE (user_id)\n);",
    quiet: "CREATE TABLE users (\n  id bigint,\n  CONSTRAINT pk_users PRIMARY KEY (id)\n);\nCREATE TABLE orders (\n  id bigint,\n  user_id bigint,\n  CONSTRAINT pk_orders PRIMARY KEY (id),\n  CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id),\n  CONSTRAINT orders_user_key UNIQUE (user_id)\n);",
    found: [
      {
        at: "users_pkey",
        severity: "info",
        title: "users_pkey would be pk_users by this folder's naming",
        check: "SELECT conname FROM pg_constraint WHERE conrelid = 'users'::regclass AND conname = 'users_pkey';",
        fixed: "CREATE TABLE users (\n  id bigint,\n  CONSTRAINT pk_users PRIMARY KEY (id)\n);\nCREATE TABLE orders (\n  id bigint,\n  user_id bigint,\n  CONSTRAINT pk_orders PRIMARY KEY (id),\n  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id),\n  CONSTRAINT orders_user_key UNIQUE (user_id)\n);",
      },
      {
        at: "orders_user_fk",
        severity: "info",
        title: "orders_user_fk would be fk_orders_user_id by this folder's naming",
        check: "SELECT conname FROM pg_constraint WHERE conrelid = 'orders'::regclass AND conname = 'orders_user_fk';",
        fixed: "CREATE TABLE users (\n  id bigint,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);\nCREATE TABLE orders (\n  id bigint,\n  user_id bigint,\n  CONSTRAINT pk_orders PRIMARY KEY (id),\n  CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id),\n  CONSTRAINT orders_user_key UNIQUE (user_id)\n);",
      },
    ],
  },
  {
    // An index helps a key only when it starts with the key's columns, in either order.
    name: "foreign-key-no-index-composite",
    rule: "foreign-key-no-index",
    firing: "CREATE TABLE pairs (\n  a int,\n  b int,\n  PRIMARY KEY (a, b)\n);\nCREATE TABLE links (\n  id bigint PRIMARY KEY,\n  c int,\n  a int NOT NULL,\n  b int NOT NULL,\n  FOREIGN KEY (a, b) REFERENCES pairs (a, b)\n);\nCREATE INDEX idx_links_c_a_b ON links (c, a, b);",
    quiet: "CREATE TABLE pairs (\n  a int,\n  b int,\n  PRIMARY KEY (a, b)\n);\nCREATE TABLE links (\n  id bigint PRIMARY KEY,\n  c int,\n  a int NOT NULL,\n  b int NOT NULL,\n  FOREIGN KEY (a, b) REFERENCES pairs (a, b)\n);\nCREATE INDEX idx_links_b_a_c ON links (b, a, c);",
    found: [
      {
        at: "FOREIGN KEY (a, b) REFERENCES pairs (a, b)",
        severity: "info",
        title: "links.(a, b) references pairs and has no index",
        check: "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'links'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);",
        fixed: "CREATE TABLE pairs (\n  a int,\n  b int,\n  PRIMARY KEY (a, b)\n);\nCREATE TABLE links (\n  id bigint PRIMARY KEY,\n  c int,\n  a int NOT NULL,\n  b int NOT NULL,\n  FOREIGN KEY (a, b) REFERENCES pairs (a, b)\n);\nCREATE INDEX idx_links_a_b ON links (a, b);\nCREATE INDEX idx_links_c_a_b ON links (c, a, b);",
      },
    ],
  },
  {
    // A partial index covers some rows only. A unique constraint's own index covers them all.
    name: "foreign-key-no-index-partial",
    rule: "foreign-key-no-index",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_recent ON orders (user_id) WHERE id > 1000;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL UNIQUE REFERENCES users (id)\n);",
    found: [
      {
        at: "REFERENCES users (id)",
        severity: "info",
        title: "orders.user_id references users and has no index",
        check: "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'orders'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\nCREATE INDEX idx_orders_recent ON orders (user_id) WHERE id > 1000;",
      },
    ],
  },
  {
    // A unique index counts as a constraint does. One over the rows that have a value says what it means.
    name: "unique-nullable-index",
    rule: "unique-nullable",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text\n);\nCREATE UNIQUE INDEX uq_users_email ON users (email);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text\n);\nCREATE UNIQUE INDEX uq_users_email ON users (email) WHERE email IS NOT NULL;",
    found: [
      {
        at: "CREATE UNIQUE INDEX uq_users_email ON users (email);",
        severity: "info",
        title: "users.email is unique and can be null",
        check: "SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = 'users'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND NOT i.indnullsnotdistinct AND NOT a.attnotnull;",
      },
    ],
  },
  {
    // NULLS NOT DISTINCT says one row with no value at most, which is an answer. A table's name in quotes and in a schema goes to the query as written.
    name: "unique-nullable-distinct",
    rule: "unique-nullable",
    firing: "CREATE SCHEMA app;\nCREATE TABLE app.\"Sign Ups\" (\n  id bigint PRIMARY KEY,\n  email text,\n  phone text,\n  UNIQUE (email, phone)\n);",
    quiet: "CREATE SCHEMA app;\nCREATE TABLE app.\"Sign Ups\" (\n  id bigint PRIMARY KEY,\n  email text,\n  phone text,\n  UNIQUE NULLS NOT DISTINCT (email, phone)\n);",
    found: [
      {
        at: "UNIQUE (email, phone)",
        severity: "info",
        title: "app.Sign Ups.email and app.Sign Ups.phone are unique and can be null",
        check: "SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = 'app.\"Sign Ups\"'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND NOT i.indnullsnotdistinct AND NOT a.attnotnull;",
      },
    ],
  },
  {
    // varchar and text are one kind of value, and a key an ALTER TABLE adds is a key.
    name: "mixed-types-text",
    rule: "mixed-types",
    firing: "CREATE TABLE people (id bigint PRIMARY KEY, name varchar(80), code text);\nCREATE TABLE places (id bigint PRIMARY KEY, name text, code integer);",
    quiet: "CREATE TABLE people (id bigint PRIMARY KEY, name varchar(80), code text);\nCREATE TABLE places (id bigint PRIMARY KEY, name text, code char(4));",
    found: [
      {
        at: "integer",
        severity: "info",
        title: "code is text in people and integer in places",
        check: "SELECT column_name, string_agg(DISTINCT data_type, ', ') AS types FROM information_schema.columns WHERE column_name = 'code' AND table_schema NOT IN ('pg_catalog', 'information_schema') GROUP BY column_name HAVING count(DISTINCT CASE WHEN data_type IN ('text', 'character varying', 'character') THEN 'text' ELSE data_type END) > 1;",
      },
    ],
  },
  {
    name: "no-primary-key-added",
    rule: "no-primary-key",
    firing: "CREATE TABLE events (\n  id bigint NOT NULL,\n  name text\n);\nALTER TABLE events ADD CONSTRAINT uq_events_id UNIQUE (id);",
    quiet: "CREATE TABLE events (\n  id bigint NOT NULL,\n  name text\n);\nALTER TABLE events ADD CONSTRAINT pk_events PRIMARY KEY (id);",
    found: [
      {
        at: "events",
        severity: "warning",
        title: "events has no primary key",
        check: "SELECT c.oid::regclass AS table_without_key FROM pg_class c WHERE c.oid = 'events'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p');",
      },
    ],
  },
  {
    // A quote in a table's name is doubled inside the query's string.
    name: "no-primary-key-quote",
    rule: "no-primary-key",
    firing: "CREATE TABLE \"it's\" (\n  n int\n);",
    quiet: "CREATE TABLE \"it's\" (\n  n int PRIMARY KEY\n);",
    found: [
      {
        at: "\"it's\"",
        severity: "warning",
        title: "it's has no primary key",
        check: "SELECT c.oid::regclass AS table_without_key FROM pg_class c WHERE c.oid = '\"it''s\"'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p');",
      },
    ],
  },
  {
    // An index is named by the same file, and a delete that cascades into its own table is no chain.
    name: "naming-mismatch-index",
    rule: "naming-mismatch",
    naming: { index: "idx_{table}_{column}" },
    firing: "CREATE TABLE tasks (\n  id bigint PRIMARY KEY,\n  parent_id bigint REFERENCES tasks (id) ON DELETE CASCADE,\n  owner_id bigint\n);\nCREATE INDEX tasks_by_owner ON tasks (owner_id, parent_id);",
    quiet: "CREATE TABLE tasks (\n  id bigint PRIMARY KEY,\n  parent_id bigint REFERENCES tasks (id) ON DELETE CASCADE,\n  owner_id bigint\n);\nCREATE INDEX idx_tasks_owner_id_parent_id ON tasks (owner_id, parent_id);",
    found: [
      {
        at: "tasks_by_owner",
        severity: "info",
        title: "tasks_by_owner would be idx_tasks_owner_id_parent_id by this folder's naming",
        check: "SELECT c.relname FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE i.indrelid = 'tasks'::regclass AND c.relname = 'tasks_by_owner';",
        fixed: "CREATE TABLE tasks (\n  id bigint PRIMARY KEY,\n  parent_id bigint REFERENCES tasks (id) ON DELETE CASCADE,\n  owner_id bigint\n);\nCREATE INDEX idx_tasks_owner_id_parent_id ON tasks (owner_id, parent_id);",
      },
    ],
  },
  {
    name: "write-no-where",
    rule: "write-no-where",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nUPDATE users SET active = false;\nDELETE FROM users;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nUPDATE users SET active = false WHERE id = 1;\nDELETE FROM users WHERE id = 1;",
    found: [
      { at: "UPDATE", severity: "warning", title: "This UPDATE has no WHERE, so it changes every row of users" },
      { at: "DELETE", severity: "warning", title: "This DELETE has no WHERE, so it removes every row of users" },
    ],
  },
  {
    name: "equals-null",
    rule: "equals-null",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE email = NULL;\nUPDATE users SET email = NULL WHERE email <> NULL;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE email IS NULL;\nUPDATE users SET email = NULL WHERE email IS NOT NULL;",
    found: [
      {
        at: "= NULL",
        severity: "warning",
        title: "= NULL is never true, so this finds no row",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE email IS NULL;\nUPDATE users SET email = NULL WHERE email <> NULL;",
      },
      {
        at: "<> NULL",
        severity: "warning",
        title: "<> NULL is never true, so this finds no row",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE email = NULL;\nUPDATE users SET email = NULL WHERE email IS NOT NULL;",
      },
    ],
  },
  {
    name: "not-in-nullable",
    rule: "not-in-nullable",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint,\n  state text\n);\nSELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders);",
    found: [{ at: "NOT IN", severity: "warning", title: "NOT IN over orders.user_id, which can be null, finds no row once one of them is null" }],
  },
  {
    // A table the note does not define is said, and not guessed about.
    name: "not-in-nullable-unknown",
    rule: "not-in-nullable",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE id NOT IN (SELECT id FROM users);",
    found: [{ at: "orders", severity: "info", title: "Cannot determine from the note whether orders.user_id can be null, since the note does not define orders" }],
  },
  {
    name: "limit-no-order",
    rule: "limit-no-order",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users LIMIT 10 OFFSET 20;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users ORDER BY id LIMIT 10 OFFSET 20;",
    found: [{ at: "LIMIT", severity: "info", title: "LIMIT with no ORDER BY takes whichever rows come first" }],
  },
  {
    name: "select-star",
    rule: "select-star",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT * FROM users WHERE id = 1;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id, email FROM users WHERE id = 1;\nSELECT count(*) FROM users;\nSELECT id FROM users u WHERE EXISTS (SELECT * FROM users v WHERE v.id = u.id);",
    found: [
      {
        at: "*",
        severity: "info",
        title: "SELECT * takes every column of users, and any added later",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id, email, active FROM users WHERE id = 1;",
      },
    ],
  },
  {
    name: "filter-no-index",
    rule: "filter-no-index",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE INDEX idx_users_email ON users (email);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\nCREATE INDEX idx_orders_state ON orders (state);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
    found: [
      {
        at: "o.user_id",
        severity: "info",
        title: "orders.user_id is joined on, and no index starts with it",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
      {
        at: "u.email",
        severity: "info",
        title: "users.email is filtered on, and no index starts with it",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE INDEX idx_users_email ON users (email);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
      {
        at: "o.state",
        severity: "info",
        title: "orders.state is filtered on, and no index starts with it",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_state ON orders (state);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
    ],
  },
  {
    name: "filter-no-index-unknown",
    rule: "filter-no-index",
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT amount FROM payments WHERE order_id = $1;",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT email FROM users WHERE id = $1;",
    found: [{ at: "payments", severity: "info", title: "Cannot determine from the note whether an index serves payments.order_id, since the note does not define payments" }],
  },
  {
    name: "plan-row-estimate",
    rule: "plan-row-estimate",
    lang: "json",
    firing: estimatePlan,
    quiet: indexPlan,
    found: [{ at: '"Node Type": "Seq Scan"', severity: "warning", title: "Seq Scan on orders was planned for 11 rows and gave 1,000" }],
  },
  {
    name: "plan-seq-scan-filter",
    rule: "plan-seq-scan-filter",
    lang: "json",
    firing: estimatePlan,
    quiet: indexPlan,
    found: [{ at: '"Node Type": "Seq Scan"', severity: "info", title: "Seq Scan on orders read 100,000 rows to keep 1,000" }],
  },
  {
    // A plan with no ANALYZE holds what was planned, so the scan is told by its filter and no row is counted.
    name: "plan-seq-scan-filter-plain",
    rule: "plan-seq-scan-filter",
    lang: "json",
    firing: plainPlan,
    quiet: memorySortPlan,
    found: [{ at: '"Node Type": "Seq Scan"', severity: "info", title: "Seq Scan on orders reads every row and keeps those where (user_id = 7)" }],
  },
  {
    name: "plan-sort-disk",
    rule: "plan-sort-disk",
    lang: "json",
    firing: sortPlan,
    quiet: memorySortPlan,
    found: [{ at: '"Node Type": "Sort"', severity: "warning", title: "Sort did not fit in memory and wrote 5,848 kB to disk" }],
  },
  {
    // Above 100,000 expected rows the same finding is a warning, and it says the number it went by (M23.4).
    name: "foreign-key-no-index-large",
    rule: "foreign-key-no-index",
    workload: { orders: 2000000, users: 50 },
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);",
    found: [
      {
        at: "REFERENCES users (id)",
        severity: "warning",
        title: "orders.user_id references users and has no index, and this note expects 2,000,000 rows in orders",
        check: "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'orders'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);",
      },
    ],
  },
  {
    // Each column goes by its own table's rows. At 100,000 and under, a finding is the note it was.
    name: "filter-no-index-large",
    rule: "filter-no-index",
    workload: { orders: 100001, users: 100000 },
    firing: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
    quiet: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE INDEX idx_users_email ON users (email);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\nCREATE INDEX idx_orders_state ON orders (state);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
    found: [
      {
        at: "o.user_id",
        severity: "warning",
        title: "orders.user_id is joined on, and no index starts with it, and this note expects 100,001 rows in orders",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
      {
        at: "u.email",
        severity: "info",
        title: "users.email is filtered on, and no index starts with it",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE INDEX idx_users_email ON users (email);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
      {
        at: "o.state",
        severity: "warning",
        title: "orders.state is filtered on, and no index starts with it, and this note expects 100,001 rows in orders",
        fixed: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nCREATE INDEX idx_orders_state ON orders (state);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';",
      },
    ],
  },
];
