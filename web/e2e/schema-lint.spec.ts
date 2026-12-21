import { expect, test, type Locator, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Schema blocks": a neutral dotted underline, a glyph, and a tooltip that leads with its word.
const open = async (page: Page, text: string, id = "A.md", epoch = 1): Promise<void> => {
  await receive(page, { type: "openDocument", id, epoch, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
};

const settings = (sqlDialect: string) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false, sqlDialect });
const marks = (page: Page): Locator => page.locator(".cm-schema-mark");
const tip = (page: Page): Locator => page.locator(".cm-tooltip-hover .cm-schema-tip");

async function hover(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  if (!box) throw new Error("the mark has no box");
  await page.mouse.move(1, 1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

const glyph = (target: Locator): Promise<string> => target.evaluate((line) => getComputedStyle(line, "::before").content);

const schema = "```sql\nCREATE TABLE a (id int, PRIMARY KEY (idd));\nCREATE TABLE b (a_id int REFERENCES gone (id));\nGRANT SELECT ON a TO app;\n```\n";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
});

test("each severity's tooltip leads with its word, so it reads in greyscale", async ({ page }) => {
  await open(page, schema);
  await expect(marks(page)).toHaveCount(3);
  await hover(page, marks(page).filter({ hasText: "idd" }));
  await expect(tip(page)).toContainText("Error");
  await expect(tip(page).locator(".cm-schema-word")).toHaveText("Error");
  await expect(tip(page)).toContainText("a has no column idd");
  await expect(tip(page)).toContainText("Nothing in this note gives a a column named idd.");
  await hover(page, marks(page).filter({ hasText: "gone" }));
  await expect(tip(page).locator(".cm-schema-word")).toHaveText("Warning");
  await expect(tip(page)).toContainText("No table named gone");
  await hover(page, marks(page).filter({ hasText: "GRANT" }));
  await expect(tip(page).locator(".cm-schema-word")).toHaveText("Note");
  await expect(tip(page)).toContainText("Not checked");
  await expect(tip(page)).toContainText("Margin does not read this statement yet.");
});

test("every mark is the same neutral dotted underline, whatever its severity", async ({ page }) => {
  await open(page, schema);
  await expect(marks(page)).toHaveCount(3);
  const looks = await marks(page).evaluateAll((all) => all.map((mark) => {
    const style = getComputedStyle(mark);
    return [style.textDecorationLine, style.textDecorationStyle, style.textDecorationColor];
  }));
  expect(new Set(looks.map((look) => look.join())).size).toBe(1);
  expect(looks[0]?.slice(0, 2)).toEqual(["underline", "dotted"]);
  const neutral = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(looks[0]?.[2]).toBe(neutral);
});

test("each line with a mark carries a glyph by its strongest finding", async ({ page }) => {
  await open(page, schema);
  await expect(marks(page)).toHaveCount(3);
  await expect(page.locator(".cm-schema-line")).toHaveCount(3);
  expect(await glyph(page.locator(".cm-schema-line-error"))).toBe('"×"');
  expect(await glyph(page.locator(".cm-schema-line-warning"))).toBe('"!"');
  expect(await glyph(page.locator(".cm-schema-line-info"))).toBe('"i"');
});

test("the glyph sits in the left margin and moves no text", async ({ page }) => {
  await open(page, "```sql\nCREATE TABLE a (id int, PRIMARY KEY (idd));\nCREATE TABLE b (id int);\n```\n");
  await expect(marks(page)).toHaveCount(1);
  const lefts = await page.locator(".cm-schema-line, .cm-line:has(+ .cm-schema-line), .cm-schema-line + .cm-line").evaluateAll((lines) =>
    lines.map((line) => {
      const range = document.createRange();
      range.setStart(line, 0);
      range.setEnd(line, 1);
      return range.getBoundingClientRect().left;
    }),
  );
  expect(lefts.length).toBe(3);
  expect(new Set(lefts).size).toBe(1);
});

test("the strongest finding on a line sets its glyph", async ({ page }) => {
  await open(page, "```sql\nGRANT x; CREATE TABLE a (b int, PRIMARY KEY (c));\n```\n");
  await expect(marks(page)).toHaveCount(2);
  await expect(page.locator(".cm-schema-line")).toHaveCount(1);
  await expect(page.locator(".cm-schema-line-error")).toHaveCount(1);
});

test("the tooltip's surface is solid, so the code under it never shows through", async ({ page }) => {
  await open(page, schema);
  await hover(page, marks(page).first());
  await expect(tip(page)).toBeVisible();
  const background = await page.locator(".cm-tooltip-hover").evaluate((element) => getComputedStyle(element).backgroundColor);
  expect(background).toMatch(/^rgb\(/);
});

test("a sql block in a note with no schema shows nothing", async ({ page }) => {
  await open(page, "```sql\nSELECT * FROM users WHERE strng;\nGRANT SELECT ON a TO app;\n```\n");
  await page.waitForTimeout(800);
  await expect(marks(page)).toHaveCount(0);
  await expect(page.locator(".cm-schema-line")).toHaveCount(0);
});

test("text outside a sql block is never marked", async ({ page }) => {
  await open(page, "CREATE TABLE a (b strng);\n\n```js\nCREATE TABLE c (d strng);\n```\n\n```sql\nCREATE TABLE e (id int);\n```\n");
  await page.waitForTimeout(800);
  await expect(marks(page)).toHaveCount(0);
});

test("marks follow text typed above them at once, before the next check", async ({ page }) => {
  await open(page, "```sql\nCREATE TABLE a (id strng);\n```\n");
  await expect(marks(page)).toHaveText(["strng"]);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Top\n");
  // Read once, with no retry, since the next check would put a mark right on its own.
  expect(await marks(page).allTextContents()).toEqual(["strng"]);
});

test("typing a mistake marks it after the delay, with no reopening", async ({ page }) => {
  await open(page, "```sql\nCREATE TABLE a (id text);\n```\n");
  await page.waitForTimeout(800);
  await expect(marks(page)).toHaveCount(0);
  await page.locator(".cm-line", { hasText: "CREATE TABLE" }).click();
  await page.keyboard.press("End");
  for (const _ of "text);") await page.keyboard.press("Backspace");
  await page.keyboard.type("strng);");
  await expect(marks(page)).toHaveText(["strng"]);
});

test("typing a fix clears a mark the fix does not touch", async ({ page }) => {
  await open(page, "```sql\nCREATE TABLE a (b_id int REFERENCES gone (id));\n```\n");
  await expect(marks(page)).toHaveText(["gone"]);
  await page.locator(".cm-line", { hasText: "CREATE TABLE" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("\nCREATE TABLE gone (id int PRIMARY KEY);");
  await expect(marks(page)).toHaveCount(0);
});

test("the default dialect from Settings reaches the check, and a note's own wins", async ({ page }) => {
  const body = "```sql\nCREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));\n```\n";
  await open(page, body);
  await page.waitForTimeout(800);
  await expect(marks(page)).toHaveCount(0);
  await receive(page, { type: "setSettings", settings: settings("postgresql 14") });
  await expect(marks(page)).toHaveText(["NULLS NOT DISTINCT"]);
  await open(page, `---\nsql: postgresql 16\n---\n${body}`, "B.md", 2);
  await page.waitForTimeout(800);
  await expect(marks(page)).toHaveCount(0);
});

test("a note opened from the cache takes the dialect changed while it was away", async ({ page }) => {
  const body = "```sql\nCREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));\n```\n";
  await open(page, body, "A.md", 1);
  await open(page, "Other\n", "B.md", 2);
  await receive(page, { type: "setSettings", settings: settings("postgresql 14") });
  await open(page, body, "A.md", 3);
  await expect(marks(page)).toHaveText(["NULLS NOT DISTINCT"]);
});

test("a dialect Margin does not know says so in a note", async ({ page }) => {
  await open(page, "---\nsql: oracle 19\n---\n```sql\nCREATE TABLE t (a int);\n```\n");
  await expect(marks(page)).toHaveCount(1);
  await hover(page, marks(page));
  await expect(tip(page).locator(".cm-schema-word")).toHaveText("Note");
  await expect(tip(page)).toContainText('Margin does not know the SQL dialect "oracle 19", so it checks this note as PostgreSQL 17.');
});

test("the tooltip keeps to neutral hairlines", async ({ page }) => {
  await open(page, schema);
  await hover(page, marks(page).first());
  await expect(tip(page)).toBeVisible();
  const border = await page.locator(".cm-tooltip-hover").evaluate((element) => getComputedStyle(element).borderTopColor);
  const hairline = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--hairline)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(border).toBe(hairline);
});
