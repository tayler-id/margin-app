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

test("an evaluation that starts again at the edited line gives the answers a whole new evaluation gives", () => {
  const start = note(
    "rate = $10",
    "EUR = 1.10 USD",
    "1 sprint = 2 weeks",
    "rate * 3",
    "prev + 1",
    "€10 in USD",
    "3 sprints in days",
    "",
    "$5",
    "$7",
    "total",
    "---",
    "rate * 2",
    "fee = $4",
    "fee * 2",
  );
  const lines = start.split("\n");
  const edits: readonly (readonly [number, string | null])[] = [
    [3, "rate = $20"],
    [4, "EUR = 1.30 USD"],
    [5, "1 sprint = 3 weeks"],
    [12, "$6"],
    [14, "fee"],
    [16, "fee = $5"],
    [7, null],
    [10, "$5\n$8"],
    [17, "fee * 3\nfee * 4"],
    [0, "---\ncalc: true\n---\n# Heading"],
    // One plain line, read again with the lines that read it through prev and the total below it.
    [6, "rate * 4"],
    [7, "prev + 5"],
    [8, "€20 in USD"],
    [9, "4 sprints in days"],
    [11, "$9"],
    [13, "average"],
    [15, "rate * 5"],
    [17, "words"],
    [6, "+ 2"],
  ];
  const texts = (sheet: ReturnType<typeof sheetOf>) => [...sheet.answers].map(([line, answer]) => `${line} ${answer.text}`);
  for (const [line, replacement] of edits) {
    const before = sheetOf(start, us);
    const edited = [...lines.slice(0, line), ...(replacement === null ? [] : [replacement]), ...lines.slice(line + 1)].join("\n");
    expect(texts(sheetOf(edited, us, "", { sheet: before, from: line })), `line ${line}`).toEqual(texts(sheetOf(edited, us)));
  }
  // Another region reads every line again, as each answer is written in its marks.
  const german: CalcRegion = { locale: "de-DE", timeZone: "UTC", decimal: ",", group: "." };
  const edited = [...lines.slice(0, 6), "rate * 4,5", ...lines.slice(7)].join("\n");
  expect(texts(sheetOf(edited, german, "", { sheet: sheetOf(start, us), from: 6 }))).toEqual(texts(sheetOf(edited, german)));
});

test("a declaration that reads the edited line through prev or a total passes its new value to the lines below", () => {
  const texts = (sheet: ReturnType<typeof sheetOf>) => [...sheet.answers].map(([line, answer]) => `${line} ${answer.text}`);
  const cases: readonly (readonly [readonly string[], number, string, string])[] = [
    [["5", "x = prev * 2", "x + 1"], 3, "20%", "5 1.4"],
    [["5", "x = prev * 2", "x + 1"], 3, "$5", "5 $11.00"],
    [["5", "x = prev * 2", "x + 1"], 3, "3 m", "5 7 m"],
    [["$5", "total", "y = prev * 2", "y + 1"], 3, "$6", "6 $13.00"],
  ];
  for (const [lines, line, replacement, last] of cases) {
    const start = note(...lines);
    const edited = note(...lines.map((text, index) => (index === line - 3 ? replacement : text)));
    const incremental = texts(sheetOf(edited, us, "", { sheet: sheetOf(start, us), from: line }));
    expect(incremental, `${lines.join(" / ")} with ${replacement}`).toEqual(texts(sheetOf(edited, us)));
    expect(incremental.at(-1)).toBe(last);
  }
});

test("over 2,000 seeded single-line edits, starting again at the edit answers what a whole new evaluation answers", () => {
  const pool = ["5", "x = prev * 2", "x + 1", "20%", "$5", "3 m", "total", "+ 1", "prev * 3", "y = x + 2", "y * 2", "EUR = 1.2 USD", "10 EUR in USD", "", "---", "# Head", "1 sprint = 2 weeks", "2 sprints in days", "average", "words only", "fee = $4", "fee * 3", "- 2", "x = 7", "sum"];
  let seed = 7;
  const next = (below: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % below;
  };
  const texts = (sheet: ReturnType<typeof sheetOf>) => [...sheet.answers].map(([line, answer]) => `${line} ${answer.text}`);
  let lines = Array.from({ length: 12 }, () => pool[next(pool.length)] ?? "");
  let before = sheetOf(note(...lines), us);
  for (let edit = 0; edit < 2_000; edit += 1) {
    const at = next(lines.length);
    const edited = lines.map((text, index) => (index === at ? (pool[next(pool.length)] ?? "") : text));
    const after = sheetOf(note(...edited), us, "", { sheet: before, from: at + 3 });
    expect(texts(after), `edit ${edit}: line ${at} of ${lines.join(" / ")} to ${edited[at]}`).toEqual(texts(sheetOf(note(...edited), us)));
    lines = edited;
    before = after;
  }
});

test("a note that never said calc gains its scope when an edit writes the word, even across the edit's edges", () => {
  let state = EditorState.create({ doc: "Prose 2 + 2\n\n```cal\n5 + 5\n```", extensions: answerColumn });
  expect(totalAt(state.doc.toString(), state.doc.length - 6)).toBeNull();
  state = state.update({ changes: { from: state.doc.toString().indexOf("cal") + 3, insert: "c" } }).state;
  expect(footerTotal(state.update({ selection: { anchor: state.doc.toString().indexOf("5 + 5") } }).state)).toEqual({ label: "Total", text: "10" });
});
