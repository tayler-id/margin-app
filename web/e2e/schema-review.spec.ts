import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M23.5: Review lists what the review rules find in the note, over the editor, by group. Enter
// goes to a finding, Explain opens its rule's words and example under it, Copy Check sends its
// query to the clipboard, and the list follows the note as it is edited.

const fence = (text: string, lang = "sql"): string => "```" + lang + "\n" + text + "\n```\n";
const shop =
  "# Shop\n\n" +
  fence("CREATE TABLE users (id bigint PRIMARY KEY, email text UNIQUE);\nCREATE TABLE logs (user_id bigint REFERENCES users (id));\nSELECT * FROM users LIMIT 5;") +
  "\n" +
  fence('[{ "Plan": { "Node Type": "Sort", "Sort Space Type": "Disk", "Sort Space Used": 9000 } }]', "json");

async function review(page: Page, text: string): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
}

const list = (page: Page) => page.getByRole("listbox", { name: "Review" });
const rows = (page: Page) => list(page).getByRole("option");
/** Each row as the lines it shows: its group's kicker when it leads the group, its text, its detail. */
const shown = (page: Page) =>
  rows(page).evaluateAll((items) =>
    items.map((item) =>
      [...item.children]
        .filter((child) => !child.classList.contains("cm-review-explain"))
        // The mark is an element of its own in heavier type, and is read here with two blanks after it.
        .map((child) => [...child.childNodes].map((node) => (node instanceof HTMLElement && node.classList.contains("cm-list-lead") ? `${node.textContent ?? ""}  ` : (node.textContent ?? ""))).join("")),
    ),
  );
const actions = (page: Page) => page.locator(".cm-list-actions button");
const toast = (page: Page) => page.locator(".toast");
const copied = async (page: Page): Promise<string[]> => ((await sent(page)) as { type: string; text?: string }[]).filter(({ type }) => type === "copyText").map(({ text }) => text ?? "");

test("Review lists the note's findings by group, each with its mark, its evidence and its line", async ({ page }) => {
  await review(page, shop);
  expect(await shown(page)).toEqual([
    ["Keys", "i Note  users.email is unique and can be null", "Structural · line 4"],
    ["! Warning  logs has no primary key", "Structural · line 5"],
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred · line 5"],
    ["Queries", "i Note  SELECT * takes every column of users, and any added later", "Inferred · line 6"],
    ["i Note  LIMIT with no ORDER BY takes whichever rows come first", "Inferred · line 6"],
    ["Plans", "! Warning  Sort did not fit in memory and wrote 9,000 kB to disk", "Observed · line 10"],
  ]);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  // The severity leads in heavier type, and nothing about it is a color.
  const lead = rows(page).nth(1).locator(".cm-list-lead");
  await expect(lead).toHaveText("! Warning");
  expect(await lead.evaluate((node) => [getComputedStyle(node).fontWeight, getComputedStyle(node).color === getComputedStyle(node.parentElement ?? node).color])).toEqual(["600", true]);
  // A finding takes two lines, so the list has room for more of them than a list of headings has.
  expect(await list(page).evaluate((node) => getComputedStyle(node).maxHeight)).toBe("210px");
  // A group keeps its kicker when the filter takes the group's first row away.
  await page.keyboard.type("logs");
  expect(await shown(page)).toEqual([
    ["Keys", "! Warning  logs has no primary key", "Structural · line 5"],
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred · line 5"],
  ]);
  await page.keyboard.type("zzz");
  await expect(page.locator(".cm-outline-empty")).toHaveText("No matching findings");
});

