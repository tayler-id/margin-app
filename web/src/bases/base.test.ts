import { describe, expect, it } from "vitest";
import { parseBase } from "./base";

describe("reading a base", () => {
  it("reads filters as and, or and not lists of tests, nested or written as one string", () => {
    const read = parseBase('filters:\n  and:\n    - file.hasTag("work")\n    - or:\n        - status == "draft"\n        - not:\n            - priority > 2\n');
    expect(read).toMatchObject({ base: { filter: { and: [{ test: 'file.hasTag("work")' }, { or: [{ test: 'status == "draft"' }, { not: [{ test: "priority > 2" }] }] }] } } });
    expect(parseBase('filters: file.inFolder("Projects")\n')).toMatchObject({ base: { filter: { test: 'file.inFolder("Projects")' } } });
    expect(parseBase("views:\n  - type: table\n")).toMatchObject({ base: { filter: null } });
  });

  it("reads each view, joining its filters to the base's with and", () => {
    const read = parseBase('filters: file.hasTag("work")\nproperties:\n  status:\n    displayName: Status\nviews:\n  - type: table\n    name: Open\n    order: [file.name, status]\n    limit: 5\n    filters: status != "done"\n  - type: board\n    name: By status\n    groupBy:\n      property: status\n      direction: ASC\n');
    expect(read).toEqual({
      base: {
        filter: { test: 'file.hasTag("work")' },
        properties: { status: { displayName: "Status" } },
        views: [
          { type: "table", name: "Open", order: ["file.name", "status"], limit: 5, filter: { and: [{ test: 'file.hasTag("work")' }, { test: 'status != "done"' }] } },
          { type: "board", name: "By status", order: ["file.name"], groupBy: "status", filter: { test: 'file.hasTag("work")' } },
        ],
        unsupported: [],
      },
    });
  });

  it("names what it keeps without reading, and the view types it cannot draw", () => {
    const read = parseBase("formulas:\n  ppu: price / pages\nsummaries:\n  x: 1\nviews:\n  - type: cards\n    name: Gallery\n  - type: table\n");
    expect(read).toMatchObject({ base: { unsupported: ["formulas", "summaries", "the cards view Gallery"], views: [{ type: "table", name: "Table" }] } });
  });

  it("gives a table of names when it has no views", () => {
    expect(parseBase("")).toEqual({ base: { filter: null, properties: {}, views: [{ type: "table", name: "Table", order: ["file.name"], filter: null }], unsupported: [] } });
  });

  it("says why when the YAML does not parse or is not a map", () => {
    expect(parseBase("filters: [unclosed\n")).toMatchObject({ problem: expect.stringContaining("does not parse") });
    expect(parseBase("- a list\n")).toEqual({ problem: "A base is a map of filters, properties and views." });
    expect(parseBase("filters:\n  maybe:\n    - x\n")).toEqual({ problem: "A filter is a test, or an and, or or not list of them." });
  });
});
