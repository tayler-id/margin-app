import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

/** Every control the page shows that takes focus or a click, with no name VoiceOver could read. */
async function unnamed(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [role=button], [role=textbox], [role=listbox], [role=option], [tabindex]:not([tabindex='-1'])")];
    const visible = controls.filter((node) => node.getClientRects().length > 0);
    const named = (node: HTMLElement) => {
      const labelled = node.getAttribute("aria-labelledby")?.split(" ").map((id) => document.getElementById(id)?.textContent?.trim()).join("");
      return Boolean(node.getAttribute("aria-label")?.trim() || labelled || node.textContent?.trim() || (node as HTMLInputElement).placeholder || node.title);
    };
    return visible.filter((node) => !named(node)).map((node) => node.outerHTML.slice(0, 120));
  });
}

test("the note text has a name, and so does every control in the find bar, the outline and the shortcut sheet", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "# One\n\nWords\n\n## Two\n", profile: "all" });
  await expect(page.locator(".cm-content")).toHaveAttribute("aria-label", "Note");
  expect(await unnamed(page)).toEqual([]);
  await receive(page, { type: "runCommand", name: "findAndReplace", text: "Words" });
  expect(await unnamed(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await receive(page, { type: "runCommand", name: "outline" });
  expect(await unnamed(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await receive(page, { type: "commands", list: [{ id: "native.focusSearch", title: "Find Notes", place: "panel", group: "Panel", defaultKeys: [{ key: "l", mods: ["cmd"] }] }] });
  await receive(page, { type: "showShortcuts" });
  expect(await unnamed(page)).toEqual([]);
});
