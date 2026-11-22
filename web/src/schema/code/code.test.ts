import { beforeAll, describe, expect, test } from "vitest";
import { defaultDialect } from "../dialects";
import { parseSchema } from "../parse";
import { reviewNote } from "../review/index";
import {
  codeReadable,
  codeStatements,
  grammarsWanted,
  loadGrammars,
} from "./index";

// M36.6: a string of SQL in a code block is reviewed as SQL (D52).

const fence = (language: string, code: string): string =>
  `# Queries\n\n\`\`\`${language}\n${code}\n\`\`\`\n`;
const queries = (note: string) =>
  codeStatements(note).map((one) =>
    one.kind === "query"
      ? [one.text, note.slice(one.span.from, one.span.to)]
      : [one.kind],
  );

test("a note asks for the grammar of each code block it holds, once, and for none of sql, tsx or prose", async () => {
  expect(
    grammarsWanted(
      "# Q\n\n```sql\nSELECT 1;\n```\n\n```tsx\nconst q = `DELETE FROM t`;\n```\n",
    ),
  ).toEqual([]);
  expect(
    grammarsWanted(
      fence("py", "x = 1") + fence("rb", "y = 2") + fence("python", "z = 3"),
    ),
  ).toEqual(["python", "ruby"]);
  // Before its grammar loads, a block gives no statements, and the page has fetched nothing for it.
  expect(codeStatements(fence("go", "var q = `DELETE FROM users`"))).toEqual(
    [],
  );
});

describe("with the grammars loaded", () => {
  beforeAll(async () => {
    await loadGrammars(["typescript", "javascript", "python", "go", "ruby"]);
  });

  test("each language's SQL string is a query at the string's place, and its other strings are left alone", () => {
    const ts = fence(
      "ts",
      'const q: string = `DELETE FROM users`;\nconst label = "Select a file from the list";',
    );
    expect(queries(ts)).toEqual([["DELETE FROM users", "DELETE FROM users"]]);
    const js = fence(
      "javascript",
      "db.query(`SELECT name FROM users WHERE id = ${id}`);\nconst s = 'hello';",
    );
    expect(queries(js)).toEqual([
      [
        "SELECT name FROM users WHERE id = _____",
        "SELECT name FROM users WHERE id = ${id}",
      ],
    ]);
    const py = fence(
      "python",
      'q = f"UPDATE users SET name = {n}"\nhint = "update your settings"',
    );
    expect(queries(py)).toEqual([
      ["UPDATE users SET name = ___", "UPDATE users SET name = {n}"],
    ]);
    const go = fence(
      "go",
      'package m\n\nvar q = `INSERT INTO users (name) VALUES ($1)`\nvar s = "with care"',
    );
    expect(queries(go)).toEqual([
      [
        "INSERT INTO users (name) VALUES ($1)",
        "INSERT INTO users (name) VALUES ($1)",
      ],
    ]);
    const rb = fence(
      "ruby",
      "q = <<~SQL\n  DELETE FROM users\nSQL\nname = 'DELETE'",
    );
    expect(queries(rb)).toEqual([["DELETE FROM users", "DELETE FROM users"]]);
    // Offsets are the note's own, in UTF-16 code units, after text that takes two of them a character.
    const wide = fence(
      "ts",
      'const café = "😀 ünïcode";\nconst q = `DELETE FROM users`;',
    );
    expect(queries(wide)).toEqual([["DELETE FROM users", "DELETE FROM users"]]);
  });

  test("a string of two statements gives two queries, and a lowercase one reads as SQL too", () => {
    expect(
      queries(fence("py", 'q = """\nSELECT id FROM a;\nselect id from b\n"""')),
    ).toEqual([
      ["SELECT id FROM a;", "SELECT id FROM a;"],
      ["select id from b", "select id from b"],
    ]);
  });

  test("the note Review reads has each SQL string's escapes read as what they stand for and its interpolations blanked, each at its length", () => {
    const note = fence(
      "js",
      'run("DELETE FROM t\\n" + x, `SELECT a FROM t WHERE b = ${b}`, "keep\\n", "SELECT \\"a\\" FROM t\\tWHERE c = \\u00e9");',
    );
    expect(codeReadable(note)).toBe(
      note.replace('t\\n"', 't \n"').replace("${b}", "____").replace('\\"a\\"', ' "a "').replace("t\\tWHERE", "t \tWHERE").replace("\\u00e9", "      "),
    );
  });

  test("a line break written as an escape ends a -- comment, so the WHERE after it counts", () => {
    const note = fence("js", 'db.run("UPDATE users SET a = 1 -- set a\\n WHERE id = 1");');
    expect(reviewNote(note, defaultDialect, {}).map(({ rule }) => rule)).toEqual(["filter-no-index"]);
  });

  test("a string whose table is interpolated cannot name it, so it is left alone", () => {
    for (const note of [fence("py", 'cur.execute(f"SELECT * FROM {table} WHERE id = 1")'), fence("js", "db.run(`UPDATE ${t} SET a = 1`);"), fence("rb", 'conn.exec("DELETE FROM #{t}")')]) {
      expect(codeStatements(note)).toEqual([]);
      expect(reviewNote(note, defaultDialect, {})).toEqual([]);
    }
  });

  test("Review finds a write with no WHERE inside a string of every language, on the verb", () => {
    for (const note of [
      fence("ts", "await sql`DELETE FROM users`;"),
      fence("js", 'db.run("DELETE FROM users");'),
      fence("py", 'cursor.execute("DELETE FROM users")'),
      fence("go", 'db.Exec("DELETE FROM users")'),
      fence("rb", 'conn.exec("DELETE FROM users")'),
    ]) {
      expect(
        reviewNote(note, defaultDialect, {}).map(({ rule, span, title }) => [
          rule,
          note.slice(span.from, span.to),
          title,
        ]),
      ).toEqual([
        [
          "write-no-where",
          "DELETE",
          "This DELETE has no WHERE, so it removes every row of users",
        ],
      ]);
    }
  });

  test("Review's schema model holds a code block's queries in note order beside the sql blocks, and the live check's leaves them out", () => {
    const note =
      '```sql\nCREATE TABLE users (id int PRIMARY KEY);\n```\n\n```py\nq = "SELECT id FROM users"\n```\n';
    expect(
      parseSchema(note, defaultDialect, { code: true }).statements.map((one) => one.kind),
    ).toEqual(["table", "query"]);
    // M36.F4: the check marks schema problems, which a query has none of, and parsing a long block on each keystroke took 33 ms.
    expect(parseSchema(note, defaultDialect).statements.map((one) => one.kind)).toEqual(["table"]);
  });
});
