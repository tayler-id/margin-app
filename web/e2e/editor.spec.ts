import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openEditorPage, receive, sent, webRoot } from "./editor-page";

const sample = "# Groceries\n\nBuy **oat milk** and ~~bread~~.\n";

test("the page tells native it is ready, with the hash of the bundle it loaded", async ({ page }) => {
  await openEditorPage(page);
  const bundleHash = readFileSync(join(webRoot, "bundle-hash.txt"), "utf8").trim();
  await expect.poll(() => sent(page)).toEqual([{ type: "ready", bundleHash }]);
});

test("openDocument shows the note with headings larger, marks dimmed and GFM strikethrough", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Groceries.md", text: sample, profile: "github" });
  await expect(page.locator(".cm-content")).toHaveText("# GroceriesBuy **oat milk** and ~~bread~~.");

  const style = await page.evaluate(() => {
    const lines = [...document.querySelectorAll(".cm-line")];
    const heading = lines[0]?.querySelector("span:not(:first-child)") ?? lines[0]?.lastElementChild;
    const mark = [...(lines[0]?.querySelectorAll("span") ?? [])].find((s) => s.textContent === "#");
    const struck = [...(lines[2]?.querySelectorAll("span") ?? [])].find((s) => s.textContent === "bread");
    const body = lines[2];
    if (!heading || !mark || !struck || !body) throw new Error("expected heading, mark, strikethrough and body elements");
    const css = (e: Element) => getComputedStyle(e);
    return {
      headingLarger: parseFloat(css(heading).fontSize) > parseFloat(css(body).fontSize),
      markDimmed: css(mark).color !== css(body).color,
      struck: css(struck).textDecorationLine,
    };
  });
  expect(style).toEqual({ headingLarger: true, markDimmed: true, struck: "line-through" });
});

test("text follows the light and dark appearance", async ({ page }) => {
  const luminance = async () =>
    page.evaluate(() => {
      const line = document.querySelector(".cm-line");
      if (!line) throw new Error("no editor line");
      const [r = 0, g = 0, b = 0] = (getComputedStyle(line).color.match(/[\d.]+/g) ?? []).map(Number);
      return Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
    });
  await page.emulateMedia({ colorScheme: "light" });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Groceries.md", text: sample, profile: "github" });
  expect(await luminance()).toBe(0);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await luminance()).toBe(1);
});

test("openDocument puts the caret at the selection it carries and scrolls it into view", async ({ page }) => {
  await openEditorPage(page);
  const lines = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");
  const at = lines.indexOf("line 300");
  await receive(page, { type: "openDocument", id: "Long.md", text: lines, profile: "github", selection: { anchor: at, head: at + 4 } });
  await expect(page.locator(".cm-line", { hasText: /^line 300$/ })).toBeInViewport();
  await page.locator(".cm-content").focus();
  await page.keyboard.type("row");
  await expect(page.locator(".cm-line", { hasText: /^row 300$/ })).toBeVisible();
});
