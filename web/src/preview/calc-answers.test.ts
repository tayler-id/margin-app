// @vitest-environment happy-dom
import { expect, test } from "vitest";
import type { CalcRegion } from "../bridge/protocol";
import { sheetOf } from "../editor/answers";
import { createMarkdown } from "../flavors/profiles";
import { annotateAnswers, renderWithLines } from "./calc-answers";

const us: CalcRegion = { locale: "en-US", timeZone: "UTC", decimal: ".", group: "," };

// DOMPurify under happy-dom drops a leading paragraph's tag, so these tests skip it; the Playwright
// tests in preview.spec.ts and export.spec.ts run the sanitized path in WebKit.
function rendered(text: string): HTMLElement {
  const root = document.createElement("article");
  renderWithLines(createMarkdown("all"), text, root, (html) => html);
  annotateAnswers(root, sheetOf(text, us));
  return root;
}

const rows = (root: Element) => [...root.querySelectorAll(".calc-row")].map((row) => [row.querySelector(".calc-text")?.textContent ?? "", row.querySelector(".calc-answer")?.textContent ?? ""]);

test("a calc fence shows its lines with their answers in a second column, and other fences stay code", () => {
  const root = rendered("Intro words\n\n```calc\nrent = $1,850\nrent * 2\nnot math\n30 EUR to AED\n```\n\n```js\nlet a = 1 + 2\n```\n");
  expect(rows(root)).toEqual([
    ["rent = $1,850", "$1,850"],
    ["rent * 2", "$3,700.00"],
    ["not math", ""],
    ["30 EUR to AED", "no EUR rate"],
  ]);
  expect([...root.querySelectorAll(".calc-answer.calc-reason")].map((cell) => cell.textContent)).toEqual(["no EUR rate"]);
  expect(root.querySelector("pre code.language-js")?.textContent).toBe("let a = 1 + 2\n");
  expect(root.querySelector("code.language-calc")).toBeNull();
});

test("in a calc note each answer sits at the right of its source line, through paragraphs and list items", () => {
  const root = rendered("---\ncalc: true\n---\n# Trip Costs\nAirfares $420 × 2 flights\nHotel $150 × 4 nights\n\n- Meals $65 × 4 days\n- a packing list\n");
  expect(rows(root)).toEqual([
    ["Airfares $420 × 2 flights", "$840.00"],
    ["Hotel $150 × 4 nights", "$600.00"],
    ["Meals $65 × 4 days", "$260.00"],
    ["a packing list", ""],
  ]);
  expect(root.querySelector("h1")?.textContent).toBe("Trip Costs");
});

test("in a calc note a list item that holds a nested list shows its own line's answer, and the nested items theirs", () => {
  const root = rendered("---\ncalc: true\n---\nWords\n\n- Rent $1,000 × 2\n  - Fee $5 × 3\n    - Tip $1 × 2\n- Food $10 × 2\n");
  expect(rows(root)).toEqual([
    ["Words", ""],
    ["Rent $1,000 × 2", "$2,000.00"],
    ["Fee $5 × 3", "$15.00"],
    ["Tip $1 × 2", "$2.00"],
    ["Food $10 × 2", "$20.00"],
  ]);
  expect([...root.querySelectorAll("li > ul > li > ul > li")].map((item) => item.textContent)).toEqual(["Tip $1 × 2$2.00"]);
  // A loose list's items hold paragraphs, which show the answers, so the item adds no row of its own.
  expect(rows(rendered("---\ncalc: true\n---\nWords\n\n- Rent $1,000 × 2\n\n- Food $10 × 2\n"))).toEqual([
    ["Words", ""],
    ["Rent $1,000 × 2", "$2,000.00"],
    ["Food $10 × 2", "$20.00"],
  ]);
});

test("outside a calc note, a paragraph with numbers is left as written", () => {
  const root = rendered("Groceries 2 + 2\nRent 1,850\n");
  expect(rows(root)).toEqual([]);
  expect(root.querySelector("p")?.textContent).toBe("Groceries 2 + 2\nRent 1,850");
});

test("a second pass after an edit elsewhere brings each answer up to date without splitting a line twice", () => {
  const before = "---\ncalc: true\n---\nrate = $10\nrate * 3\n";
  const root = rendered(before);
  const after = "---\ncalc: true\n---\nrate = $20\nrate * 3\n";
  annotateAnswers(root, sheetOf(after, us));
  expect(rows(root)).toEqual([
    ["rate = $10", "$20"],
    ["rate * 3", "$60.00"],
  ]);
});
