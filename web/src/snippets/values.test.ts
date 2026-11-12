import { expect, test } from "vitest";
import { snippetValues } from "./values";

test("the date and time print in the reader's own time zone, with two digits each", () => {
  expect(snippetValues("Plan", new Date(2026, 10, 12, 9, 5))).toEqual({ TITLE: "Plan", DATE: "2026-11-12", TIME: "09:05", CLIPBOARD: "" });
  expect(snippetValues("", new Date(2027, 0, 3, 23, 59))).toEqual({ TITLE: "", DATE: "2027-01-03", TIME: "23:59", CLIPBOARD: "" });
});
