import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Editor typography", slash menu (U17).
async function open(page: Page, text: string, caret = text.length, profile = "all"): Promise<void> {
  await openEditorPage(page, { noteIds: ["Groceries.md", "Ideas.md"] });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile, selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

/** The note as drawn. Hidden syntax is off here, so that is its text. */
const noteText = (page: Page) =>
  page.evaluate(() => {
    const lines = [...document.querySelectorAll(".cm-line")].map((node) => node.textContent);
    return lines.join("\n");
  });

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const rows = (page: Page) => list(page).locator("li .cm-completionLabel");

const all = ["Heading 1", "Heading 2", "Heading 3", "Bullet list", "Numbered list", "Task", "Quote", "Code block", "Table", "Divider", "Image", "Math block", "Calc block", "SQL block", "HTML block", "Mermaid diagram", "Callout", "Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram", "Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"];

test("/ at the start of a line lists every row, in order", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/");
  await expect(rows(page)).toHaveText(all);
});

test("/ after a space opens the list too", async ({ page }) => {
  await open(page, "Some words ");
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
});

test("typing filters the rows, ignoring case", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/HEAD");
  await expect(rows(page)).toHaveText(["Heading 1", "Heading 2", "Heading 3"]);
});

test("a row with a shortcut shows one keycap per key at its right", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/task");
  await expect(list(page).locator(".keycap")).toHaveText(["⇧", "⌘", "T"]);
  const place = await list(page).locator("li").first().evaluate((node) => {
    const keys = node.querySelector(".cm-slash-keys");
    if (!keys) throw new Error("no keys");
    return node.getBoundingClientRect().right - keys.getBoundingClientRect().right;
  });
  expect(place).toBeLessThanOrEqual(8);
});

for (const [query, typedBefore, result, row] of [
  ["/table", "/table", "|  |  |\n| --- | --- |\n|  |  |", "Table"],
  ["/task", "/task", "- [ ] ", "Task"],
] as const) {
  test(`Enter on ${query} inserts its block, and one ⌘Z puts back the typed text`, async ({ page }) => {
    await open(page, "");
    await page.keyboard.type(query);
    // The list filters as each letter lands, so Enter waits for the row the whole query picks.
    await expect(rows(page).first()).toHaveText(row);
    await page.keyboard.press("Enter");
    await expect(page.locator(".cm-content")).toContainText(result.split("\n")[0]?.trim() ?? "");
    expect(await noteText(page)).toBe(result);
    await page.keyboard.press("Meta+z");
    await expect(page.locator(".cm-line").first()).toHaveText(typedBefore);
    expect(await noteText(page)).toBe(typedBefore);
  });
}

test("the caret lands where typing goes next", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/code");
  await expect(rows(page).first()).toHaveText("Code block");
  await page.keyboard.press("Enter");
  await page.keyboard.type("const a = 1;");
  expect(await noteText(page)).toBe("```\nconst a = 1;\n```");
});

test("a block after text starts on its own line", async ({ page }) => {
  await open(page, "Some words ");
  await page.keyboard.type("/quote");
  await expect(rows(page).first()).toHaveText("Quote");
  await page.keyboard.press("Enter");
  await page.keyboard.type("A quote");
  expect(await noteText(page)).toBe("Some words \n\n> A quote");
});

for (const [name, text, caret] of [
  ["a fence", "```\n\n```", 4],
  ["inline code", "`  `", 2],
  ["an indented code block", "    code ", 9],
  ["front matter", "---\ntitle: \n---\n", 11],
  ["block math", "$$\n\n$$", 3],
  ["inline math", "$a  b$", 3],
] as const) {
  test(`/ inside ${name} types a slash and opens nothing`, async ({ page }) => {
    await open(page, text, caret);
    await page.keyboard.type("/");
    await page.waitForTimeout(150);
    await expect(list(page)).toHaveCount(0);
    await expect(page.locator(".cm-content")).toContainText("/");
  });
}

test("/ in the middle of a word opens nothing", async ({ page }) => {
  await open(page, "and");
  await page.keyboard.type("/");
  await page.waitForTimeout(150);
  await expect(list(page)).toHaveCount(0);
});

test("Mermaid, its diagram templates and Callout are missing from the CommonMark list", async ({ page }) => {
  await open(page, "", 0, "commonmark");
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  const mermaid = ["Mermaid diagram", "Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"];
  await expect(rows(page)).toHaveText(all.filter((title) => title !== "Callout" && !mermaid.includes(title)));
});

test("Esc closes the list and keeps the typed text", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/tab");
  await expect(rows(page).first()).toHaveText("Table");
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  expect(await noteText(page)).toBe("/tab");
});

test("every row is one height, with or without keycaps", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  const heights = await list(page).locator("li").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
});

test("the chosen row sits on the neutral chosen surface", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/");
  const chosen = list(page).locator("li[aria-selected]");
  const [red, green, blue] = (await chosen.evaluate((node) => getComputedStyle(node).backgroundColor)).match(/[\d.]+/g)?.map(Number) ?? [];
  expect([red, green]).toEqual([blue, blue]);
});

test("a query that matches nothing closes the list and leaves the text", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/usr");
  await expect(list(page)).toHaveCount(0);
  expect(await noteText(page)).toBe("/usr");
});

test("[[ still opens its own list beside the slash menu", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("[[Gro");
  await expect(rows(page).first()).toHaveText("Groceries");
  await expect(list(page).locator(".keycap")).toHaveCount(0);
});

test("Enter on /calc opens a calc block, and a line typed in it shows its answer", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/calc");
  await expect(rows(page)).toHaveText(["Calc block"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("2 + 2");
  await expect(page.locator(".cm-answer")).toHaveText(["4"]);
  // The answer draws inside its line, so the note's text comes from the page's own save.
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe("```calc\n2 + 2\n```");
});
