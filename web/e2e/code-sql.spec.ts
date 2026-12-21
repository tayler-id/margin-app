import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M36.6: Review reads the SQL in a code block's strings as it reads a ```sql block (D52), and the
// page loads a grammar only when a block needs it.

const fence = (lang: string, code: string): string => "```" + lang + "\n" + code + "\n```\n";

/** Opens the note and Review, and keeps the path of every file the page asks for. */
async function review(page: Page, text: string): Promise<string[]> {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Users.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
  return asked;
}

const rows = (page: Page) => page.getByRole("listbox", { name: "Review" }).getByRole("option");
const grammarFiles = (asked: readonly string[]) => asked.filter((path) => /grammar-|web-tree-sitter/.test(path)).map((path) => (path.split("/").at(-1) ?? "").replace(/-[\w-]{8}\.js$/, ""));

test("Review finds a write with no WHERE in a TypeScript string, and Enter selects its verb in the string", async ({ page }) => {
  const asked = await review(page, "# Users\n\n" + fence("ts", 'const label = "Select a file from the list";\nawait db.query(`DELETE FROM users`);'));
  await expect(rows(page)).toHaveText(["Queries! WarningThis DELETE has no WHERE, so it removes every row of usersInferred · line 5"]);
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("DELETE");
  // The runtime and TypeScript's grammar came, and no other grammar did.
  expect(grammarFiles(asked).sort()).toEqual(["grammar-runtime", "grammar-typescript", "web-tree-sitter"]);
});

test("a note of sql blocks loads no grammar, and a Python block whose strings are not SQL raises nothing", async ({ page }) => {
  const asked = await review(page, "# Users\n\n" + fence("sql", "SELECT id FROM users ORDER BY id;"));
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
  expect(grammarFiles(asked)).toEqual([]);
  await receive(page, { type: "runCommand", name: "schema.review" });
  await receive(page, { type: "openDocument", id: "Hints.md", epoch: 2, text: "# Hints\n\n" + fence("py", 'hint = "update your settings"\nlabel = "Select a file from the list"\nmore = "with care"'), profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect.poll(() => grammarFiles(asked).sort()).toEqual(["grammar-python", "grammar-runtime", "web-tree-sitter"]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Review found nothing to raise in this note.");
});

test("a Ruby heredoc and a Go raw string each raise their finding at their own line", async ({ page }) => {
  await review(page, "# Jobs\n\n" + fence("rb", "conn.exec(<<~SQL)\n  UPDATE jobs SET state = 'done'\nSQL") + "\n" + fence("go", 'db.Exec(`DELETE FROM jobs`)'));
  await expect(rows(page)).toHaveText([
    "Queries! WarningThis UPDATE has no WHERE, so it changes every row of jobsInferred · line 5",
    "! WarningThis DELETE has no WHERE, so it removes every row of jobsInferred · line 10",
  ]);
});
