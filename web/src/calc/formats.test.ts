import { expect, test } from "vitest";
import { evaluate, plainOf, type Env, type LineResult } from "./evaluate";
import { calcTopics, examplesOf, expected, type CalcBox, type CalcExample } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const run = (lines: readonly string[], env: Env) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);
const us: Env = { locale: "en_US", format: { notation: true } };
const german: Env = { locale: "de_DE", format: { notation: true } };

/** A line or answer as a German region writes it: a comma for the decimal point and a point between thousands. A date in digits keeps its points. */
const inGerman = (text: string) =>
  text
    .split(/(\b\d{1,2}\.\d{1,2}\.\d{4}\b)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/(\d)([.,])(?=\d)/g, (_all, digit: string, mark: string) => `${digit}${mark === "," ? "." : ","}`)))
    .join("");

/** The answers a German region writes in its own words and its 24-hour clock, by the answer en_US or en_AU shows. */
const germanWords: Readonly<Record<string, string>> = {
  "3 July": "3. Juli",
  "1 July": "1. Juli",
  "27 December 2018": "27. Dezember 2018",
  "12 February 2020": "12. Februar 2020",
  "22 July 2008": "22. Juli 2008",
  "4 April 2019": "4. April 2019",
  "12 February": "12. Februar",
  "8 August": "8. August",
  "12 July": "12. Juli",
  "1 October": "1. Oktober",
  "14 September": "14. September",
  "7 September": "7. September",
  "24 March": "24. März",
  "13 September": "13. September",
  "28 March": "28. März",
  "29 February 2020": "29. Februar 2020",
  "5 May": "5. Mai",
  "11 June": "11. Juni",
  "2 February 2020": "2. Februar 2020",
  "27 October": "27. Oktober",
  "March 28, 2027": "28. März 2027",
  "Sunday, Mar 12, 2023": "Sonntag, Mär 12, 2023",
  "3 November 2015 at 9:46 pm": "3. November 2015 um 21:46",
  "1:00 am": "01:00",
  "10:00 am": "10:00",
  "8:00 am": "08:00",
  "11:30 pm": "23:30",
  "7:00 pm": "19:00",
  "2:00 am": "02:00",
};

const built: readonly CalcBox[] = ["M14.3", "M14.4", "M14.5", "M14.6", "M14.7", "M14.8", "M14.8b", "M14.9", "M14.9b", "M14.10", "M14.11", "M14.18", "M14.19", "M14.20", "M14.21"];
const everyRow = calcTopics.flatMap(({ examples }) => examples.filter((example) => built.includes(example.box))).map((example) => [example.lines.map(([line]) => line).join(" / "), example] as const);
const envIn = (locale: string, example: CalcExample): Env => ({
  locale,
  format: { notation: true },
  ...(example.now === undefined ? {} : { now: Date.parse(example.now) }),
  ...(example.zone === undefined ? {} : { zone: example.zone }),
  ...(example.draw === undefined ? {} : { random: () => example.draw ?? 0 }),
});

test.each(everyRow)("every built fixture row in de_DE: %s", (_name, example) => {
  const answers = run(example.lines.map(([line]) => inGerman(line)), envIn("de_DE", example));
  expect(answers).toEqual(example.lines.map((row) => germanWords[expected(row)] ?? inGerman(expected(row))));
});

const rows = examplesOf("M14.10").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const);

test.each(rows)("M14.10 fixture in en_US: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line), us)).toEqual(example.lines.map(expected));
});

test.each(rows)("M14.10 fixture in de_DE: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => inGerman(line)), german)).toEqual(example.lines.map((row) => inGerman(expected(row))));
});

test("a German region reads 1.500,25 as fifteen hundred and a quarter, and writes it back the same way", () => {
  expect(run(["1.500,25 + 1", "0,1 + 0,2", "1,5 * 2"], german)).toEqual(["1.501,25", "0,3", "3"]);
});

test("Settings' decimal places round every answer, and notation off writes large answers in full", () => {
  expect(run(["1/3", "2/3", "300,000"], { locale: "en_US", format: { notation: false, places: 2 } })).toEqual(["0.33", "0.67", "300,000"]);
});

test("money keeps the places a rounding asks for, and hex, bin, oct and int read and write bases", () => {
  expect(run(["$1,234.567 to 1 dp", "oct(64)", "int(-7.9)", "255 in hex", "1e3 in sci"], us)).toEqual(["$1,234.6", "0o100", "-7", "0xff", "1e3"]);
});

test("money rounds to its currency's own places, so yen show none", () => {
  expect(run(["¥1,000 / 3", "$10 / 3", "¥1,000 / 3 to 2 dp"], us)).toEqual(["¥333", "$3.33", "¥333.33"]);
});

test("a base takes a whole plain number and puts the sign first, and sci keeps a unit", () => {
  expect(run(["-255 in hex", "2.5 in hex", "$255 in hex", "5 km in hex", "1.5e3 kg in sci", "5.3e-2 + 1"], us)).toEqual(["-0xff", "", "", "", "1.5e3 kg", "1.053"]);
});

test("a percentage rounds in its own places", () => {
  expect(run(["1/3 as % to 1 dp", "12.3456% to 2 dp"], us)).toEqual(["33.3%", "12.35%"]);
});

test("a French region reads groups typed with a space or pasted with its narrow space, and writes the narrow space", () => {
  expect(run(["1 234,5 + 1", "1 234,5 * 2", "5 300.5"], { locale: "fr_FR", format: { notation: false } })).toEqual(["1 235,5", "2 469", ""]);
  expect(run(["5 300.5", "1234 567 + 1"], us)).toEqual(["5,300.5", ""]);
});

test("an ordinal after nearest is a fraction of one, so a sixteenth rounds to 9/16, and an ordinal date reads as its day", () => {
  expect(run(["0.534 to nearest 16th", "7.3 to nearest 4th", "1.26 rounded to nearest 2nd"], us)).toEqual(["9/16", "7 1/4", "1 1/2"]);
  expect(run(["June 12th + 3 weeks", "the 3rd item costs $5"], { ...us, now: Date.parse("2026-11-09T12:00:00Z"), zone: "UTC" })).toEqual(["July 3", "$5.00"]);
});

test("the Mac's own marks, which System Settings may set apart from the region, win over the region's", () => {
  expect(run(["1.500,5 + 1", "2 * 3,25"], { locale: "en-US", format: { notation: true }, marks: { group: ".", decimal: "," } })).toEqual(["1.501,5", "6,5"]);
});

test("a plain answer drops separators, units, notation and bases, and keeps the region's decimal mark", () => {
  const lines = ["$1,850", "1.7M + 0", "5 km", "50%", "255 in hex", "1/3", "2,5 * 1", "today"];
  const plain = (env: Env) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map((result) => (result.kind === "answer" ? plainOf(result.value, env) : ""));
  expect(plain(us).slice(0, 6)).toEqual(["1850", "1700000", "5", "50", "255", "0.3333333333"]);
  expect(plain(german)[6]).toBe("2,5");
  expect(plain({ ...us, now: Date.parse("2026-11-09T12:00:00Z"), zone: "UTC" })[7]).toBe("November 9");
});

test("a number past the largest SI symbol shows in scientific notation with four significant digits", () => {
  expect(run(["2^100", "5 * 10^15", "999T + 0"], us)).toEqual(["1.268e30", "5e15", "999T"]);
});
