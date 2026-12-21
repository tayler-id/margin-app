import { expect, test } from "vitest";
import { defaultDialect } from "../dialects";
import { dismissEdit } from "./dismiss";
import { reviewedNote } from "./index";
import { placeOf } from "./live";
import { workloadOf } from "./workload";

// M24.394: findings from M23's review that the review passed on.

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";
const apply = (note: string, edit: { from: number; to: number; insert: string } | undefined): string => (edit ? note.slice(0, edit.from) + edit.insert + note.slice(edit.to) : note);
const titles = (note: string, rule: string) => reviewedNote(note, defaultDialect, {}).findings.filter((finding) => finding.rule === rule).map(({ title }) => title);

// M23-P2.2: the reason was recorded against a finding the user never judged.
test("a dismissal answers the finding it was written for, and another finding of its rule in the statement stays", () => {
  const note = fence("CREATE TABLE p (id int PRIMARY KEY);\nCREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id), q int REFERENCES p(id));");
  const first = reviewedNote(note, defaultDialect, {});
  const keyed = first.findings.filter((finding) => finding.rule === "foreign-key-no-index");
  const edit = dismissEdit(note, first.model, keyed[0] ?? first.findings[0]!, "fine here");
  expect(edit?.insert).toBe("-- margin-review: ignore foreign-key-no-index [c.p references p and has no index] fine here\n");
  const after = reviewedNote(apply(note, edit), defaultDialect, {});
  expect(titles(apply(note, edit), "foreign-key-no-index")).toEqual(["c.q references p and has no index"]);
  expect(after.dismissed).toBe(1);
  // A comment written before M24.394, with no finding named, still answers every finding of its rule.
  expect(titles(note.replace("CREATE TABLE c", "-- margin-review: ignore foreign-key-no-index fine\nCREATE TABLE c"), "foreign-key-no-index")).toEqual([]);
});

// M23-P3.6: a CRLF note got a bare line feed, and a comment above a shared line covered both statements.
test("a dismissal writes the note's own line end, and one for a statement that shares its line starts that statement on a line of its own", () => {
  const crlf = fence("CREATE TABLE p (id int PRIMARY KEY);\nCREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id));").replace(/\n/g, "\r\n");
  const read = reviewedNote(crlf, defaultDialect, {});
  expect(dismissEdit(crlf, read.model, read.findings[0]!, "")?.insert.endsWith("]\r\n")).toBe(true);
  const shared = fence("CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE p (id int PRIMARY KEY, a int REFERENCES a(id)); CREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id));");
  const found = reviewedNote(shared, defaultDialect, {});
  const forC = found.findings.find((finding) => finding.title.startsWith("c.p"));
  const dismissedC = apply(shared, dismissEdit(shared, found.model, forC!, "fine"));
  expect(titles(dismissedC, "foreign-key-no-index")).toEqual(["p.a references a and has no index"]);
  // A comment above a shared line answers the statement that starts it, and not the one after.
  const above = fence("CREATE TABLE a (id int PRIMARY KEY);\n-- margin-review: ignore foreign-key-no-index\nCREATE TABLE p (id int PRIMARY KEY, a int REFERENCES a(id)); CREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id));");
  expect(titles(above, "foreign-key-no-index")).toEqual(["c.p references p and has no index"]);
});

// M23-P3.1 and P3.2.
test("YAML's 1_000_000 is a million rows, as TOML's is, and a quoted TOML key with a space names one table", () => {
  expect(workloadOf("---\nworkload:\n  orders: 1_000_000\n---\n").get("orders" as never)).toBe(1000000);
  expect(workloadOf('+++\n[workload]\n"My T" = 5\n+++\n').get("My T" as never)).toBe(5);
});

// M23-P3.3 and P3.5.
test("a quoted table name with a dot is one name in a finding's title and its fix, and a fix's index name keeps within PostgreSQL's 63", () => {
  const dotted = reviewedNote(fence('CREATE TABLE "a.b" (id int PRIMARY KEY, p int);\nSELECT * FROM "a.b" WHERE p = 1;'), defaultDialect, {}).findings.find((finding) => finding.rule === "filter-no-index");
  expect(dotted?.title).toBe('"a.b".p is filtered on, and no index starts with it');
  expect(dotted?.fix?.[0]?.insert).toBe('\nCREATE INDEX idx_a_b_p ON "a.b" (p);');
  const schemed = reviewedNote(fence('CREATE TABLE app."a.b" (id int PRIMARY KEY, p int);\nSELECT * FROM app."a.b" WHERE p = 1;'), defaultDialect, {}).findings.find((finding) => finding.rule === "filter-no-index");
  expect(schemed?.title).toBe('app."a.b".p is filtered on, and no index starts with it');
  const long = `t_${"x".repeat(40)}`;
  const named = reviewedNote(fence(`CREATE TABLE p (a int, b int, PRIMARY KEY (a, b));\nCREATE TABLE ${long} (id int PRIMARY KEY, first_reference int, second_reference int, FOREIGN KEY (first_reference, second_reference) REFERENCES p (a, b));`), defaultDialect, {}).findings.find((finding) => finding.rule === "foreign-key-no-index");
  const index = /CREATE INDEX (\S+) ON/.exec(named?.fix?.[0]?.insert ?? "")?.[1] ?? "";
  expect(index.length).toBe(63);
  // 54 characters of the name, then an underscore and eight hex digits of its hash.
  expect(index.startsWith(`idx_${long}_first_r_`)).toBe(true);
  expect(/_[0-9a-f]{8}$/.test(index)).toBe(true);
});

// M23-P3.8: Review said there was nothing to raise, and nothing said why.
test("a statement that runs into the next for want of a semicolon is named by its line", () => {
  expect(reviewedNote(fence("CREATE TABLE p (id int PRIMARY KEY)\nCREATE TABLE c (id int PRIMARY KEY, p int REFERENCES p(id));"), defaultDialect, {}).unended).toBe(2);
  expect(reviewedNote(fence("CREATE TABLE p (id int PRIMARY KEY);\nCREATE TABLE c (id int PRIMARY KEY);"), defaultDialect, {}).unended).toBeUndefined();
});

// M23-P3.7: a plan was left out for an edit anywhere in the note.
test("a statement sent for its plan is found where it was, or at the one place its text moved to", () => {
  expect(placeOf("ab SELECT 1; SELECT 1;", "SELECT 1;", 13)).toEqual({ from: 13, to: 22 });
  expect(placeOf("abc SELECT 1;", "SELECT 1;", 3)).toEqual({ from: 4, to: 13 });
  expect(placeOf("abc SELECT 1; SELECT 1;", "SELECT 1;", 3)).toBeUndefined();
  expect(placeOf("SELECT 2;", "SELECT 1;", 0)).toBeUndefined();
});
