import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M21.6: in a sql block Tab expands the abbreviation the caret is in, a preview above it shows the
// SQL or says why there is none, the expansion's names are a snippet's fields, Esc leaves them, and
// one undo brings the abbreviation back. Expand Abbreviation in the palette does what Tab does.

const fence = (inside: string): string => "```sql\n" + inside;
const abbreviation = "table:users>id:uuid.pk+email:text.required.unique";
const users = "CREATE TABLE users (\n  id uuid,\n  email text NOT NULL,\n  CONSTRAINT pk_users PRIMARY KEY (id),\n  CONSTRAINT uq_users_email UNIQUE (email)\n);";

/** Opens `text` with the caret at its end, after sending any settings, and gives a reader of the note's text. */
async function openNote(page: Page, text: string, settings?: unknown, readOnly?: string): Promise<() => Promise<string>> {
  await openEditorPage(page);
  if (settings !== undefined) await receive(page, { type: "schemaConfig", text: JSON.stringify(settings) });
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const tip = (page: Page) => page.locator(".cm-abbrev-tip");
const kicker = (page: Page) => tip(page).locator(".cm-schema-word");
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
/** The preview's SQL, line by line as it is drawn. */
const previewed = async (page: Page) => (await tip(page).locator(".cm-abbrev-line").allTextContents()).join("\n");
/** A list or a tip takes about 100 ms to open, so "none" is only true after waiting past that. */
const settle = (page: Page) => page.waitForTimeout(400);

test("the preview shows the SQL, Tab puts it in, and Tab and Shift-Tab step the table's and the columns' names", async ({ page }) => {
  const read = await openNote(page, fence(abbreviation));
  await expect(kicker(page)).toHaveText("Tab expands to");
  expect(await previewed(page)).toBe(users);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence(users));
  await expect(tip(page)).toHaveCount(0);
  expect(await selected(page)).toBe("users");
  // The table's name is one field in four places.
  await page.keyboard.type("people");
  expect(await read()).toBe(fence(users.replaceAll("users", "people")));
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("id");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("email");
  await page.keyboard.press("Shift+Tab");
  expect(await selected(page)).toBe("id");
  await page.keyboard.type("key");
  expect(await read()).toBe(fence(users.replaceAll("users", "people").replace("  id uuid", "  key uuid").replace("KEY (id)", "KEY (key)")));
  // Past the last name the snippet is over, and Tab types a tab at the end.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("");
  await page.keyboard.press("Tab");
  expect((await read()).endsWith(");\t")).toBe(true);
});

test("one undo brings the abbreviation back, with its preview", async ({ page }) => {
  const read = await openNote(page, fence(""));
  await page.keyboard.type(abbreviation);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence(users));
  await page.keyboard.press("Meta+z");
  expect(await read()).toBe(fence(abbreviation));
  await expect(kicker(page)).toHaveText("Tab expands to");
  // And Tab expands it again from there.
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence(users));
});

test("Esc leaves the fields, so the next Tab is typed", async ({ page }) => {
  const read = await openNote(page, fence(abbreviation));
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("users");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence(users.replace("TABLE users", "TABLE \t")));
});

test("a faulty abbreviation says why, marks from the fault on, and keeps Tab and its text", async ({ page }) => {
  const read = await openNote(page, fence("table:users>id:uuid.primary+email:text"));
  await expect(kicker(page)).toHaveText("Cannot expand yet");
  await expect(tip(page).locator(".cm-abbrev-fault-text")).toHaveText("No modifier is named primary. The modifiers are pk, required, unique, index and ref.");
  await expect(page.locator(".cm-abbrev-fault")).toHaveText("primary+email:text");
  // The mark is a dotted line under the text, in the secondary label's color and no accent.
  const drawn = await page.locator(".cm-abbrev-fault").evaluate((node) => {
    const style = getComputedStyle(node);
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    node.append(probe);
    const neutral = getComputedStyle(probe).color;
    probe.remove();
    return { line: style.textDecorationLine, style: style.textDecorationStyle, neutral: style.textDecorationColor === neutral };
  });
  expect(drawn).toEqual({ line: "underline", style: "dotted", neutral: true });
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("table:users>id:uuid.primary+email:text"));
  // A fault at the end has nothing to mark, and the preview is the guide to what comes next.
  await openNote(page, fence("table:users>id:"));
  await expect(tip(page).locator(".cm-abbrev-fault-text")).toHaveText("A type goes here.");
  await expect(page.locator(".cm-abbrev-fault")).toHaveCount(0);
  await page.keyboard.type("uuid");
  await expect(kicker(page)).toHaveText("Tab expands to");
  expect(await previewed(page)).toBe("CREATE TABLE users (\n  id uuid\n);");
});

