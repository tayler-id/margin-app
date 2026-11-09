import { expect, test } from "vitest";
import type { CalcRegion } from "../bridge/protocol";
import { sheetOf, withAnswers } from "./answers";

const us: CalcRegion = { locale: "en-US", timeZone: "UTC", decimal: ".", group: "," };
const fence = (...lines: string[]) => ["```calc", ...lines, "```"].join("\n");
const shown = (text: string, region = us) => Object.fromEntries([...sheetOf(text, region).answers].map(([line, answer]) => [line, answer.text]));

test("each answered line of a scope has its answer by line index, and lines outside have none", () => {
  const text = `2 + 2\n${fence("rent = $1,850", "rent * 2", "words", "30 EUR to AED")}\n9 * 9`;
  expect(shown(text)).toEqual({ 2: "$1,850", 3: "$3,700.00", 5: "no EUR rate" });
  const missing = sheetOf(text, us).answers.get(5);
  expect(missing?.reason).toBe(true);
  expect(sheetOf(text, us).answers.get(3)).toEqual({ text: "$3,700.00", plain: "3700", title: "$3,700.00", reason: false });
});

test("a scope's column is as wide as its widest answer, held between 8 and 30 characters", () => {
  const text = `${fence("2 + 2")}\n${fence("1234567 * 1000")}\n${fence("March 12, 2023 as EEEE, MMMM d, yyyy, EEEE MMMM")}`;
  expect(sheetOf(text, us).scopes.map(({ width }) => width)).toEqual([8, 8, 30]);
  expect(sheetOf(fence("March 12, 2023 as EEEE, MMMM d", "2 + 2"), us).scopes.map(({ width }) => width)).toEqual([16]);
});

test("a note with no calc scope has no answers, and a region WebKit cannot read falls back to en-US", () => {
  expect(sheetOf("2 + 2\nrent = $5", us)).toEqual({ answers: new Map(), scopes: [] });
  expect(shown(fence("1500.5 + 1", "March 12, 2023 as EEEE"), { locale: "not a tag", timeZone: "Nowhere/Else", decimal: ".", group: "," })).toEqual({ 1: "1,501.5", 2: "Sunday" });
  expect(shown(fence("1.500,5 + 1"), { locale: "en-US", timeZone: "UTC", decimal: ",", group: "." })).toEqual({ 1: "1.501,5" });
});

test("an answer converted at the snapshot's rates says so on hover", () => {
  const answer = sheetOf(fence("10 EUR in USD"), us).answers.get(1);
  expect(answer?.title).toMatch(/^\$\d+\.\d\d, at the exchange rates of \d{4}-\d{2}-\d{2}$/);
});

test("Copy with Answers lines the bars up after the longest answered line and leaves other lines as they are", () => {
  const answer = (text: string, reason = false) => ({ text, plain: "", title: text, reason });
  expect(withAnswers([{ text: "rent = $1,850", answer: answer("$1,850") }, { text: "a note" }, { text: "rent + 5", answer: answer("$1,855.00") }, { text: "30 EUR to AED", answer: answer("no EUR rate", true) }])).toBe(
    ["rent = $1,850 | $1,850", "a note", "rent + 5      | $1,855.00", "30 EUR to AED"].join("\n"),
  );
});
