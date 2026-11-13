import { expect, test } from "vitest";
import { defaultDialect } from "./dialects";
import type { Span } from "./model";
import { capped, describe, nameAt } from "./names";
import { parseSchema } from "./parse";

const note = `\`\`\`sql
CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  team_id bigint REFERENCES teams (id) ON DELETE CASCADE
);
CREATE TABLE teams (
  id bigint,
  name varchar(80) DEFAULT 'x',
  PRIMARY KEY (id)
);
CREATE INDEX idx_users_email ON users (email);
ALTER TABLE users ADD COLUMN age int;
\`\`\`
`;

/** A span as its line in the note and the text it covers, such as "7:teams". */
const shown = (text: string) => (span: Span | null): string | null => (span ? `${text.slice(0, span.from).split("\n").length}:${text.slice(span.from, span.to)}` : null);

/** What is named one character into the word `word` on line `line`, with its spans shown as line and text. */
function named(line: number, word: string, text = note) {
  const lines = text.split("\n");
  const column = (lines[line - 1] ?? "").indexOf(word);
  if (column < 0) throw new Error(`no ${word} on line ${line}`);
  const pos = lines.slice(0, line - 1).join("\n").length + 1 + column + 1;
  const found = nameAt(parseSchema(text, defaultDialect), pos);
  const show = shown(text);
  return found && { ...describe(found.target), at: show(found.span), definition: show(found.definition), references: found.references.map(show) };
}

test("a table's name, where it is defined or used, gives its columns and types, its definition and every use", () => {
  const users = { title: "users", lines: ["id uuid", "email text", "team_id bigint", "age int"], definition: "2:users", references: ["2:users", "12:users", "13:users"] };
  expect(named(2, "users")).toEqual({ ...users, at: "2:users" });
  expect(named(12, "users (")).toEqual({ ...users, at: "12:users" });
  expect(named(13, "users")).toEqual({ ...users, at: "13:users" });
  expect(named(5, "teams")).toEqual({ title: "teams", lines: ["id bigint", "name varchar(80)"], at: "5:teams", definition: "7:teams", references: ["5:teams", "7:teams"] });
});

test("a column's name gives its type and each constraint on it, its definition and every use", () => {
  expect(named(5, "id)")).toEqual({ title: "teams.id", lines: ["bigint", "PRIMARY KEY"], at: "5:id", definition: "8:id", references: ["5:id", "8:id", "10:id"] });
  expect(named(12, "email)")).toEqual({ title: "users.email", lines: ["text", "NOT NULL", "UNIQUE"], at: "12:email", definition: "4:email", references: ["4:email", "12:email"] });
  expect(named(5, "team_id")).toEqual({ title: "users.team_id", lines: ["bigint", "REFERENCES teams (id) ON DELETE CASCADE"], at: "5:team_id", definition: "5:team_id", references: ["5:team_id"] });
  expect(named(9, "name")).toMatchObject({ title: "teams.name", lines: ["varchar(80)", "DEFAULT 'x'"] });
  expect(named(3, "id")).toEqual({ title: "users.id", lines: ["uuid", "PRIMARY KEY"], at: "3:id", definition: "3:id", references: ["3:id"] });
  expect(named(13, "age")).toEqual({ title: "users.age", lines: ["int"], at: "13:age", definition: "13:age", references: ["13:age"] });
});

test("a key of several columns is written out with all of them", () => {
  const text = "```sql\nCREATE TABLE m (\n  a int,\n  b int NOT NULL,\n  PRIMARY KEY (a, b),\n  UNIQUE (b, a),\n  FOREIGN KEY (a, b) REFERENCES n (x, y) ON UPDATE RESTRICT\n);\nCREATE TABLE n (x int, y int);\n```\n";
  expect(named(3, "a", text)).toMatchObject({ title: "m.a", lines: ["int", "PRIMARY KEY (a, b)", "UNIQUE (b, a)", "REFERENCES n (x, y) ON UPDATE RESTRICT"], references: ["3:a", "5:a", "6:a", "7:a"] });
  expect(named(7, "y)", text)).toMatchObject({ title: "n.y", lines: ["int"], definition: "9:y", references: ["7:y", "9:y"] });
});

test("nothing is named by a keyword, a type, an index's own name, a blank, or a table the note does not have", () => {
  const text = `${note}\n\`\`\`sql\nCREATE TABLE logs (user_id uuid REFERENCES nowhere (id));\n\`\`\`\n`;
  const at = (line: number, word: string) => named(line, word, text);
  expect([at(2, "CREATE"), at(3, "uuid"), at(12, "idx_users_email"), at(4, " text"), at(17, "nowhere"), at(17, "id)")]).toEqual([null, null, null, null, null, null]);
  expect(at(17, "user_id")).toMatchObject({ title: "logs.user_id", lines: ["uuid", "REFERENCES nowhere (id)"] });
  // A column its table does not have names nothing, and is not taken for the table.
  const missing = "```sql\nCREATE TABLE a (x int);\nCREATE TABLE b (y int REFERENCES a (nope));\n```\n";
  expect(named(3, "nope", missing)).toBeNull();
  expect(named(3, "a (", missing)).toMatchObject({ title: "a", lines: ["x int"] });
  // A table the note drops is out of its schema, so its name names nothing, even where it was made.
  const dropped = "```sql\nCREATE TABLE gone (x int);\nDROP TABLE gone;\n```\n";
  expect([named(2, "gone", dropped), named(3, "gone", dropped), named(2, "x", dropped)]).toEqual([null, null, null]);
});

test("a DROP TABLE before the table and a COMMENT ON are uses of its name, and of a column's", () => {
  const text = "```sql\nDROP TABLE IF EXISTS users;\nCREATE TABLE users (id uuid, email text);\nCOMMENT ON TABLE users IS 'People';\nCOMMENT ON COLUMN users.email IS 'Mail';\n```\n";
  expect(named(2, "users", text)).toMatchObject({ title: "users", at: "2:users", definition: "3:users", references: ["2:users", "3:users", "4:users", "5:users"] });
  expect(named(5, "email", text)).toMatchObject({ title: "users.email", at: "5:email", definition: "3:email", references: ["3:email", "5:email"] });
  expect(named(4, "People", text)).toBeNull();
});

test("a long table's lines stop at twelve, the last saying how many more there are", () => {
  const lines = Array.from({ length: 30 }, (_, at) => `c${at} int`);
  expect(capped(lines)).toEqual([...lines.slice(0, 11), "and 19 more"]);
  expect(capped(lines.slice(0, 12))).toEqual(lines.slice(0, 12));
  expect(capped(lines.slice(0, 13))).toEqual([...lines.slice(0, 11), "and 2 more"]);
});
