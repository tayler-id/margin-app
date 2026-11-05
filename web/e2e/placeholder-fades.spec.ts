import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Panel anatomy", motion (U20), and the empty note's hint (U12).
async function open(page: Page, text: string, readOnly?: string): Promise<void> {
  await page.setViewportSize({ width: 640, height: 500 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
}

const fade = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((node) => {
    const style = getComputedStyle(node);
    return { name: style.animationName, seconds: style.animationDuration };
  });

async function selectWord(page: Page): Promise<void> {
  const box = await page.locator(".cm-line").first().boundingBox();
  if (!box) throw new Error("no line");
  await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
}

test("an empty note says how to start", async ({ page }) => {
  await open(page, "");
  await expect(page.locator(".cm-placeholder")).toHaveText("Start writing, or type / to insert a block");
  const color = await page.locator(".cm-placeholder").evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--tertiary-label)";
    document.body.append(probe);
    const tertiary = getComputedStyle(probe).color;
    probe.remove();
    return { shown: getComputedStyle(node).color, tertiary };
  });
  expect(color.shown).toBe(color.tertiary);
});

test("the hint goes once there is text", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("a");
  await expect(page.locator(".cm-placeholder")).toHaveCount(0);
});

test("a read-only empty note offers no way to start", async ({ page }) => {
  await open(page, "", "Locked in Finder");
  await expect(page.locator(".cm-placeholder")).toHaveCount(0);
});

test("the slash list fades in over 0.12 s", async ({ page }) => {
  await open(page, "");
  await page.keyboard.type("/");
  await page.locator(".cm-tooltip-autocomplete").waitFor();
  expect(await fade(page, ".cm-tooltip-autocomplete")).toEqual({ name: "margin-fade", seconds: "0.12s" });
});

test("the popover fades in over 0.12 s", async ({ page }) => {
  await open(page, "Words to select here");
  await selectWord(page);
  await page.locator(".cm-popover").waitFor();
  expect(await fade(page, ".cm-popover")).toEqual({ name: "margin-fade", seconds: "0.12s" });
});

test("reduced motion skips both fades", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "Words to select here\n\n");
  await selectWord(page);
  await page.locator(".cm-popover").waitFor();
  expect((await fade(page, ".cm-popover")).name).toBe("none");
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("/");
  await page.locator(".cm-tooltip-autocomplete").waitFor();
  expect((await fade(page, ".cm-tooltip-autocomplete")).name).toBe("none");
});
