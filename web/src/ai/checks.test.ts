import { expect, test } from "vitest";
import { readChecks } from "./findings";

const doc = "We ship in May.\nThe owner is Ada.\n";
const check = (item: string, status: string, quote: string) => ({ item, status, quote, explanation: `Why ${item}` });
const reply = (...checks: unknown[]) => JSON.stringify({ checks });

test("an item passing, failing and unsure each keep their status", () => {
  expect(readChecks(reply(check("Names a date", "pass", "ship in May"), check("Names a price", "fail", "We ship in May"), check("Fits the tone", "cannotTell", "")), doc)).toEqual([
    check("Names a date", "pass", "ship in May"),
    check("Names a price", "fail", "We ship in May"),
    check("Fits the tone", "cannotTell", ""),
  ]);
});

test("a pass whose quote is not in the note cannot be told", () => {
  expect(readChecks(reply(check("Names a date", "pass", "ship in June")), doc)).toEqual([check("Names a date", "cannotTell", "ship in June")]);
});

test("a fail whose quote is not in the note cannot be told", () => {
  expect(readChecks(reply(check("Names a date", "fail", "nowhere")), doc)?.[0]?.status).toBe("cannotTell");
});

test("a pass with no quote cannot be told, and a fail with none stands, since a thing missing has no words to quote", () => {
  expect(readChecks(reply(check("Names a date", "pass", ""), check("Names a price", "fail", "")), doc)?.map(({ status }) => status)).toEqual(["cannotTell", "fail"]);
});

test("an item with an unknown status or a missing field is left out", () => {
  expect(readChecks(reply(check("One", "maybe", "We ship"), { item: "Two", status: "pass" }), doc)).toEqual([]);
});

test.each([["not json"], ["{}"], ['{"checks": 1}']])("%j did not parse", (text) => {
  expect(readChecks(text, doc)).toBeNull();
});
