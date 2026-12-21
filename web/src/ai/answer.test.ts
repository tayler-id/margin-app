import { expect, test } from "vitest";
import { type AskSource, readAnswer } from "./answer";

const sources: AskSource[] = [
  { id: "Plan.md", heading: "Pricing", text: "## Pricing\n\nPricing tiers\nstart at 9." },
  { id: "Team/Roster.md", text: "Ada writes the code." },
];

test("a quote in the note it names is found", () => {
  expect(readAnswer('It starts at 9 [[Plan#Pricing]] "tiers start at 9".', sources)).toEqual([
    { kind: "text", text: "It starts at 9 " },
    { kind: "citation", note: "Plan", heading: "Pricing", quote: "tiers start at 9", found: true },
    { kind: "text", text: "." },
  ]);
});

test("a quote that is not there is not found", () => {
  expect(readAnswer('It starts at 5 [[Plan#Pricing]] "start at 5"', sources)).toEqual([
    { kind: "text", text: "It starts at 5 " },
    { kind: "citation", note: "Plan", heading: "Pricing", quote: "start at 5", found: false },
  ]);
});

test("a quote from a note the user removed is not found", () => {
  expect(readAnswer('[[Roster]] "Ada writes the code."', sources.slice(0, 1))).toEqual([{ kind: "citation", note: "Roster", quote: "Ada writes the code.", found: false }]);
});

test("a quote in another note than the one it names is not found", () => {
  expect(readAnswer('[[Plan]] "Ada writes"', sources)).toEqual([{ kind: "citation", note: "Plan", quote: "Ada writes", found: false }]);
});

test("a note answers to its path or its name, with or without .md", () => {
  for (const name of ["Roster", "Roster.md", "Team/Roster", "Team/Roster.md"]) {
    expect(readAnswer(`[[${name}]] "Ada writes"`, sources)).toEqual([{ kind: "citation", note: name, quote: "Ada writes", found: true }]);
  }
});

test("curly quotes count", () => {
  expect(readAnswer("[[Roster]] “Ada writes”", sources)).toEqual([{ kind: "citation", note: "Roster", quote: "Ada writes", found: true }]);
});

test("a link with no quote stays text", () => {
  expect(readAnswer("See [[Plan]] for more.", sources)).toEqual([{ kind: "text", text: "See [[Plan]] for more." }]);
});

test("an answer with no citations is one part", () => {
  expect(readAnswer("The notes do not say.", sources)).toEqual([{ kind: "text", text: "The notes do not say." }]);
});

test("two citations in a row each check", () => {
  const parts = readAnswer('[[Plan]] "tiers start" [[Roster]] "nobody here"', sources);
  expect(parts.filter((part) => part.kind === "citation").map((part) => (part as { found: boolean }).found)).toEqual([true, false]);
});

// M26-P3-1: a quote of one word is in nearly any note, so it proves nothing, and a word is found whole.
test("a quote of one word, or one that is only part of a word in the note, is not found", () => {
  expect(readAnswer('Yes [[Plan]] "Pricing".', sources)[1]).toEqual({ kind: "citation", note: "Plan", quote: "Pricing", found: false });
  expect(readAnswer('Yes [[Team/Roster]] "a writes the".', sources)[1]).toEqual({ kind: "citation", note: "Team/Roster", quote: "a writes the", found: false });
  expect(readAnswer('Yes [[Team/Roster]] "Ada writes".', sources)[1]).toEqual({ kind: "citation", note: "Team/Roster", quote: "Ada writes", found: true });
});
