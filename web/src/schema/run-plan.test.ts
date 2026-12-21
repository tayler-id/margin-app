import { describe, expect, test } from "vitest";
import { connectionOf } from "../flavors/front-matter";
import { classify } from "./classify";
import { planRun, sqlToRun, type QueryTarget } from "./run-plan";

const target = (over: Partial<QueryTarget> = {}): QueryTarget => ({ name: "staging", engine: "sqlite", environment: "development", allowWrites: true, ...over });
const plan = (sql: string, over: Partial<QueryTarget> = {}) => planRun(classify(sql), target(over));

describe("planRun", () => {
  test("a read runs with no sheet, whatever the connection", () => {
    expect(plan("SELECT 1")).toEqual({ kind: "run" });
    expect(plan("SELECT 1", { allowWrites: false, environment: "production" })).toEqual({ kind: "run" });
  });

  test("a block with nothing in it says so", () => {
    expect(plan("-- only a comment\n")).toEqual({ kind: "refused", reason: "This block has nothing to run." });
  });

  test("a write on a read-only connection stops with its reason", () => {
    expect(plan("DELETE FROM notes", { allowWrites: false })).toEqual({ kind: "refused", reason: "staging is read-only, so Margin did not run DELETE on notes." });
  });

  test("the reason names the first statement that would change something", () => {
    expect(plan("SELECT 1; DROP TABLE t; DELETE FROM a", { allowWrites: false })).toEqual({ kind: "refused", reason: "staging is read-only, so Margin did not run DROP TABLE on t." });
  });

  test("an unknown statement runs on a read-only connection, which the database holds to read-only (M27-P3-2)", () => {
    expect(plan("FROBNICATE", { allowWrites: false })).toEqual({ kind: "run" });
  });

  test("a write where writes are on asks, naming each operation and its effect", () => {
    expect(plan("DELETE FROM notes; UPDATE tags SET a = 1")).toEqual({ kind: "ask", operations: ["DELETE on notes", "UPDATE on tags"], effects: "This changes rows, and Margin cannot undo it.", typeName: false });
  });

  test("a schema change says so", () => {
    expect(plan("DROP TABLE t")).toMatchObject({ effects: "This changes the schema, and Margin cannot undo it." });
  });

  test("an unknown statement says Margin cannot tell", () => {
    expect(plan("FROBNICATE")).toMatchObject({ effects: "Margin cannot tell what this does." });
    expect(plan("DELETE FROM a; FROBNICATE")).toMatchObject({ effects: "Margin cannot tell what this does." });
  });

  test("reads in a script stay out of the list of operations", () => {
    expect(plan("SELECT 1; DELETE FROM a")).toMatchObject({ operations: ["DELETE on a"] });
  });

  test("Test asks as Development does, every time", () => {
    expect(plan("DELETE FROM a", { environment: "test" })).toMatchObject({ kind: "ask", typeName: false });
  });

  test("Production asks for the connection's name", () => {
    expect(plan("DELETE FROM a", { environment: "production" })).toMatchObject({ kind: "ask", typeName: true });
  });
});

describe("sqlToRun", () => {
  const note = "Words\n\n```sql\nSELECT 1;\nSELECT 2;\n```\n\nMore\n";
  const at = (text: string): number => note.indexOf(text);

  test("a caret in a block runs the whole block", () => {
    expect(sqlToRun(note, at("SELECT 2"), at("SELECT 2"))).toBe("SELECT 1;\nSELECT 2;\n");
  });

  test("a selection in a block runs only that", () => {
    expect(sqlToRun(note, at("SELECT 2"), at("SELECT 2") + 8)).toBe("SELECT 2");
  });

  test("a caret outside any block runs nothing", () => {
    expect(sqlToRun(note, at("Words"), at("Words"))).toBeUndefined();
    expect(sqlToRun(note, at("More"), at("More"))).toBeUndefined();
  });

  test("a selection past the block's edge runs nothing", () => {
    expect(sqlToRun(note, at("Words"), at("SELECT 2"))).toBeUndefined();
  });
});

describe("connectionOf", () => {
  test("reads the name from YAML and TOML", () => {
    expect(connectionOf("---\nconnection: staging\n---\nBody\n")).toBe("staging");
    expect(connectionOf('+++\nconnection = "staging"\n+++\nBody\n')).toBe("staging");
  });

  test("a note without one has none", () => {
    expect(connectionOf("Body\n")).toBeUndefined();
    expect(connectionOf("---\ntitle: x\n---\n")).toBeUndefined();
    expect(connectionOf("---\nconnection: 12\n---\n")).toBeUndefined();
    expect(connectionOf("---\nconnection: [\n---\n")).toBeUndefined();
  });
});

// M27-P3-2: a read-only connection refused PRAGMA table_info and CALL, which the database itself holds to read-only.
test("on a read-only connection a statement Margin cannot classify runs read-only, and SET and a known write stay refused", () => {
  expect(plan("PRAGMA table_info(books)", { allowWrites: false })).toEqual({ kind: "run" });
  expect(plan("CALL refresh_totals()", { allowWrites: false })).toEqual({ kind: "run" });
  expect(plan("SET search_path = x", { allowWrites: false })).toEqual({ kind: "refused", reason: "staging is read-only, so Margin did not run SET." });
  expect(plan("PRAGMA table_info(books); DELETE FROM books", { allowWrites: false })).toEqual({ kind: "refused", reason: "staging is read-only, so Margin did not run DELETE on books." });
});
