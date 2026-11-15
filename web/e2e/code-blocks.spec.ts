import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.31: in the preview each code block shows its language and a Copy button, and in the editor
// Set Code Language… picks a fenced block's language.

const note = "# Code\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n```\nplain\n```\n";

async function open(page: Page, caret = 0): Promise<() => Promise<string>> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Code.md", epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
  let last = note;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

test("each code block in the preview shows its language and copies its text, and exports hold neither", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setMode", mode: "preview" });
  const bars = page.locator(".preview .code-bar");
  await expect(bars).toHaveCount(2);
  await expect(bars.nth(0).locator(".code-language")).toHaveText("ts");
  expect(await bars.nth(0).locator(".code-language").evaluate((label) => getComputedStyle(label).textTransform)).toBe("uppercase");
  await expect(bars.nth(1).locator(".code-language")).toHaveCount(0);
  await bars.nth(0).getByRole("button", { name: "Copy the ts code" }).click();
  await expect(bars.nth(0).locator(".code-copy")).toHaveText("Copied");
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "copyText")).toEqual([{ type: "copyText", text: "const a = 1;\nconst b = 2;" }]);
  await expect(bars.nth(0).locator(".code-copy")).toHaveText("Copy", { timeout: 3000 });
  expect(await bars.nth(0).evaluate((bar) => getComputedStyle(bar).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(rendered.html).not.toContain("code-bar");
  expect(rendered.html).not.toContain("Copy");
});

test("Set Code Language… lists the languages and writes the chosen one into the fence, and ⌘Z takes it back", async ({ page }) => {
  const text = await open(page, note.indexOf("plain"));
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Set Code Language");
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Languages" });
  await expect(page.getByRole("combobox", { name: "Filter languages" })).toBeFocused();
  await page.getByRole("combobox", { name: "Filter languages" }).fill("python");
  await expect(list.getByRole("option").first()).toContainText("python");
  await expect(list.getByRole("option").first().locator(".cm-list-detail")).toHaveText("Python");
  await page.keyboard.press("Enter");
  await expect(list).toHaveCount(0);
  expect(await text()).toBe(note.replace("```\nplain", "```python\nplain"));
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
});

test("outside a fenced block it says what to do", async ({ page }) => {
  await open(page, 2);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Set Code Language");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Put the caret in a fenced code block to set its language.");
  await expect(page.getByRole("listbox", { name: "Languages" })).toHaveCount(0);
});
