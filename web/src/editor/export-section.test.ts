import { describe, expect, test } from "vitest";
import { sectionFileTitle } from "./export-section";

describe("sectionFileTitle", () => {
  test("a heading that is a plain name stays as written", () => {
    expect(sectionFileTitle("Light and dark")).toBe("Light and dark");
  });

  test("a slash or a colon, which the Mac reads as a folder or a slash, becomes a hyphen", () => {
    expect(sectionFileTitle("Input/output: notes")).toBe("Input-output- notes");
  });

  test("leading dots, which would hide the file, and outer spaces go", () => {
    expect(sectionFileTitle("..Hidden ")).toBe("Hidden");
  });

  test("a heading with nothing left is Section", () => {
    expect(sectionFileTitle("...")).toBe("Section");
  });
});
