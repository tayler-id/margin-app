import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.52: Format Code Blocks writes the block at the caret, or every block, in the conventions of
// the .editorconfig files native finds. The page asks native, which this spec answers.

const files = [
  { text: "[*.go]\nindent_style = tab\n", folder: "Trip" },
  { text: "root = true\n[*]\nindent_style = space\nindent_size = 2\ntrim_trailing_whitespace = true\n", folder: "Notes/Trip" },
];
const id = "Trip/Code.md";
const text = ["# Code", "", "```py", "def f():", "\treturn 1  ", "```", "", "Some words.", "", "- ```go", "  func f() {", "      return", "  }", "  ```", ""].join("\n");

async function open(page: Page, caret: number, found: unknown[] = files, prettier?: unknown, note = text): Promise<void> {
  await openEditorPage(page);
  await page.evaluate(({ list, nearest }) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "readEditorConfigs") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(nearest === undefined ? { files: list } : { files: list, prettier: nearest });
    };
  }, { list: found, nearest: prettier });
  await receive(page, { type: "openDocument", id, epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Format Code Blocks");
  await page.keyboard.press("Enter");
}

const noteText = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string }).text;
const asked = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "readEditorConfigs");

test("from the palette, the block at the caret alone takes its language's conventions, and one undo puts it back", async ({ page }) => {
  await open(page, text.indexOf("return 1"));
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Formatted the code block by .editorconfig.");
  expect(await noteText(page)).toBe(text.replace("\treturn 1  ", "  return 1"));
  expect(await asked(page)).toEqual([{ type: "readEditorConfigs", id }]);
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(text);
});

test("with the caret outside every block, each block takes its own conventions, a list item's indent kept, in one undo step", async ({ page }) => {
  await open(page, text.indexOf("Some"));
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Formatted 2 code blocks by .editorconfig.");
  expect(await noteText(page)).toBe(text.replace("\treturn 1  ", "  return 1").replace("      return", "  \treturn"));
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(text);
});

test("with no .editorconfig the note is left alone and a notice says so", async ({ page }) => {
  await open(page, 0, []);
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No .editorconfig applies to this note.");
  expect(await receive(page, { type: "flush" })).toBeNull();
});

// M24.521: a block in a language Prettier formats goes through Prettier, by the project's config.
test("a TypeScript block is written by Prettier with the project's .prettierrc, in one undo step", async ({ page }) => {
  const note = ["# Code", "", "```ts", "const trip = {pier:'north',length:40}", "```", ""].join("\n");
  await open(page, note.indexOf("const"), [], { name: ".prettierrc", text: "semi: false\nsingleQuote: false\n", folder: "Trip" }, note);
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Formatted the code block with Prettier.");
  expect(await noteText(page)).toBe(note.replace("const trip = {pier:'north',length:40}", 'const trip = { pier: "north", length: 40 }'));
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(note);
});

test("a config Margin does not run leaves the block to .editorconfig, and the notice says so", async ({ page }) => {
  const note = ["# Code", "", "```js", "if (a) {", "\tb()  ", "}", "```", ""].join("\n");
  await open(page, note.indexOf("if"), files, { name: "prettier.config.js", text: "", folder: "" }, note);
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Margin does not run prettier.config.js. Formatted the code block by .editorconfig.");
  expect(await noteText(page)).toBe(note.replace("\tb()  ", "  b()"));
});
