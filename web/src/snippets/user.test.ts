import { expect, test } from "vitest";
import { builtinSnippets, triggered } from "./builtin";
import { expandSnippet } from "./expand";
import { parseUserSnippets, snippetsFrom } from "./user";

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };
const file = (snippets: unknown, version: unknown = 1): string => JSON.stringify({ version, snippets });
const problem = (text: string): unknown => {
  const read = parseUserSnippets(text);
  return "problem" in read ? read.problem : read.snippets;
};

test("a good file gives its snippets in order, each with its name, trigger, scope and parsed body", () => {
  const read = parseUserSnippets(
    file([
      { name: "Signature", trigger: "sig", body: "Best,\n${1:Tayler}" },
      { name: "Select", trigger: "sel", body: "SELECT ${1:*} FROM ${2:table};", scope: { fence: "SQL" } },
      { name: "Divider line", body: "---\n", scope: "prose" },
    ]),
  );
  expect(read).toEqual({
    snippets: [
      {
        name: "Signature",
        trigger: "sig",
        scope: "prose",
        parts: [
          { kind: "text", text: "Best,\n" },
          { kind: "field", index: 1, default: "Tayler" },
        ],
      },
      {
        name: "Select",
        trigger: "sel",
        scope: { fence: "sql" },
        parts: [
          { kind: "text", text: "SELECT " },
          { kind: "field", index: 1, default: "*" },
          { kind: "text", text: " FROM " },
          { kind: "field", index: 2, default: "table" },
          { kind: "text", text: ";" },
        ],
      },
      { name: "Divider line", trigger: "", scope: "prose", parts: [{ kind: "text", text: "---\n" }] },
    ],
  });
});

test("a file with no snippets is good and gives none", () => {
  expect(parseUserSnippets(file([]))).toEqual({ snippets: [] });
});

test("a body's line ends are made \\n, so its fields sit where its text is", () => {
  const read = parseUserSnippets(file([{ name: "Two", body: "one\r\n${1:two}" }]));
  expect("snippets" in read && expandSnippet(read.snippets[0]?.parts ?? [], values)).toEqual({
    text: "one\ntwo",
    stops: [
      { index: 1, ranges: [{ from: 4, to: 7 }] },
      { index: 0, ranges: [{ from: 7, to: 7 }] },
    ],
  });
});

test("a file that is not JSON, or not the shape Margin reads, says why", () => {
  expect(problem("{ not json")).toBe("It is not valid JSON.");
  expect(problem("")).toBe("It is not valid JSON.");
  expect(problem("[]")).toBe("It needs a version and a snippets list.");
  expect(problem('"text"')).toBe("It needs a version and a snippets list.");
  expect(problem("null")).toBe("It needs a version and a snippets list.");
  expect(problem(JSON.stringify({ version: 1 }))).toBe("It needs a version and a snippets list.");
  expect(problem(JSON.stringify({ version: 1, snippets: {} }))).toBe("It needs a version and a snippets list.");
  expect(problem(file([], 2))).toBe("Its version is 2, and this Margin reads version 1.");
  expect(problem(JSON.stringify({ snippets: [] }))).toBe("It needs a version and a snippets list.");
});

test("a snippet that is missing a part names the snippet and the part", () => {
  expect(problem(file([{ name: "Good", body: "x" }, { body: "x" }]))).toBe("Snippet 2 needs a name.");
  expect(problem(file([{ name: "  ", body: "x" }]))).toBe("Snippet 1 needs a name.");
  expect(problem(file([{ name: "Signature" }]))).toBe("Snippet 1, Signature, needs a body.");
  expect(problem(file([{ name: "Signature", body: 5 }]))).toBe("Snippet 1, Signature, needs a body.");
  expect(problem(file(["Signature"]))).toBe("Snippet 1 needs a name.");
  expect(problem(file([{ name: "Signature", body: "x", trigger: 5 }]))).toBe("Snippet 1, Signature, has a trigger that is not text.");
  expect(problem(file([{ name: "Signature", body: "x", trigger: "two words" }]))).toBe("Snippet 1, Signature, has a trigger with a space in it.");
});

test("a scope is prose or a fence with a language, and anything else says so", () => {
  expect(problem(file([{ name: "A", body: "x", scope: "sql" }]))).toBe('Snippet 1, A, has a scope that is neither "prose" nor a fence.');
  expect(problem(file([{ name: "A", body: "x", scope: { fence: "" } }]))).toBe('Snippet 1, A, has a scope that is neither "prose" nor a fence.');
  expect(problem(file([{ name: "A", body: "x", scope: { fence: 3 } }]))).toBe('Snippet 1, A, has a scope that is neither "prose" nor a fence.');
  expect(problem(file([{ name: "A", body: "x", scope: null }]))).toBe('Snippet 1, A, has a scope that is neither "prose" nor a fence.');
  expect(problem(file([{ name: "A", body: "x", scope: { fence: "sql", lines: 3 } }]))).toBe('Snippet 1, A, has a scope that is neither "prose" nor a fence.');
});

test("a field Margin does not know is named, so a misspelled one is not lost", () => {
  expect(problem(file([{ name: "Signature", body: "x", triger: "sig" }]))).toBe("Snippet 1, Signature, has a field Margin does not know, triger.");
  expect(problem(JSON.stringify({ version: 1, snippets: [], extra: true }))).toBe("It has a field Margin does not know, extra.");
});

test("a user's snippet takes the trigger of a built-in one in the same scope, and of an earlier one of their own", () => {
  const read = parseUserSnippets(
    file([
      { name: "My table", trigger: "table", body: "CREATE TABLE ${1:t} ();", scope: { fence: "sql" } },
      { name: "First", trigger: "sig", body: "one" },
      { name: "Second", trigger: "sig", body: "two" },
      { name: "Prose table", trigger: "table", body: "| a | b |" },
    ]),
  );
  const all = [...builtinSnippets, ...("snippets" in read ? read.snippets : [])];
  expect(triggered(all, "  table", { fence: "sql" })?.name).toBe("My table");
  expect(triggered(all, "table", "prose")?.name).toBe("Prose table");
  expect(triggered(all, "sig", "prose")?.name).toBe("Second");
  expect(triggered(all, "pk", { fence: "sql" })?.name).toBe("Primary key");
  expect(triggered(builtinSnippets, "  table", { fence: "sql" })?.name).toBe("Table");
});

test("what native sends becomes the user's snippets, or none and a sentence to show", () => {
  const good = file([{ name: "Signature", trigger: "sig", body: "Best" }]);
  expect(snippetsFrom({ text: good })).toEqual({ snippets: [{ name: "Signature", trigger: "sig", scope: "prose", parts: [{ kind: "text", text: "Best" }] }] });
  expect(snippetsFrom({})).toEqual({ snippets: [] });
  expect(snippetsFrom({ text: file([{ body: "x" }]) })).toEqual({ snippets: [], notice: "Margin could not use .margin/snippets.json. Snippet 1 needs a name." });
  expect(snippetsFrom({ problem: "It is not UTF-8 text." })).toEqual({ snippets: [], notice: "Margin could not use .margin/snippets.json. It is not UTF-8 text." });
});