test("Enter puts the selection on the finding and closes the list, and Esc closes it with the caret where it was", async ({ page }) => {
  await review(page, shop);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("REFERENCES users (id)");
  await expect(page.locator(".cm-content")).toBeFocused();
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(rows(page)).toHaveCount(6);
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("REFERENCES users (id)");
  // The command itself closes the list when it is open, and gives the editor the focus back.
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(rows(page)).toHaveCount(6);
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Explain opens the rule's words and its example under the chosen row, by its key or its button, and closes the same way", async ({ page }) => {
  await review(page, shop);
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C"]);
  await page.keyboard.press("Alt+Enter");
  const explained = page.locator(".cm-review-explain");
  await expect(explained).toHaveCount(1);
  await expect(explained.locator("p")).toHaveText(
    "PostgreSQL takes two nulls for two different values, so a unique column that can be null takes any number of rows with no value. If every row must have one, add NOT NULL. If a row may have none and only one row may be like that, PostgreSQL 15 and later take UNIQUE NULLS NOT DISTINCT, which refuses the second. If many rows with no value are what you mean, nothing needs to change.",
  );
  await expect(explained.locator("pre")).toHaveText("CREATE TABLE users (\n  id bigint PRIMARY KEY,\n  email text UNIQUE\n);");
  // It is the chosen row's, so it moves with the choice.
  await page.keyboard.press("ArrowDown");
  await expect(explained).toHaveCount(1);
  await expect(explained.locator("p")).toContainText("Without a primary key nothing says which columns tell two rows apart");
  await expect(rows(page).nth(1).locator(".cm-review-explain")).toHaveCount(1);
  await page.keyboard.press("Alt+Enter");
  await expect(explained).toHaveCount(0);
  await actions(page).filter({ hasText: "Explain" }).click();
  await expect(explained).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  // A plan's example is json.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(explained.locator("pre")).toContainText('"Sort Space Type": "Disk"');
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("Copy Check sends the finding's query to the clipboard, and a finding with no query has no such button", async ({ page }) => {
  await review(page, shop);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C"]);
  await page.keyboard.press("Shift+Meta+c");
  const query =
    "SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = 'logs'::regclass AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);";
  expect(await copied(page)).toEqual([query]);
  await expect(toast(page)).toHaveText("Copied the check query.");
  await actions(page).filter({ hasText: "Copy Check" }).click();
  expect(await copied(page)).toEqual([query, query]);
  // A rule over queries has none.
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩"]);
  await page.keyboard.press("Shift+Meta+c");
  expect(await copied(page)).toHaveLength(2);
  await expect(list(page)).toHaveCount(1);
});

test("the list follows the note: an edit that settles a finding takes its row away, and one that makes a finding adds it", async ({ page }) => {
  const small = fence("CREATE TABLE logs (id bigint);");
  await review(page, small);
  expect(await shown(page)).toEqual([["Keys", "! Warning  logs has no primary key", "Structural · line 2"]]);
  // The key goes in from the editor while the list stays open.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(" PRIMARY KEY, email text UNIQUE");
  await expect.poll(() => shown(page)).toEqual([["Keys", "i Note  logs.email is unique and can be null", "Structural · line 2"]]);
  await page.keyboard.press("Meta+z");
  await expect.poll(() => shown(page)).toEqual([["Keys", "! Warning  logs has no primary key", "Structural · line 2"]]);
});

test("a note with nothing to raise says so, and the folder's naming is judged for what its file states", async ({ page }) => {
  const named = fence("CREATE TABLE users (id bigint, CONSTRAINT users_pkey PRIMARY KEY (id));");
  await review(page, named);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
  await expect(rows(page)).toHaveCount(0);
  await expect(actions(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await receive(page, { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "pk_{table}"}}' });
  await receive(page, { type: "runCommand", name: "schema.review" });
  expect(await shown(page)).toEqual([["Names", "i Note  users_pkey would be pk_users by this folder's naming", "Structural · line 2"]]);
  // A file that states no names leaves none to break.
  await page.keyboard.press("Escape");
  await receive(page, { type: "schemaConfig", text: '{"version": 1}' });
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
});

test("a note's sizes raise a finding from the list too, and the palette lists Review", async ({ page }) => {
  const sized = "---\nworkload:\n  logs: 5000000\n---\n" + fence("CREATE TABLE users (id bigint PRIMARY KEY);\nCREATE TABLE logs (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));");
  await review(page, sized);
  expect(await shown(page)).toEqual([["Indexes", "! Warning  logs.user_id references users and has no index, and this note expects 5,000,000 rows in logs", "Inferred · line 7"]]);
  await page.keyboard.press("Escape");
  await receive(page, { type: "showPalette" });
  await page.keyboard.type("review");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title").filter({ hasText: /^Review$/ })).toHaveCount(1);
});
