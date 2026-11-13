import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M18.5: the user's snippets, from .margin/snippets.json. Native sends the file's text and the
// page reads it.

const file = (snippets: unknown): string => JSON.stringify({ version: 1, snippets });
const yours = file([
  { name: "Signature", trigger: "sig", body: "Best,\n${1:Tayler}" },
  { name: "Select", trigger: "sel", body: "SELECT ${1:*} FROM ${2:t};", scope: { fence: "sql" } },
  { name: "My table", trigger: "table", body: "CREATE TABLE ${1:mine} ();", scope: { fence: "sql" } },
]);

/** Opens a note with the caret at its end and gives a reader of its text. */
async function open(page: Page, text = ""): Promise<() => Promise<string>> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const rows = (page: Page) => list(page).locator("li .cm-completionLabel");
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
const listed = (page: Page) =>
  list(page)
    .locator("ul > *")
    .evaluateAll((nodes) => nodes.map((node) => (node.tagName === "LI" ? (node.querySelector(".cm-completionLabel")?.textContent ?? "") : `[${node.textContent ?? ""}]`)));

test("Tab after a prose snippet's trigger puts it in, and its field is live", async ({ page }) => {
  const text = await open(page, "Thanks. ");
  await receive(page, { type: "snippets", text: yours });
  await page.keyboard.type("sig");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("Thanks. Best,\nTayler");
  expect(await selected(page)).toBe("Tayler");
  await page.keyboard.type("T.");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("Thanks. Best,\nT.");
});

test("before the file arrives the same word is a word, and Tab types a tab", async ({ page }) => {
  const text = await open(page, "sig");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("sig\t");
});

test("a prose snippet is a row under Snippets, ahead of the templates, and its trigger finds it", async ({ page }) => {
  const text = await open(page, "Thanks. ");
  await receive(page, { type: "snippets", text: yours });
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect((await listed(page)).slice(-18)).toEqual(["Callout", "[Diagrams]", "Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram", "[Snippets]", "Signature", "[Templates]", "Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"]);
  await page.keyboard.type("sig");
  await expect(rows(page)).toHaveText(["Signature"]);
  await page.keyboard.press("Enter");
  expect(await text()).toBe("Thanks. Best,\nTayler");
  expect(await selected(page)).toBe("Tayler");
});

test("a snippet for a fence expands in that fence and not in prose", async ({ page }) => {
  const text = await open(page, "sel");
  await receive(page, { type: "snippets", text: yours });
  await page.keyboard.press("Tab");
  expect(await text()).toBe("sel\t");
  await receive(page, { type: "openDocument", id: "Query.md", epoch: 2, text: "```sql\nsel\n```", profile: "all", selection: { anchor: 10, head: 10 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Tab");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe("```sql\nSELECT * FROM t;\n```");
});

test("a user's snippet takes a built-in snippet's trigger in the same scope", async ({ page }) => {
  await open(page);
  await receive(page, { type: "snippets", text: yours });
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 2, text: "```sql\ntable\n```", profile: "all", selection: { anchor: 12, head: 12 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Tab");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe("```sql\nCREATE TABLE mine ();\n```");
});

test("a file that cannot be used says why, drops the user's snippets and keeps the built-in ones", async ({ page }) => {
  const text = await open(page, "sig");
  await receive(page, { type: "snippets", text: yours });
  await receive(page, { type: "snippets", text: file([{ trigger: "sig", body: "x" }]) });
  await expect(page.getByRole("status")).toHaveText("Margin could not use .margin/snippets.json. Snippet 1 needs a name.");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("sig\t");
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 2, text: "```sql\ntable\n```", profile: "all", selection: { anchor: 12, head: 12 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Tab");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe("```sql\nCREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);\n```");
});

test("a file native could not read says why", async ({ page }) => {
  await open(page);
  await receive(page, { type: "snippets", problem: "It is not UTF-8 text." });
  await expect(page.getByRole("status")).toHaveText("Margin could not use .margin/snippets.json. It is not UTF-8 text.");
});

test("a folder with no file clears the last folder's snippets and says nothing", async ({ page }) => {
  const text = await open(page, "sig");
  await receive(page, { type: "snippets", text: yours });
  await receive(page, { type: "snippets" });
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.keyboard.press("Tab");
  expect(await text()).toBe("sig\t");
  await page.keyboard.type(" /");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect((await listed(page)).filter((row) => row.startsWith("["))).toEqual(["[Diagrams]", "[Templates]"]);
});