test("the preview sits under an abbreviation that wraps, clear of its second row and of the mark under its fault", async ({ page }) => {
  await page.setViewportSize({ width: 460, height: 700 });
  await openNote(page, fence("table:orders>id:uuid.pk+user_id:uuid.ref(users.id).index+total:numeric(10,2).requird+audit"));
  await expect(kicker(page)).toHaveText("Cannot expand yet");
  const boxOf = async (what: string, locator: ReturnType<Page["locator"]>) => {
    const box = await locator.boundingBox();
    if (!box) throw new Error(`${what} is not on the page`);
    return box;
  };
  const line = await boxOf("the abbreviation's line", page.locator(".cm-line").last());
  const mark = await boxOf("the fault's mark", page.locator(".cm-abbrev-fault"));
  // At this width the abbreviation takes two rows, and the fault is on the second.
  expect(line.height).toBeGreaterThan(mark.height * 1.5);
  expect(mark.y).toBeGreaterThan(line.y + mark.height / 2);
  // The editor places a tip a frame after it draws it, so the place is asked for until it settles.
  await expect.poll(async () => (await boxOf("the preview", tip(page))).y).toBeGreaterThanOrEqual(line.y + line.height);
  const box = await boxOf("the preview", tip(page));
  expect(box.y - (line.y + line.height)).toBeLessThanOrEqual(8);
  expect(box.x).toBeGreaterThanOrEqual(line.x);
  expect(box.x + box.width).toBeLessThanOrEqual(line.x + line.width + 1);
  // A click on it goes through to the text it covers.
  expect(await tip(page).evaluate((node) => getComputedStyle(node).pointerEvents)).toBe("none");
});

test("in a narrow panel a long line of the preview wraps inside it, under itself", async ({ page }) => {
  await page.setViewportSize({ width: 460, height: 700 });
  await openNote(page, fence("table:orders>id:uuid.pk+user_id:uuid.ref(users.id)"));
  await expect(kicker(page)).toHaveText("Tab expands to");
  const lines = tip(page).locator(".cm-abbrev-line");
  await expect(lines).toHaveText(["CREATE TABLE orders (", "id uuid,", "user_id uuid,", "CONSTRAINT pk_orders PRIMARY KEY (id),", "CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id)", ");"]);
  const fits = await tip(page).evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(fits).toBe(true);
  // The foreign key's line takes two rows where the key's takes one.
  const heights = await lines.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
  expect(heights[4]).toBeGreaterThan((heights[3] ?? 0) * 1.5);
});

