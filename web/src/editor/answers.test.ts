import { expect, test } from "vitest";
import type { CalcRegion } from "../bridge/protocol";
import { EditorState } from "@codemirror/state";
import { answerColumn, footerTotal, plainWithAnswers, sheetOf, withAnswers } from "./answers";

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
  expect(sheetOf("2 + 2\nrent = $5", us)).toEqual({ answers: new Map(), scopes: [], counted: new Map() });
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

const note = (...lines: string[]) => ["---", "calc: true", "---", ...lines].join("\n");
const totalAt = (doc: string, anchor: number, head = anchor) => footerTotal(EditorState.create({ doc, selection: { anchor, head }, extensions: answerColumn }));
const trip = note("# Trip Costs", "Airfares $420 × 2 flights", "Hotel $150 × 4 nights", "Meals $65 × 4 days");

test("the footer totals the caret's scope, or the selected lines under Selection", () => {
  expect(totalAt(trip, trip.length)).toEqual({ label: "Total", text: "$1,700.00" });
  expect(totalAt(trip, trip.indexOf("Hotel"), trip.length)).toEqual({ label: "Selection", text: "$860.00" });
  expect(totalAt(trip, trip.indexOf("Hotel") + 2)).toEqual({ label: "Total", text: "$1,700.00" });
});

test("declarations, a total line and a line read through prev stay out of the footer's total", () => {
  const text = note("rent = $1,850", "food = $420", "rent + food", "$100", "prev * 2", "", "$5", "$7", "total");
  expect(totalAt(text, text.length)).toEqual({ label: "Total", text: "$2,482.00" });
});

test("outside a scope, with nothing counted, or where answers do not add, there is no total", () => {
  const text = "Plain 2 + 2\n\n```calc\n5 km\n3 kg\n```\n\n```calc\nrate = $5\n```";
  expect(totalAt(text, 3)).toBeNull();
  expect(totalAt(text, text.indexOf("3 kg"))).toBeNull();
  expect(totalAt(text, text.indexOf("rate"))).toBeNull();
  const prose = "Words before\n\n```calc\n$5\n$7\n```";
  expect(totalAt(prose, 0)).toBeNull();
  expect(totalAt(prose, prose.indexOf("$7"))).toEqual({ label: "Total", text: "$12.00" });
});

test("the plain text export writes each scope's answers after a bar, none on a declaration or a line that only says why", () => {
  const text = ["# Budget", "Words 2 + 2", "", "```calc", "rent = $1,850", "rent * 2", "30 EUR to AED", "```", "---", "calc: true", "---"].join("\n");
  expect(plainWithAnswers(text)).toBe(["# Budget", "Words 2 + 2", "", "```calc", "rent = $1,850", "rent * 2 | $3,700.00", "30 EUR to AED", "```", "---", "calc: true", "---"].join("\n"));
  const sheet = ["---", "calc: true", "---", "Airfares $420 × 2 flights", "Hotel $150 × 4 nights"].join("\n");
  expect(plainWithAnswers(sheet)).toBe(["---", "calc: true", "---", "Airfares $420 × 2 flights | $840.00", "Hotel $150 × 4 nights     | $600.00"].join("\n"));
});
