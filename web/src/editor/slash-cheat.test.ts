import { expect, test } from "vitest";
import { cheatSections } from "./cheat-sheet";
import { slashItems } from "./slash";

// The Slash Menu Cheat Sheet lists the menu's own rows, so it shows what each row puts in and never
// a row the menu lacks.

test("the sheet lists every row of the slash menu but AI, with what it puts in", () => {
  const [section] = cheatSections("slash");
  expect(section?.title).toBe("Type / at the start of a line, then");
  expect(section?.rows.map(({ said }) => said)).toEqual(slashItems.filter(({ ai }) => !ai).map(({ title }) => `/${title.toLowerCase()}`));
  expect(section?.rows.find(({ said }) => said === "/table")?.gives).toBe("| … |  |\n| --- | --- |\n|  |  |");
  expect(section?.rows.find(({ said }) => said === "/calc block")?.gives).toBe("```calc\n…\n```");
  expect(section?.rows.find(({ said }) => said === "/mermaid diagram")?.note).toBe("In flavors that read Mermaid");
});
