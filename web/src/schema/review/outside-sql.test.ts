import { beforeAll, expect, test } from "vitest";
import { loadGrammars } from "../code/index";
import { defaultDialect } from "../dialects";
import { reviewNote } from "./index";

// M36.F2: a fix, a dismissal and a proposal each write SQL, so a finding in an ORM model or a code
// string offers none of them, and a finding in a ```sql block keeps them.

beforeAll(async () => {
  await loadGrammars(["python"]);
});

const shown = (note: string) => reviewNote(note, defaultDialect, {}).map(({ rule, fix, outsideSql }) => [rule, fix === undefined ? "no fix" : "fix", outsideSql === true ? "outside sql" : "in sql"]);

test("a finding in a Prisma model has no fix and is marked outside SQL", () => {
  const note = "```prisma\nmodel User {\n  id Int @id\n}\n\nmodel Post {\n  id       Int  @id\n  authorId Int\n  author   User @relation(fields: [authorId], references: [id])\n}\n```\n";
  expect(shown(note)).toEqual([["foreign-key-no-index", "no fix", "outside sql"]]);
});

test("a finding in a code string has no fix and is marked outside SQL", () => {
  const note = '```python\ncur.execute("SELECT id FROM users WHERE a = NULL ORDER BY id")\n```\n';
  expect(shown(note).filter(([rule]) => rule === "equals-null")).toEqual([["equals-null", "no fix", "outside sql"]]);
});

test("the same findings in a sql block keep their fixes", () => {
  const note = "```sql\nCREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE posts (id int PRIMARY KEY, author_id int REFERENCES users (id));\nSELECT id FROM users WHERE id = NULL ORDER BY id;\n```\n";
  expect(shown(note).filter(([rule]) => rule === "equals-null" || rule === "foreign-key-no-index")).toEqual([
    ["foreign-key-no-index", "fix", "in sql"],
    ["equals-null", "fix", "in sql"],
  ]);
});
