import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.59: Check Accessibility lists what an export of the note would miss, and the HTML export
// writes the note's language and a numbered table's caption as the table's own.

const note = ["---", "lang: fr-CA", "---", "# Quai", "", "![](pier.png)", "", "### Bateaux", "", "| Chose | Taille |", "| --- | --- |", "| Quai | 40 m |", "", "Table: Tailles {#tbl-tailles}", ""].join("\n");

async function open(page: Page, text = note): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Quai.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Check Accessibility");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Accessibility problems" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Alt text and caption" });
const saved = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string }).text;

test("the list holds the image with no description as an error and the skipped heading as a warning, each with its line, and the export's language", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["ErrorImage with no descriptionLine 6 · pier.png", "WarningSkips from level 1 to level 3Line 8 · Bateaux"]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("An export says its language is fr-CA.");
});

test("Enter on the image opens its Alt text and caption sheet, and what it saves is in the note", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await expect(sheet(page).getByLabel("Alt text")).toHaveValue("");
  await sheet(page).getByLabel("Alt text").fill("Un quai au crépuscule");
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  expect(await saved(page)).toBe(note.replace("![](pier.png)", "![Un quai au crépuscule](pier.png)"));
});

test("Enter on the second of two images that touch opens the sheet on that one", async ({ page }) => {
  await open(page, "![](a.png)![](b.png)\n");
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["ErrorImage with no descriptionLine 1 · a.png", "ErrorImage with no descriptionLine 1 · b.png"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await sheet(page).getByLabel("Alt text").fill("B");
  await page.keyboard.press("Enter");
  expect(await saved(page)).toBe("![](a.png)![B](b.png)\n");
});

test("Enter on the heading puts the caret at its start", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.type("X");
  expect(await saved(page)).toBe(note.replace("### Bateaux", "X### Bateaux"));
});

test("an edit made while the list is open moves its rows and their lines with the note", async ({ page }) => {
  await open(page);
  await run(page);
  await page.locator(".cm-line", { hasText: "Quai" }).first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Intro.");
  await expect(list(page).getByRole("option")).toHaveText(["ErrorImage with no descriptionLine 7 · pier.png", "WarningSkips from level 1 to level 3Line 9 · Bateaux"]);
  await list(page).getByRole("option").nth(1).click();
  await page.keyboard.type("X");
  expect(await saved(page)).toBe(note.replace("# Quai\n", "# Quai\nIntro.\n").replace("### Bateaux", "X### Bateaux"));
});

test("a note with nothing to fix says so with its language, or the page's without a lang, and opens no list", async ({ page }) => {
  await open(page, "---\nlang: de\n---\n# Hafen\n\n![Ein Hafen](hafen.png)\n\n## Boote\n");
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No accessibility problems. An export says its language is de.");
  await expect(list(page)).toHaveCount(0);
  const language = await page.evaluate(() => navigator.language);
  await open(page, "# Harbour\n");
  await run(page);
  await expect(page.locator(".toast")).toHaveText(`No accessibility problems. An export says its language is ${language}.`);
});

test("the HTML export writes the note's language on html and the table's caption inside the table, and without a lang the page's language", async ({ page }) => {
  await open(page);
  const read = (html: string) =>
    page.evaluate((given) => {
      const doc = new DOMParser().parseFromString(given, "text/html");
      return { lang: doc.documentElement.lang, caption: doc.querySelector("table")?.firstElementChild?.outerHTML ?? null, figcaptions: doc.querySelectorAll("figcaption").length };
    }, html);
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(await read(html)).toEqual({ lang: "fr-CA", caption: '<caption><span class="table-number">Table 1</span>: Tailles</caption>', figcaptions: 0 });
  await receive(page, { type: "openDocument", id: "Plain.md", epoch: 2, text: "# Plain\n", profile: "all" });
  const plain = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect((await read(plain.html)).lang).toBe(await page.evaluate(() => navigator.language));
});
