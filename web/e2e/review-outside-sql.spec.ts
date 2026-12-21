import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M36.F2: a finding in an ORM model offers no Apply Fix and no Dismiss, since each writes SQL into
// the model's block. The same finding in a ```sql block offers both.

async function review(page: Page, text: string): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Models.md", epoch: 1, text, profile: "all" });
  // With AI on, Propose Fix would be offered too, so its absence below is the rule's and not AI's.
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
}

const buttons = (page: Page) => page.locator(".cm-list-actions button");

test("a Prisma finding offers no Apply Fix, Dismiss or Propose Fix, and their keys write nothing", async ({ page }) => {
  await review(page, "# Models\n\n```prisma\nmodel User {\n  id Int @id\n}\n\nmodel Post {\n  id       Int  @id\n  authorId Int\n  author   User @relation(fields: [authorId], references: [id])\n}\n```\n");
  await expect(page.getByRole("listbox", { name: "Review" }).getByRole("option")).toHaveCount(1);
  await expect(buttons(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C"]);
  await page.keyboard.press("Meta+Shift+Enter");
  await expect(page.getByRole("region", { name: "AI proposal" })).toHaveCount(0);
  await page.keyboard.press("Meta+Enter");
  await page.keyboard.press("Meta+d");
  await expect(page.locator(".palette-input")).toHaveCount(0);
  expect(await receive(page, { type: "flush" })).toBeNull();
  expect(((await sent(page)) as { type: string }[]).filter(({ type }) => type === "save")).toEqual([]);
});

test("the same finding in a sql block offers Apply Fix, Dismiss and Propose Fix", async ({ page }) => {
  await review(page, "# Models\n\n```sql\nCREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE posts (id int PRIMARY KEY, author_id int REFERENCES users (id));\n```\n");
  await expect(buttons(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Apply Fix ⌘↩", "Dismiss ⌘D", "Propose Fix ⇧⌘↩"]);
});
