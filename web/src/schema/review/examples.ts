import type { ReviewRuleId } from "./rule";

/** What a rule's example is fenced as. A plan is json, and everything else is sql. */
export interface ReviewExample {
  readonly lang: "sql" | "json";
  readonly text: string;
}

const estimate = `[
  {
    "Plan": {
      "Node Type": "Seq Scan",
      "Relation Name": "orders",
      "Plan Rows": 11,
      "Actual Rows": 1000.00,
      "Actual Loops": 1,
      "Filter": "((region = 1) AND (zone = 1))",
      "Rows Removed by Filter": 99000
    }
  }
]`;

const sort = `[
  {
    "Plan": {
      "Node Type": "Sort",
      "Plan Rows": 100000,
      "Actual Rows": 100000.00,
      "Actual Loops": 1,
      "Sort Key": ["note", "id"],
      "Sort Method": "external merge",
      "Sort Space Used": 5848,
      "Sort Space Type": "Disk"
    }
  }
]`;

/**
 * A small piece of SQL, or of a plan, that each rule speaks about (M23.1, M23.5). Explain shows it
 * under the rule's explanation, and the tests hold each one to what its rule says about it. A plan's
 * example is a plan a real PostgreSQL 18.6 printed, cut to the fields its rule reads.
 */
export const reviewExamples: Readonly<Record<ReviewRuleId, ReviewExample>> = {
  "no-primary-key": { lang: "sql", text: "CREATE TABLE events (\n  name text NOT NULL,\n  at timestamptz NOT NULL\n);" },
  "unique-nullable": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text UNIQUE\n);" },
  "foreign-key-no-index": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);" },
  "cascade-depth": { lang: "sql", text: "CREATE TABLE accounts (id bigint PRIMARY KEY);\nCREATE TABLE projects (id bigint PRIMARY KEY, account_id bigint NOT NULL REFERENCES accounts (id) ON DELETE CASCADE);\nCREATE TABLE tasks (id bigint PRIMARY KEY, project_id bigint NOT NULL REFERENCES projects (id) ON DELETE CASCADE);\nCREATE TABLE comments (id bigint PRIMARY KEY, task_id bigint NOT NULL REFERENCES tasks (id) ON DELETE CASCADE);" },
  "mixed-types": { lang: "sql", text: "CREATE TABLE orders (id bigint PRIMARY KEY, user_id uuid NOT NULL);\nCREATE TABLE logins (id bigint PRIMARY KEY, user_id bigint NOT NULL);" },
  "naming-mismatch": { lang: "sql", text: "CREATE TABLE users (\n  id bigint,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);\nCREATE TABLE orders (\n  id bigint,\n  user_id bigint,\n  CONSTRAINT pk_orders PRIMARY KEY (id),\n  CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id),\n  CONSTRAINT orders_user_key UNIQUE (user_id)\n);" },
  "write-no-where": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nUPDATE users SET active = false;\nDELETE FROM users;" },
  "equals-null": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users WHERE email = NULL;\nUPDATE users SET email = NULL WHERE email <> NULL;" },
  "not-in-nullable": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint,\n  state text\n);\nSELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders);" },
  "limit-no-order": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT id FROM users LIMIT 10 OFFSET 20;" },
  "select-star": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nSELECT * FROM users WHERE id = 1;" },
  "filter-no-index": { lang: "sql", text: "CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text,\n  active boolean\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL,\n  state text\n);\nSELECT o.id FROM orders o JOIN users u ON u.id = o.user_id WHERE u.email = $1 AND o.state = 'open';" },
  "plan-row-estimate": { lang: "json", text: estimate },
  "plan-seq-scan-filter": { lang: "json", text: estimate },
  "plan-sort-disk": { lang: "json", text: sort },
};
