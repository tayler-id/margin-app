import { expect, test } from "vitest";
import { strip } from "./strip";

test("list markers and task boxes come off before a line is read", () => {
  expect(strip("- [ ] Rent 1,850")).toBe("Rent 1,850");
  expect(["* Rent 1,850", "+ Rent 1,850", "1. Rent 1,850", "12) Rent 1,850", "  - [x] Rent 1,850", "- [X] Rent 1,850"].map(strip)).toEqual(Array(6).fill("Rent 1,850"));
});

// D3 strips Markdown before D8 reads a leading operator, so in a note `- 10` is the list item 10.
test("a list marker wins over an operator that would continue the line above", () => {
  expect(["- 10", "+ 10", "* 2"].map(strip)).toEqual(["10", "10", "2"]);
  expect(["-10", "+10", "/ 2", "× 2"].map(strip)).toEqual(["-10", "+10", "/ 2", "× 2"]);
});

test("quote marks come off, nested and with a list inside", () => {
  expect(["> Rent 1,850", "> > Rent 1,850", "> - [x] Rent 1,850", ">Rent 1,850"].map(strip)).toEqual(Array(4).fill("Rent 1,850"));
});

test("emphasis marks come off, and arithmetic and digit separators stay", () => {
  expect(["**Rent** 1,850", "*Rent* 1,850", "__Rent__ 1,850", "_Rent_ 1,850", "Rent **1,850**"].map(strip)).toEqual(Array(5).fill("Rent 1,850"));
  const kept = ["2*3*4", "5 * 3 * 2", "1_000_000 + 2_000", "3 ** 2", "a_b * c", "10*20*", "rate_2_"];
  expect(kept.map(strip)).toEqual(kept);
});

test("inline code goes whole, and links keep their text", () => {
  expect(strip("Server `m5.large` $0.096/hour")).toBe("Server  $0.096/hour");
  expect(strip("[Rent](https://example.test/rent) 1,850")).toBe("Rent 1,850");
  expect(strip("[Rent][lease] 1,850")).toBe("Rent 1,850");
  expect(strip("[[Rent]] 1,850")).toBe("Rent 1,850");
  expect(strip("Rent 1,850[^1]")).toBe("Rent 1,850");
  expect(strip("![chart](chart.png) Rent 1,850")).toBe("chart Rent 1,850");
});

test("a line with no Markdown is left exactly as it was", () => {
  for (const line of ["$128 + $45 // on 10-02-2019", "20% is 500, what is 750", "3 - 2", "-5 + 3", "10 > 3"]) expect(strip(line)).toBe(line);
});