test("the preview is up only while the caret is in an abbreviation in a sql block", async ({ page }) => {
  await openNote(page, fence(abbreviation + "\nselect 1"));
  await settle(page);
  await expect(tip(page)).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(kicker(page)).toHaveText("Tab expands to");
  await page.keyboard.press("ArrowDown");
  await expect(tip(page)).toHaveCount(0);
  // The same text in prose is prose: no preview, and Tab is typed.
  const read = await openNote(page, abbreviation);
  await settle(page);
  await expect(tip(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(abbreviation + "\t");
  // A note that cannot be edited has nothing to expand.
  const locked = await openNote(page, fence(abbreviation), undefined, "Margin can only edit UTF-8 and UTF-16 files.");
  await settle(page);
  await expect(tip(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  await receive(page, { type: "runCommand", name: "schema.expandAbbreviation" });
  expect(await locked()).toBe(fence(abbreviation));
});

test("Tab in prose still nests a list item", async ({ page }) => {
  const read = await openNote(page, "- a\n- b");
  await page.keyboard.press("Tab");
  expect(await read()).toBe("- a\n  - b");
});

test("no completion list opens over an abbreviation as it is typed, and a snippet's trigger at its end does not take Tab", async ({ page }) => {
  const read = await openNote(page, fence(""));
  await page.keyboard.type("table:orders>id:bigint.pk+user_id:bigint.ref(users.id)+audit", { delay: 15 });
  await settle(page);
  await expect(page.locator(".cm-tooltip-autocomplete")).toHaveCount(0);
  await expect(kicker(page)).toHaveText("Tab expands to");
  await page.keyboard.press("Tab");
  expect(await read()).toBe(
    fence(
      [
        "CREATE TABLE orders (",
        "  id bigint,",
        "  user_id bigint,",
        "  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  CONSTRAINT pk_orders PRIMARY KEY (id),",
        "  CONSTRAINT fk_orders_user_id FOREIGN KEY (user_id) REFERENCES users (id)",
        ");",
      ].join("\n"),
    ),
  );
});

test("names follow the settings, and the preview changes when the settings do", async ({ page }) => {
  const read = await openNote(page, fence("table:users>id:uuid.pk+stamps"));
  await expect(tip(page).locator(".cm-abbrev-fault-text")).toHaveText("No group is named stamps. A column needs a type, as in stamps:uuid.");
  await receive(page, { type: "schemaConfig", text: JSON.stringify({ version: 1, naming: { pk: "{table}_pkey" }, groups: { stamps: ["made_at timestamptz"] } }) });
  await expect(kicker(page)).toHaveText("Tab expands to");
  expect(await previewed(page)).toBe("CREATE TABLE users (\n  id uuid,\n  made_at timestamptz,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);");
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("CREATE TABLE users (\n  id uuid,\n  made_at timestamptz,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);"));
});

test("a long table's preview stops at twelve lines and says how many more there are", async ({ page }) => {
  const columns = Array.from({ length: 14 }, (_, at) => `c${at}:int`).join("+");
  await openNote(page, fence(`table:wide>${columns}`));
  await expect(kicker(page)).toHaveText("Tab expands to");
  const lines = (await previewed(page)).split("\n");
  expect(lines.length).toBe(12);
  expect(lines.slice(0, 2)).toEqual(["CREATE TABLE wide (", "  c0 int,"]);
  expect(lines[11]).toBe("and 5 more");
});

test("Expand Abbreviation in the palette does what Tab does, and says why when it does nothing", async ({ page }) => {
  const read = await openNote(page, fence(abbreviation));
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("expand abb");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Expand Abbreviation"]);
  await page.keyboard.press("Enter");
  expect(await read()).toBe(fence(users));
  expect(await selected(page)).toBe("users");
  const faulty = await openNote(page, fence("table:users>id:"));
  await receive(page, { type: "runCommand", name: "schema.expandAbbreviation" });
  await expect(page.locator(".toast")).toHaveText("A type goes here.");
  expect(await faulty()).toBe(fence("table:users>id:"));
  await openNote(page, "A note with no block.");
  await receive(page, { type: "runCommand", name: "schema.expandAbbreviation" });
  await expect(page.locator(".toast")).toHaveText("Put the caret on an abbreviation in a sql block, such as table:users>id:uuid.pk.");
});

test("native's caret command puts the caret after the text it names, and refuses a text the note lacks", async ({ page }) => {
  const read = await openNote(page, "# Schema\n\n" + fence(abbreviation + "\nselect 1"));
  await settle(page);
  await expect(tip(page)).toHaveCount(0);
  await receive(page, { type: "runCommand", name: "caret", text: "id:uuid" });
  await expect(kicker(page)).toHaveText("Tab expands to");
  await page.keyboard.type("X");
  expect(await read()).toBe("# Schema\n\n" + fence(abbreviation.replace("id:uuid", "id:uuidX") + "\nselect 1"));
  await expect(receive(page, { type: "runCommand", name: "caret", text: "no such text" })).rejects.toThrow('runCommand caret: the note does not hold "no such text"');
  await expect(receive(page, { type: "runCommand", name: "caret" })).rejects.toThrow('runCommand caret: the note does not hold ""');
});
