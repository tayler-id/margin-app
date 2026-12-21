import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.60: Save Layout… sends native the page's tabs, the current tab and the reference note, and
// Layouts… lists what native keeps, puts one back and deletes one. This spec answers for native.

interface Native {
  layouts: { name: string; tabs: number; mode: string }[];
  loads: unknown[];
  replaced: boolean;
}

const writing = { tabs: ["Pier.md", "Draft.md"], current: 1, reference: "Trip/Plan.md" };

async function open(page: Page, native: Native): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page, { noteIds: ["Pier.md", "Draft.md", "Trip/Plan.md"] });
  await page.evaluate((given) => {
    const kept = { ...given, layouts: [...given.layouts], loads: [...given.loads] };
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; name?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    const answers: Record<string, (message: { name?: string }) => unknown> = {
      listLayouts: () => ({ layouts: kept.layouts }),
      saveLayout: () => ({ replaced: kept.replaced }),
      loadLayout: () => kept.loads.shift(),
      deleteLayout: (message) => {
        kept.layouts = kept.layouts.filter((layout) => layout.name !== message.name);
        return null;
      },
      peekNote: () => ({ text: "# Plan\n\nShip the pier.\n" }),
    };
    margin.postMessage = (message) => {
      const answer = answers[message.type];
      if (answer === undefined) return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(answer(message));
    };
  }, native);
  await receive(page, { type: "openDocument", id: "Pier.md", epoch: 1, text: "# Pier\n", profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page, title: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill(title);
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Layouts" });
const asked = async (page: Page, type: string) => ((await sent(page)) as { type: string }[]).filter((message) => message.type === type);
const both = [
  { name: "Reading", tabs: 1, mode: "preview" },
  { name: "Writing", tabs: 2, mode: "split" },
];

test("Layouts… lists each saved layout by name with its tabs and mode, and Enter puts its tabs and reference note back", async ({ page }) => {
  await open(page, { layouts: both, loads: [writing], replaced: false });
  await run(page, "Layouts…");
  await expect(list(page).getByRole("option")).toHaveText(["Reading1 tab · Preview", "Writing2 tabs · Editor and Preview"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Tabs" }).locator(".tab-title")).toHaveText(["Pier", "Draft"]);
  await expect(page.getByRole("tablist", { name: "Tabs" }).getByRole("tab", { selected: true }).locator(".tab-title")).toHaveText("Draft");
  await expect(page.getByRole("complementary", { name: /^Reference/ }).locator(".reference-title")).toHaveText("Plan");
  expect(await asked(page, "loadLayout")).toEqual([{ type: "loadLayout", name: "Writing" }]);
  expect(await asked(page, "openNote")).toEqual([{ type: "openNote", id: "Draft.md" }]);
});

test("a layout with no reference note unpins the one pinned", async ({ page }) => {
  await open(page, { layouts: both, loads: [writing, { tabs: ["Pier.md"], current: 0 }], replaced: false });
  await run(page, "Layouts…");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: /^Reference/ })).toHaveCount(1);
  await run(page, "Layouts…");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Tabs" })).toBeHidden();
});

test("Save Layout… asks for a name and sends the page's tabs, the current tab and the reference note, and says whether it replaced one", async ({ page }) => {
  await open(page, { layouts: both, loads: [writing], replaced: true });
  await run(page, "Layouts…");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: /^Reference/ }).locator(".reference-title")).toHaveText("Plan");
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 2, text: "# Draft\n", profile: "all" });
  await run(page, "Save Layout…");
  await page.getByRole("textbox", { name: "Name the layout" }).fill("  Writing  ");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Replaced the layout Writing.");
  expect(await asked(page, "saveLayout")).toEqual([{ type: "saveLayout", name: "Writing", tabs: ["Pier.md", "Draft.md"], current: 1, reference: "Trip/Plan.md" }]);
});

test("a save with no reference note pinned sends none, and a new name says it saved", async ({ page }) => {
  await open(page, { layouts: [], loads: [writing], replaced: false });
  await run(page, "Save Layout…");
  await page.getByRole("textbox", { name: "Name the layout" }).fill("Plain");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Saved the layout Plain.");
  expect(await asked(page, "saveLayout")).toEqual([{ type: "saveLayout", name: "Plain", tabs: ["Pier.md"], current: 0 }]);
});

test("⌘⌫ deletes the chosen layout and the list shows the rest", async ({ page }) => {
  await open(page, { layouts: both, loads: [writing], replaced: false });
  await run(page, "Layouts…");
  await page.keyboard.press("Meta+Backspace");
  await expect(list(page).getByRole("option")).toHaveText(["Writing2 tabs · Editor and Preview"]);
  await expect(page.locator(".toast")).toHaveText("Deleted the layout Reading.");
  expect(await asked(page, "deleteLayout")).toEqual([{ type: "deleteLayout", name: "Reading" }]);
});

test("with none saved Layouts… says how to save one, and a layout native cannot find says why", async ({ page }) => {
  await open(page, { layouts: [], loads: [{ problem: "No layout is saved as Writing." }], replaced: false });
  await run(page, "Layouts…");
  await expect(page.locator(".toast")).toHaveText("No layouts are saved. Save Layout… saves one.");
  await expect(list(page)).toHaveCount(0);
  await open(page, { layouts: both, loads: [{ problem: "No layout is saved as Writing." }], replaced: false });
  await run(page, "Layouts…");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("No layout is saved as Writing.");
  await expect(page.getByRole("tablist", { name: "Tabs" })).toBeHidden();
});
