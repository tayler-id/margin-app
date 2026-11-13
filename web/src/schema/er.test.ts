import { expect, test } from "vitest";
import { erDiagramOf } from "./er";

const lines = (...text: string[]): string => text.join("\n");

test("two tables and the foreign key between them: types with their sizes, keys marked, and one orders row to exactly one user", () => {
  const sql = lines(
    "CREATE TABLE users (",
    "  id uuid PRIMARY KEY,",
    "  email text NOT NULL UNIQUE",
    ");",
    "CREATE TABLE orders (",
    "  id uuid PRIMARY KEY,",
    "  user_id uuid NOT NULL REFERENCES users (id),",
    "  total numeric(10, 2) NOT NULL",
    ");",
  );
  expect(erDiagramOf(sql)).toBe(
    lines(
      "erDiagram",
      '  "users" {',
      "    uuid id PK",
      "    text email UK",
      "  }",
      '  "orders" {',
      "    uuid id PK",
      "    uuid user_id FK",
      "    numeric(10,2) total",
      "  }",
      '  "users" ||--o{ "orders" : "user_id"',
    ),
  );
});

test("the cardinality of each end comes from NOT NULL and UNIQUE on the key's own columns", () => {
  const sql = lines(
    "CREATE TABLE people (id bigint PRIMARY KEY, boss_id bigint REFERENCES people (id));",
    "CREATE TABLE passports (person_id bigint NOT NULL UNIQUE REFERENCES people (id), number text);",
    "CREATE TABLE desks (id bigint PRIMARY KEY, person_id bigint UNIQUE REFERENCES people);",
    "CREATE TABLE members (",
    "  team_id bigint,",
    "  person_id bigint,",
    "  role text,",
    "  PRIMARY KEY (team_id, person_id),",
    "  FOREIGN KEY (team_id) REFERENCES teams (id),",
    "  FOREIGN KEY (person_id) REFERENCES people (id)",
    ");",
  );
  expect(erDiagramOf(sql)).toBe(
    lines(
      "erDiagram",
      '  "people" {',
      "    bigint id PK",
      "    bigint boss_id FK",
      "  }",
      '  "passports" {',
      "    bigint person_id FK, UK",
      "    text number",
      "  }",
      '  "desks" {',
      "    bigint id PK",
      "    bigint person_id FK, UK",
      "  }",
      '  "members" {',
      "    bigint team_id PK, FK",
      "    bigint person_id PK, FK",
      "    text role",
      "  }",
      // A boss is optional, and a person can be the boss of many.
      '  "people" |o--o{ "people" : "boss_id"',
      // A passport has exactly one person, and a person at most one passport.
      '  "people" ||--o| "passports" : "person_id"',
      // A desk may have nobody, and a person at most one desk.
      '  "people" |o--o| "desks" : "person_id"',
      // A key column cannot be null, so a member has exactly one team. teams is defined elsewhere.
      '  "teams" ||--o{ "members" : "team_id"',
      '  "people" ||--o{ "members" : "person_id"',
    ),
  );
});

test("names and types Mermaid cannot read bare are quoted its way, and ALTER TABLE and DROP TABLE count", () => {
  const sql = lines(
    'CREATE TABLE "order items" (',
    '  "line no" integer,',
    "  pk integer,",
    "  seen timestamp with time zone,",
    "  price double precision NOT NULL,",
    "  tags text[]",
    ");",
    'ALTER TABLE "order items" ADD COLUMN order_id uuid NOT NULL;',
    'ALTER TABLE "order items" ADD CONSTRAINT fk_items FOREIGN KEY (order_id, pk) REFERENCES public.orders (id, n);',
    "CREATE TABLE orders (id uuid, n integer, UNIQUE (id, n));",
    "CREATE TABLE gone (id int);",
    "DROP TABLE gone;",
  );
  expect(erDiagramOf(sql)).toBe(
    lines(
      "erDiagram",
      '  "order items" {',
      // A name with a blank goes in backticks, and so does a column called pk, which Mermaid reads as a key's mark.
      "    integer `line no`",
      "    integer `pk` FK",
      "    `timestamp with time zone` seen",
      "    `double precision` price",
      "    text[] tags",
      "    uuid order_id FK",
      "  }",
      '  "orders" {',
      "    uuid id",
      "    integer n",
      "  }",
      // public.orders is the orders this block defines, so the line goes to that box. pk can be null, so the order is optional.
      '  "orders" |o--o{ "order items" : "order_id, pk"',
    ),
  );
});

test("a block with no table has no diagram, and a character Mermaid would read as its own is written as a code, so a name shows as it is written", () => {
  expect(erDiagramOf("SELECT * FROM users;")).toBeNull();
  expect(erDiagramOf("CREATE INDEX idx ON users (email);")).toBeNull();
  expect(erDiagramOf("")).toBeNull();
  expect(erDiagramOf("CREATE TABLE gone (id int);\nDROP TABLE gone;")).toBeNull();
  expect(erDiagramOf('CREATE TABLE "50% off" ("a`b" int, "say ""hi""" text REFERENCES "back\\slash");')).toBe(
    lines("erDiagram", '  "50#37; off" {', "    int `a#96;b`", "    text `say #quot;hi#quot;` FK", "  }", '  "back#92;slash" |o--o{ "50#37; off" : "say #quot;hi#quot;"'),
  );
  // Markup in a name is characters. Mermaid checks a label for markup and reads these codes after, so none of it is markup when it is drawn.
  expect(erDiagramOf('CREATE TABLE "<img src=x>" ("a&b" int, "c#lt;d" int, "e:f" int);')).toBe(
    lines("erDiagram", '  "#lt;img src=x#gt;" {', "    int `a#amp;b`", "    int `c#35;lt;d`", "    int `e#58;f`", "  }"),
  );
  // A table with no columns is still a table.
  expect(erDiagramOf("CREATE TABLE empty ();")).toBe(lines("erDiagram", '  "empty" {', "  }"));
});
