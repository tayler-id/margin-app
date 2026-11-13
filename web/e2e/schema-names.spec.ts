import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M21.2: in a sql block, hover on a table's or a column's name shows what it is, ⌘-click and
// Go to Definition move the caret to where it is defined, and Find References marks every place
// it is written.

const note = "---\nsql: postgresql 16\n---\n\nNotes on users.\n\n```sql\nCREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text NOT NULL UNIQUE,\n  team_id bigint REFERENCES teams (id) ON DELETE CASCADE\n);\nCREATE TABLE teams (\n  id bigint PRIMARY KEY,\n  name varchar(80)\n);\nCREATE INDEX idx_users_email ON users (email);\n```\n";

async function open(page: Page, caretBefore?: string): Promise<void> {
  await openEditorPage(page);
  const caret = caretBefore === undefined ? 0 : note.indexOf(caretBefore);
  if (caret < 0) throw new Error(`no ${caretBefore} in the note`);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
  await page.evaluate(() =>
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapeTaken: boolean }).escapeTaken = event.defaultPrevented;
    }),
  );
}

/** The middle of `word` on the line that holds `line`, in page coordinates. */
async function pointAt(page: Page, line: string, word: string): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ([lineText, wordText]) => {
      const row = [...document.querySelectorAll(".cm-line")].find((each) => each.textContent?.includes(lineText ?? ""));
      if (!row) return null;
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let offset = (row.textContent ?? "").indexOf(wordText ?? "", (row.textContent ?? "").indexOf(lineText ?? ""));
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const length = node.textContent?.length ?? 0;
        if (offset < length) {
          const range = document.createRange();
          range.setStart(node, offset);
          range.setEnd(node, Math.min(length, offset + (wordText ?? "").length));
          const box = range.getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        }
        offset -= length;
      }
      return null;
    },
    [line, word],
  );
  if (!point) throw new Error(`no ${word} on a line with ${line}`);
  return point;
}

async function hover(page: Page, line: string, word: string): Promise<void> {
  const { x, y } = await pointAt(page, line, word);
  await page.mouse.move(x - 2, y);
  await page.mouse.move(x, y);
}

async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text;
}

const tip = (page: Page) => page.locator(".cm-schema-name-tip");
const marks = (page: Page) => page.locator(".cm-schema-reference");
const toast = (page: Page) => page.locator(".toast");
const escapeTaken = (page: Page) => page.evaluate(() => (window as unknown as { escapeTaken?: boolean }).escapeTaken);

test("hover on a table's name shows its columns and their types", async ({ page }) => {
  await open(page);
  await hover(page, "CREATE INDEX", "users (");
  await expect(tip(page).locator(".cm-schema-title")).toHaveText("users");
  await expect(tip(page).locator(".cm-schema-fact")).toHaveText(["id uuid", "email text", "team_id bigint"]);
});

test("hover on a column's name shows its type and its constraints", async ({ page }) => {
  await open(page);
  await hover(page, "team_id bigint", "team_id");
  await expect(tip(page).locator(".cm-schema-title")).toHaveText("users.team_id");
  await expect(tip(page).locator(".cm-schema-fact")).toHaveText(["bigint", "REFERENCES teams (id) ON DELETE CASCADE"]);
});

test("hover on a keyword or a type shows no such tip", async ({ page }) => {
  await open(page);
  await hover(page, "email text", "text");
  await page.waitForTimeout(700);
  await expect(tip(page)).toHaveCount(0);
});

test("⌘-click on a table's name where it is used puts the caret at its definition", async ({ page }) => {
  await open(page);
  const { x, y } = await pointAt(page, "team_id bigint", "teams");
  await page.keyboard.down("Meta");
  await page.mouse.click(x, y);
  await page.keyboard.up("Meta");
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe(note.replace("CREATE TABLE teams", "CREATE TABLE Xteams"));
});

test("Go to Definition puts the caret at a column's definition from a place it is used", async ({ page }) => {
  await open(page, "id) ON DELETE");
  await receive(page, { type: "runCommand", name: "schema.goToDefinition" });
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe(note.replace("  id bigint PRIMARY KEY", "  Xid bigint PRIMARY KEY"));
});

test("Find References marks every place the name is written and says how many, and Esc or an edit takes the marks away", async ({ page }) => {
  await open(page, "users (\n");
  await receive(page, { type: "runCommand", name: "schema.findReferences" });
  await expect(marks(page)).toHaveText(["users", "users"]);
  await expect(toast(page)).toHaveText("2 uses of users");
  await page.keyboard.press("Escape");
  await expect(marks(page)).toHaveCount(0);
  expect(await escapeTaken(page)).toBe(true);
  await receive(page, { type: "runCommand", name: "schema.findReferences" });
  await expect(marks(page)).toHaveCount(2);
  await page.keyboard.type("x");
  await expect(marks(page)).toHaveCount(0);
});

test("with the caret on no name, both commands change nothing and say where the caret must be", async ({ page }) => {
  await open(page, "Notes on");
  await receive(page, { type: "runCommand", name: "schema.findReferences" });
  await expect(toast(page)).toHaveText("Put the caret on a table's or a column's name in a sql block.");
  await expect(marks(page)).toHaveCount(0);
  await receive(page, { type: "runCommand", name: "schema.goToDefinition" });
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe(note.replace("Notes on", "XNotes on"));
});

test("the palette lists both commands", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("definition");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Go to Definition"]);
  await page.getByRole("combobox", { name: "Command" }).fill("references");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Find References"]);
});

test("⌘-click in the empty space beside a line that ends in a name goes nowhere", async ({ page }) => {
  // The critic's M21-P3-3: the click was read at the nearest character, which is the name's last.
  const text = "```sql\nCREATE TABLE teams (id bigint PRIMARY KEY);\nCREATE TABLE users (\n  team_id bigint REFERENCES teams\n);\n```\n";
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  const { x, y } = await pointAt(page, "team_id bigint", "teams");
  await page.keyboard.down("Meta");
  await page.mouse.click(x + 300, y);
  await page.keyboard.up("Meta");
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe(text.replace("REFERENCES teams\n", "REFERENCES teamsX\n"));
});
