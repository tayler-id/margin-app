import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M32.7 in the built page: `.margin/hooks.json` runs Format document on save, so its change is in
// the text native writes, and an open hook that would edit the note is refused, so opening the
// note leaves nothing to save.

const noteText = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((node) => node.textContent).join("\n"));
async function palette(page: Page, title: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill(title);
  await expect(page.getByRole("option", { name: new RegExp(`^${title}`) }).first()).toBeVisible();
  await page.keyboard.press("Enter");
}

/** Types at the caret and sends native's message before any save timer can fire, as a flush, a switch or a close does. */
const typeThen = (page: Page, text: string, message: unknown) =>
  page.evaluate(
    async ({ text, message }) => {
      document.execCommand("insertText", false, text);
      await new Promise((resume) => setTimeout(resume, 0));
      return (window as unknown as { margin: { receive(m: unknown): Promise<unknown> } }).margin.receive(message);
    },
    { text, message },
  );

const saves = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "save").map((message) => (message as { text: string }).text);

test("a save hook's change is in the text the save sends, and in the editor", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"save": "editor.formatDocument"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha  \n\n\n\nbeta", profile: "all", selection: { anchor: 15, head: 15 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("!");
  await expect.poll(() => saves(page)).toEqual(["alpha\n\nbeta!\n"]);
  expect(await noteText(page)).toBe("alpha\n\nbeta!\n");
});

test("an open hook that would edit the note is refused, so the note opens as it is with nothing to save", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"open": "editor.formatDocument"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha  \n\n\n\nbeta", profile: "all", selection: { anchor: 0, head: 0 } });
  await expect(page.locator(".toast")).toHaveText("The open hook left the note as it was. Format document changes the text, and opening a note never writes it.");
  expect(await noteText(page)).toBe("alpha  \n\n\n\nbeta");
  expect(await receive(page, { type: "flush" })).toBeNull();
  expect(await saves(page)).toEqual([]);
});

test("an open hook that changes no text runs on the note just opened", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"open": "editor.foldSection"}\n' });
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: "# One\n\nbody\n\n# Two\n\nmore", profile: "all", selection: { anchor: 0, head: 0 } });
  await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(1);
  expect(await page.locator(".cm-line", { hasText: "body" }).count()).toBe(0);
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("a save hook that runs while a macro is recorded is not kept in the macro", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"save": "editor.formatDocument"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha  \n\n\n\nbeta", profile: "all", selection: { anchor: 15, head: 15 } });
  await palette(page, "Record Macro");
  await page.locator(".cm-content").focus();
  await page.keyboard.type("!");
  await expect.poll(() => saves(page)).toEqual(["alpha\n\nbeta!\n"]);
  await palette(page, "Stop Recording");
  await expect(page.locator(".toast")).toHaveText("Nothing was recorded.");
});

test("a hook that names Record Macro is refused, and the note is saved as it was", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"save": "macro.record"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha  ", profile: "all", selection: { anchor: 7, head: 7 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("!");
  await expect.poll(() => saves(page)).toEqual(["alpha  !"]);
  await expect(page.locator(".toast")).toHaveText("The save hook left the note as it was. Record Macro cannot run as a hook.");
});

test("a save that cannot wait runs the save hook too: a flush, a switch to another note and a close", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "hooks", text: '{"save": "editor.formatDocument"}\n' });
  await receive(page, { type: "openDocument", id: "One.md", epoch: 1, text: "a  \n\n\n\nb", profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  expect(await typeThen(page, "!", { type: "flush" })).toMatchObject({ id: "One.md", text: "!a\n\nb\n" });
  await receive(page, { type: "openDocument", id: "Two.md", epoch: 2, text: "c  \n\n\n\nd", profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  expect(await typeThen(page, "!", { type: "openDocument", id: "Three.md", epoch: 3, text: "e  \n\n\n\nf", profile: "all", selection: { anchor: 0, head: 0 } })).toMatchObject({ id: "Two.md", text: "!c\n\nd\n" });
  await page.locator(".cm-content").focus();
  expect(await typeThen(page, "!", { type: "closeDocument", id: "Three.md" })).toMatchObject({ id: "Three.md", text: "!e\n\nf\n" });
  expect(await saves(page)).toEqual([]);
});

test("a macro can be the save hook, and its commands run on the text being saved", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "macros", list: [{ name: "Tidy", commands: ["editor.formatDocument"] }] });
  await receive(page, { type: "hooks", text: '{"save": "macro.run.Tidy"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha  \n\n\n\nbeta", profile: "all", selection: { anchor: 15, head: 15 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("!");
  await expect.poll(() => saves(page)).toEqual(["alpha\n\nbeta!\n"]);
});

test("a macro that holds a plugin's command is refused as a hook, so opening a note never waits on a plugin", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "macros", list: [{ name: "Tidy", commands: ["plugin.probe.shout"] }] });
  await receive(page, { type: "hooks", text: '{"open": "macro.run.Tidy"}\n' });
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "alpha", profile: "all", selection: { anchor: 0, head: 0 } });
  await expect(page.locator(".toast")).toHaveText("The open hook left the note as it was. Tidy holds plugin.probe.shout, which answers later, so it cannot run as a hook.");
  expect(await receive(page, { type: "flush" })).toBeNull();
});
