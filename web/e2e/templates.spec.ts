import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M18.3: the slash menu's snippet rows and its templates. A row with a snippet body goes in through
// the snippet engine, so its variables are filled and its fields take Tab.

/** Opens a note named Standup on 2026-11-12 at 09:05, with the caret at its end, and gives a reader of its text. */
async function open(page: Page, text = "", options: Parameters<typeof openEditorPage>[1] = {}): Promise<() => Promise<string>> {
  await page.clock.setFixedTime(new Date(2026, 10, 12, 9, 5));
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id: "Work/Standup.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  // A flush answers with the text only when it changed since the last one.
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const rows = (page: Page) => list(page).locator("li .cm-completionLabel");
const kickers = (page: Page) => list(page).locator("completion-section");
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");

/** The list from top to bottom: each row's name, and each kicker in brackets. */
const listed = (page: Page) =>
  list(page)
    .locator("ul > *")
    .evaluateAll((nodes) => nodes.map((node) => (node.tagName === "LI" ? (node.querySelector(".cm-completionLabel")?.textContent ?? "") : `[${node.textContent ?? ""}]`)));

/** Types a slash query and picks its first row once the list has narrowed to `first`. */
async function pick(page: Page, query: string, first: string): Promise<void> {
  await page.keyboard.type(query);
  await expect(rows(page).first()).toHaveText(first);
  await page.keyboard.press("Enter");
}

const blocks = ["Heading 1", "Heading 2", "Heading 3", "Bullet list", "Numbered list", "Task", "Quote", "Code block", "Table", "Divider", "Image", "Math block", "Calc block", "SQL block", "HTML block", "Mermaid diagram", "Callout"];
const diagrams = ["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"];
const builtin = ["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"];

test("the templates sit under a Templates kicker, after every block row", async ({ page }) => {
  await open(page);
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect(await listed(page)).toEqual([...blocks, "[Diagrams]", ...diagrams, "[Templates]", ...builtin]);
});

test("each kicker is small, heavy and uppercase, in the secondary label color, over one hairline", async ({ page }) => {
  await open(page);
  await page.keyboard.type("/");
  await expect(kickers(page)).toHaveText(["Diagrams", "Templates"]);
  const styles = await kickers(page).evaluateAll((nodes) =>
    nodes.map((node) => {
      const { textTransform, fontSize, fontWeight, color, borderTopWidth, borderTopColor, borderBottomWidth, opacity } = getComputedStyle(node);
      return { textTransform, fontSize, fontWeight, color, borderTopWidth, borderTopColor, borderBottomWidth, opacity };
    }),
  );
  const style = {
    textTransform: "uppercase",
    fontSize: "10px",
    fontWeight: "700",
    // Light secondary text is black at 60%, for WCAG 2.2's 4.5 to 1 (M24.36). WebKit prints an alpha of 0.1 as 25 of 255.
    color: "rgba(0, 0, 0, 0.6)",
    borderTopWidth: "1px",
    borderTopColor: "rgba(0, 0, 0, 0.098)",
    borderBottomWidth: "0px",
    opacity: "1",
  };
  expect(styles).toEqual([style, style]);
});

test("typing narrows the templates with the blocks, and the kicker goes when no template matches", async ({ page }) => {
  await open(page);
  await page.keyboard.type("/spec");
  await expect(rows(page)).toHaveText(["Spec"]);
  expect(await listed(page)).toEqual(["[Templates]", "Spec"]);
  await page.keyboard.type("x");
  await expect(list(page)).toHaveCount(0);
  for (let n = 0; n < "/specx".length; n += 1) await page.keyboard.press("Backspace");
  await page.keyboard.type("/head");
  await expect(rows(page)).toHaveText(["Heading 1", "Heading 2", "Heading 3"]);
  await expect(kickers(page)).toHaveCount(0);
});

test("Enter on a template puts it in with the title and date filled, and Tab steps through its fields", async ({ page }) => {
  const text = await open(page);
  await pick(page, "/meet", "Meeting notes");
  expect(await text()).toBe("# Standup\n\n2026-11-12, with who was there\n\n## Agenda\n\n- \n\n## Notes\n\n\n\n## Actions\n\n- [ ] ");
  expect(await selected(page)).toBe("who was there");
  await page.keyboard.type("Ada and Lin");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Budget");
  expect(await text()).toBe("# Standup\n\n2026-11-12, with Ada and Lin\n\n## Agenda\n\n- Budget\n\n## Notes\n\n\n\n## Actions\n\n- [ ] ");
  await page.keyboard.press("Shift+Tab");
  expect(await selected(page)).toBe("Ada and Lin");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Agreed.");
  expect(await text()).toBe("# Standup\n\n2026-11-12, with Ada and Lin\n\n## Agenda\n\n- Budget\n\n## Notes\n\nAgreed.\n\n## Actions\n\n- [ ] ");
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "readClipboard")).toEqual([]);
});

