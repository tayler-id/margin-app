import { expect, test } from "vitest";
import { countsLine, runSpec } from "./spec-runner";

test("runSpec counts the examples that render to their HTML and keeps the rest with what came out", () => {
  const a = { number: 1, section: "A", chapter: "A", markdown: "a\n", html: "<p>a</p>\n" };
  const b = { number: 2, section: "B", chapter: "B", markdown: "b\n", html: "<p>b</p>\n" };
  const result = runSpec([a, b], (markdown) => (markdown === "a\n" ? "<p>a</p>\n" : "<p>B</p>\n"));
  expect(result).toEqual({ total: 2, passed: 1, failures: [{ example: b, actual: "<p>B</p>\n" }] });
  expect(countsLine("Sample", result)).toBe("Sample: 1 of 2 examples pass");
});

test("an example whose HTML is <IGNORE> passes as long as rendering does not throw", () => {
  const ignored = { number: 1, section: "A", chapter: "A", markdown: "(_A_@_.A\n", html: "<IGNORE>\n" };
  expect(runSpec([ignored], () => "<p>anything</p>\n").passed).toBe(1);
  expect(() => runSpec([ignored], () => { throw new Error("crash"); })).toThrow("crash");
});
