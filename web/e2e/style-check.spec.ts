import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.531: Check Style runs the project's Vale existence and substitution rules over the note's
// prose, lists the alerts and marks each match. The page asks native for the files, which this
// spec answers.

const vale = {
  ini: { text: "StylesPath = styles\nMinAlertLevel = suggestion\n[*.md]\nBasedOnStyles = House\n", path: "Trip/Pier.md" },
  files: [
    { path: "House/Hedges.yml", text: "extends: existence\nmessage: \"Remove '%s'.\"\nlevel: warning\nignorecase: true\ntokens: [arguably]\n" },
    { path: "House/Swaps.yml", text: "extends: substitution\nmessage: \"Use '%s' instead of '%s'.\"\nlevel: error\nswap:\n  utilize: use\n" },
    { path: "House/Caps.yml", text: "extends: capitalization\nmessage: x\nmatch: $title\n" },
  ],
};
const text = "# Pier\n\nArguably we utilize the pier.\n\n`arguably` stays code.\n";

async function open(page: Page, answer: unknown = vale): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "readValeFiles") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(given);
    };
  }, answer);
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Check Style");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Style alerts" });

test("the list shows each alert's level, rule, text and message, the note names the rule types not run, and the editor marks each match", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["House.HedgesWarningArguablyRemove 'Arguably'.", "House.SwapsErrorutilizeUse 'use' instead of 'utilize'."]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Not run: capitalization rules.");
  await expect(page.locator(".cm-style-alert")).toHaveText(["Arguably", "utilize"]);
  await expect(page.locator(".cm-style-alert").first()).toHaveAttribute("title", "Remove 'Arguably'.");
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "readValeFiles")).toEqual([{ type: "readValeFiles", id: "Trip/Pier.md" }]);
});

test("Enter selects the chosen match, closes the list and takes the marks away", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator(".cm-style-alert")).toHaveCount(0);
  await page.keyboard.type("employ");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe(text.replace("utilize", "employ"));
});

test("a match that is edited away loses its row and its mark, and the marks are neutral", async ({ page }) => {
  await open(page);
  await run(page);
  const color = await page.locator(".cm-style-alert").first().evaluate((node) => getComputedStyle(node).textDecorationColor);
  const secondary = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    document.body.append(probe);
    const found = getComputedStyle(probe).color;
    probe.remove();
    return found;
  });
  expect(color).toBe(secondary);
  await page.locator(".cm-style-alert", { hasText: "utilize" }).dblclick();
  await page.keyboard.type("use");
  await expect(page.locator(".cm-style-alert")).toHaveText(["Arguably"]);
  await expect(list(page).getByRole("option")).toHaveCount(1);
});

test("no .vale.ini says so", async ({ page }) => {
  await open(page, { missing: true });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No .vale.ini in this note's folder or a folder above it.");
});

test("an ini that names no styles for the note says so", async ({ page }) => {
  await open(page, { ini: { text: "StylesPath = styles\n[*.txt]\nBasedOnStyles = House\n", path: "Trip/Pier.md" }, files: vale.files });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("The .vale.ini names no styles for this note.");
});

test("rules that find nothing say so, with the rule types not run", async ({ page }) => {
  await open(page, { ini: vale.ini, files: [vale.files[2], { path: "House/Never.yml", text: "extends: existence\nmessage: x\ntokens: [zeppelin]\n" }] });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No style alerts in this note. Not run: capitalization rules.");
});
