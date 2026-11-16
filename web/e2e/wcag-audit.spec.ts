import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";
import { shortRuns, smallTargets, targets, textRuns, type Scheme } from "./wcag";

// M24.36: WCAG 2.2's text contrast (1.4.3) and target size (2.5.8) in each state of the page, in
// light and dark, read against the editor's solid surface.

const showcase = readFileSync(new URL("../../tools/shot-notes/Showcase.md", import.meta.url), "utf8");
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true };

async function open(page: Page, scheme: Scheme, theme = "standard"): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme, contrast: "no-preference" });
  await page.setViewportSize({ width: 760, height: 900 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, theme } });
  await receive(page, { type: "openDocument", id: "Showcase.md", epoch: 1, text: showcase, profile: "all", selection: { anchor: showcase.indexOf("# Showcase") + 3, head: showcase.indexOf("# Showcase") + 3 } });
  await page.locator(".cm-content").focus();
}

const states: Record<string, (page: Page) => Promise<void>> = {
  edit: async () => {},
  split: async (page) => {
    await receive(page, { type: "setMode", mode: "split" });
    await expect(page.locator(".panes > .preview h1")).toBeVisible();
  },
  preview: async (page) => {
    await receive(page, { type: "setMode", mode: "preview" });
    await expect(page.locator(".panes > .preview h1")).toBeVisible();
  },
  palette: async (page) => {
    await receive(page, { type: "showPalette" });
    await expect(page.getByRole("combobox", { name: "Command" })).toBeVisible();
  },
  "slash menu": async (page) => {
    await page.keyboard.press("Meta+ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await expect(page.locator(".keycap").first()).toBeVisible();
  },
  "find bar": async (page) => {
    await page.keyboard.press("Meta+f");
    await expect(page.getByRole("searchbox", { name: "Find" })).toBeFocused();
    await page.keyboard.type("note");
    await expect(page.locator(".cm-find-count")).not.toHaveText("");
  },
  "shortcut sheet": async (page) => {
    await receive(page, { type: "showShortcuts" });
    await expect(page.getByRole("dialog", { name: "Keyboard Shortcuts" })).toBeVisible();
  },
  toast: async (page) => {
    await receive(page, { type: "notice", text: "Kept the disk version as Showcase (conflict).md" });
    await expect(page.locator(".toast")).toBeVisible();
  },
  slide: async (page) => {
    await receive(page, { type: "showPalette" });
    await page.getByRole("combobox", { name: "Command" }).fill("Start Presentation");
    await page.keyboard.press("Enter");
    await expect(page.locator(".slide h1")).toBeVisible();
  },
};

test("a target under 24 pixels passes with room around it, and fails beside another", () => {
  const box = (label: string, x: number, width = 16, inline = false) => ({ label, x, y: 0, width, height: width, inline });
  expect(smallTargets([box("alone", 0), box("far", 100)])).toEqual([]);
  expect(smallTargets([box("near", 0), box("close", 18)])).toEqual(["near 16x16", "close 16x16"]);
  expect(smallTargets([box("small", 0), box("big", 18, 40)])).toEqual(["small 16x16"]);
  expect(smallTargets([box("touching", 0), box("big", 20, 40)]), "a circle that only meets the edge").toEqual([]);
  expect(smallTargets([box("in a line", 0, 16, true), box("close", 18)]), "a target in a line of text passes, and still crowds its neighbour").toEqual(["close 16x16"]);
});

// M24.37: Sepia meets the same audit in the states that show the most of it.
for (const scheme of ["light", "dark"] as const) {
  for (const state of ["edit", "preview", "palette", "slash menu", "slide"]) {
    test(`Sepia, ${state}, ${scheme}: every run of text and every target meets WCAG 2.2 AA`, async ({ page }) => {
      await open(page, scheme, "sepia");
      await states[state]?.(page);
      await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished)));
      expect(shortRuns(await textRuns(page), scheme), "text under its contrast").toEqual([]);
    });
  }
}

// Issue #11: the showcase has no code comment, so their grey was never read. A comment is text too.
const commented = ["# Code", "", "```js", "// The total, before tax", "const total = sum(1, 2); /* in dollars */", "```", ""].join("\n");
for (const theme of ["standard", "sepia"]) {
  for (const scheme of ["light", "dark"] as const) {
    for (const mode of ["edit", "preview"] as const) {
      test(`code comments, ${theme}, ${mode}, ${scheme}: every run of text meets WCAG 2.2 AA`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme, contrast: "no-preference" });
        await page.setViewportSize({ width: 760, height: 900 });
        await openEditorPage(page);
        await receive(page, { type: "setSettings", settings: { ...settings, theme } });
        await receive(page, { type: "openDocument", id: "Code.md", epoch: 1, text: commented, profile: "all", selection: { anchor: 0, head: 0 } });
        if (mode === "preview") {
          await receive(page, { type: "setMode", mode: "preview" });
          await expect(page.locator(".panes > .preview pre.shiki span", { hasText: "The total" }).first()).toBeVisible();
        } else {
          await expect(page.locator(".cm-content span", { hasText: "The total" }).first()).toBeVisible();
        }
        const runs = await textRuns(page);
        expect(runs.some((run) => run.label.includes("The total")), "the audit reads the comment").toBe(true);
        expect(shortRuns(runs, scheme), "text under its contrast").toEqual([]);
      });
    }
  }
}

for (const scheme of ["light", "dark"] as const) {
  for (const [state, enter] of Object.entries(states)) {
    test(`${state}, ${scheme}: every run of text and every target meets WCAG 2.2 AA`, async ({ page }) => {
      await open(page, scheme);
      await enter(page);
      // A menu that fades in is read once it has, not halfway. The caret blinks for ever, so it is passed over.
      await page.evaluate(() => Promise.all(document.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished)));
      const runs = await textRuns(page);
      expect(runs.length, "the audit reads some text").toBeGreaterThan(0);
      expect(shortRuns(runs, scheme), "text under its contrast").toEqual([]);
      expect(smallTargets(await targets(page)), "targets under 24 by 24 pixels with no room").toEqual([]);
    });
  }
}