test("one ⌘Z after a template puts the typed text back", async ({ page }) => {
  const text = await open(page);
  await pick(page, "/journal", "Journal");
  expect(await text()).toBe("# Standup\n\n2026-11-12, 09:05\n\n");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe("/journal");
});

test("a template after text on its line starts on a line of its own", async ({ page }) => {
  const text = await open(page, "Some words ");
  await pick(page, "/journal", "Journal");
  expect(await text()).toBe("Some words \n\n# Standup\n\n2026-11-12, 09:05\n\n");
});

test("a template's field with choices opens them as a list", async ({ page }) => {
  const text = await open(page);
  await pick(page, "/spec", "Spec");
  await expect(rows(page)).toHaveText(["Draft", "In review", "Accepted"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("# Standup\n\n- Status: In review\n- Owner: name\n- Date: 2026-11-12\n\n## Problem\n\n\n\n## Goals\n\n## Out of scope\n\n## Design\n\n## Open questions\n");
});

test("SQL block opens a sql fence with the caret inside, where a snippet's trigger then expands", async ({ page }) => {
  const text = await open(page);
  await pick(page, "/sql", "SQL block");
  expect(await text()).toBe("```sql\n\n```");
  await page.keyboard.type("idx");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("```sql\nCREATE INDEX idx_table_column ON table (column);\n```");
  expect(await selected(page)).toBe("table");
});

test("a template from the notes folder follows the built-in ones, and one with a built-in name takes its place", async ({ page }) => {
  const text = await open(page);
  await receive(page, {
    type: "templates",
    list: [
      { name: "Retro", text: "# $TITLE retro\n\n${1:What went well}" },
      { name: "journal", text: "Dear diary, $DATE\n\n$0" },
    ],
  });
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect(await listed(page)).toEqual([...blocks, "[Diagrams]", ...diagrams, "[Templates]", "Meeting notes", "Spec", "Research", "journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record", "Retro"]);
  await page.keyboard.press("Backspace");
  await pick(page, "/retro", "Retro");
  expect(await text()).toBe("# Standup retro\n\nWhat went well");
  expect(await selected(page)).toBe("What went well");
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
  await pick(page, "/journal", "journal");
  expect(await text()).toBe("Dear diary, 2026-11-12\n\n");
});

test("a template file with Windows line ends puts its fields where its text is", async ({ page }) => {
  const text = await open(page);
  await receive(page, { type: "templates", list: [{ name: "Pair", text: "one\r\ntwo\r\n\r\n${1:first} and ${2:second}" }] });
  await pick(page, "/pair", "Pair");
  expect(await text()).toBe("one\ntwo\n\nfirst and second");
  expect(await selected(page)).toBe("first");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("second");
});

test("a later list of templates replaces the one before it", async ({ page }) => {
  await open(page);
  await receive(page, { type: "templates", list: [{ name: "Retro", text: "r" }] });
  await receive(page, { type: "templates", list: [] });
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect(await listed(page)).toEqual([...blocks, "[Diagrams]", ...diagrams, "[Templates]", ...builtin]);
});

test("a clipboard with Windows line ends prints as lines of the note, and the field after it is selected whole", async ({ page }) => {
  const text = await open(page, "", { clipboard: "first line\r\nsecond line" });
  await receive(page, { type: "templates", list: [{ name: "Excerpt", text: "> $CLIPBOARD\n\n${1:Why it matters}" }] });
  await pick(page, "/excerpt", "Excerpt");
  await expect(page.locator(".cm-snippet-field")).toHaveText(["Why it matters"]);
  // Only the note's own line gives later lines a prefix, so the template's quote mark stays on its first line.
  expect(await text()).toBe("> first line\nsecond line\n\nWhy it matters");
  expect(await selected(page)).toBe("Why it matters");
});

test("a snippet that waited for the clipboard is dropped with a notice when the note changed first", async ({ page }) => {
  await open(page, "", { clipboard: "late", clipboardDelayMs: 400 });
  await receive(page, { type: "templates", list: [{ name: "Link note", text: "Source: $CLIPBOARD" }] });
  await pick(page, "/link", "Link note");
  await page.keyboard.type(" typed first");
  await expect(page.getByRole("status")).toHaveText("Margin did not put the snippet in, because the note changed first.");
  // The page saved on its own while the clipboard was awaited, so a flush has nothing left to give. The note is one line.
  await expect(page.locator(".cm-line")).toHaveText(["/link typed first"]);
});

test("a template that prints the clipboard asks native once and prints its answer", async ({ page }) => {
  const text = await open(page, "", { clipboard: "https://example.com/a" });
  await receive(page, { type: "templates", list: [{ name: "Link note", text: "Source: $CLIPBOARD\n\n${1:Why it matters}" }] });
  await pick(page, "/link", "Link note");
  await expect(page.locator(".cm-snippet-field")).toHaveText(["Why it matters"]);
  expect(await text()).toBe("Source: https://example.com/a\n\nWhy it matters");
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "readClipboard")).toEqual([{ type: "readClipboard" }]);
});
