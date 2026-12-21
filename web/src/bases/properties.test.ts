import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { propertiesOf, type NoteProperties } from "./properties";

// AppTests/NotePropertiesTests.swift reads the same file, so the two readers agree on each case.
const { cases } = JSON.parse(readFileSync(new URL("./properties-fixtures.json", import.meta.url), "utf8")) as { cases: (NoteProperties & { name: string; text: string })[] };

describe("a note's properties and tags", () => {
  it("has cases to read", () => {
    expect(cases.length).toBeGreaterThanOrEqual(14);
  });

  it.each(cases)("$name", ({ text, properties, tags }) => {
    expect(propertiesOf(text)).toEqual({ properties, tags });
  });
});
