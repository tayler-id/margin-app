import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M18.6: Draft from Template. The user picks a template, the notes go to the model with the
// template's text, and the reply is a proposal, so the note changes only on Accept.

const notes = "# Standup\n\nada: api is slow, cache it\ngrace: ship on friday\n";
const draft = "# Standup\n\n- Status: Draft\n- Owner: Ada\n- Date: 2026-11-12\n\n## Problem\n\nThe api is slow.\n\n## Goals\n\nShip on Friday.";
const spec = "# Standup\n\n- Status: Draft\n- Owner: name\n- Date: 2026-11-12\n\n## Problem\n\n\n\n## Goals\n\n## Out of scope\n\n## Design\n\n## Open questions\n";

let opened = "";

async function open(page: Page, text = notes, noteIds: string[] = []): Promise<void> {
  opened = text;
  await page.setViewportSize({ width: 700, height: 600 });
  await page.clock.setFixedTime(new Date(2026, 10, 12, 9, 5));
  await openEditorPage(page, { noteIds });
  await receive(page, { type: "openDocument", id: "Work/Standup.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const chooser = (page: Page) => page.getByRole("listbox", { name: "Templates" });
const filter = (page: Page) => page.getByRole("combobox", { name: "Choose a template" });
/** A run the page asked native for. */
interface Run {
  type: string;
  run: number;
  command: string;
  scope: string;
  text: string;
  detail?: string;
}

const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: Run[] }).__sent.filter(({ type }) => type === "aiRun"));

async function ask(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Draft from Template" }).click();
  await expect(chooser(page)).toBeVisible();
}

async function reply(page: Page, text: string, run = 1): Promise<void> {
  await receive(page, { type: "aiText", run, text });
  await receive(page, { type: "aiDone", run, finish: { kind: "done" } });
}

async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) opened = unsaved.text;
  return opened;
}

test("Draft from Template asks which template, with the caret in the list's filter", async ({ page }) => {
  await open(page);
  await receive(page, { type: "templates", list: [{ name: "Retro", text: "# $TITLE retro\n\n## Went well\n" }] });
  await ask(page);
  await expect(chooser(page).getByRole("option")).toHaveText(["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record", "Retro"]);
  await expect(filter(page)).toBeFocused();
  expect(await runs(page)).toEqual([]);
});

test("the notes go with the template's text, printed for this note", async ({ page }) => {
  await open(page);
  await ask(page);
  await chooser(page).getByRole("option", { name: "Spec" }).click();
  await expect(proposal(page)).toBeVisible();
  // A run reads the note without its last line end.
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.draftFromTemplate", scope: "note", text: notes.trimEnd(), detail: spec }]);
});

test("the reply is a proposal, and the note changes only on Accept", async ({ page }) => {
  await open(page);
  await ask(page);
  await chooser(page).getByRole("option", { name: "Spec" }).click();
  await reply(page, draft);
  await expect(proposal(page)).toContainText("Proposal");
  expect(await noteText(page)).toBe(notes);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page)).toBe(`${draft}\n`);
});

test("Discard leaves the note as it was", async ({ page }) => {
  await open(page);
  await ask(page);
  await chooser(page).getByRole("option", { name: "Spec" }).click();
  await reply(page, draft);
  await proposal(page).getByRole("button", { name: "Discard" }).click();
  await expect(proposal(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(notes);
});

test("the template's own date and headings raise no flag, and a number the model made up does", async ({ page }) => {
  await open(page);
  await ask(page);
  await chooser(page).getByRole("option", { name: "Spec" }).click();
  await reply(page, draft);
  await expect(proposal(page)).toContainText("Proposal");
  await expect(proposal(page).locator(".cm-proposal-flag")).toHaveCount(0);
  await proposal(page).getByRole("button", { name: "Discard" }).click();
  await ask(page);
  await chooser(page).getByRole("option", { name: "Spec" }).click();
  await reply(page, draft.replace("Ship on Friday.", "Ship on Friday, for 4000."), 2);
  await expect(proposal(page).locator(".cm-proposal-flag")).toHaveText(["! Number changed"]);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page)).not.toContain("4000");
});

test("a template from the notes folder is sent as its own text", async ({ page }) => {
  await open(page);
  await receive(page, { type: "templates", list: [{ name: "Retro", text: "# $TITLE retro\n\n## Went well\n\n${1:what}\n" }] });
  await ask(page);
  await filter(page).fill("ret");
  await expect(chooser(page).getByRole("option")).toHaveText(["Retro"]);
  await page.keyboard.press("Enter");
  await expect(proposal(page)).toBeVisible();
  expect((await runs(page)).map(({ detail }) => detail)).toEqual(["# Standup retro\n\n## Went well\n\nwhat\n"]);
});

test("with text selected, only the selection is read and replaced", async ({ page }) => {
  await open(page);
  const from = notes.indexOf("ada:");
  await receive(page, { type: "openDocument", id: "Work/Standup.md", epoch: 2, text: notes, profile: "all", selection: { anchor: from, head: notes.length - 1 } });
  await page.locator(".cm-content").focus();
  await ask(page);
  await chooser(page).getByRole("option", { name: "Journal" }).click();
  await expect(proposal(page)).toBeVisible();
  expect((await runs(page)).map(({ scope, text }) => [scope, text])).toEqual([["selection", "ada: api is slow, cache it\ngrace: ship on friday"]]);
  await reply(page, "Ada will cache the API. Grace ships on Friday.");
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page)).toBe("# Standup\n\nAda will cache the API. Grace ships on Friday.\n");
});

test("with Claude the bar names the template and counts its words with the note's", async ({ page }) => {
  await open(page);
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
  await receive(page, { type: "setAI", enabled: true, claude });
  await ask(page);
  await chooser(page).getByRole("option", { name: "Journal" }).click();
  // 12 words of notes and the Journal template's 4: "# Standup", the date and the time.
  await expect(proposal(page)).toContainText("Claude gets this note and the Journal template, 16 words");
  expect(await runs(page)).toEqual([]);
});

test("the list of templates takes the place of a list of notes that was open", async ({ page }) => {
  await open(page, notes, ["Style.md"]);
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Check Against" }).click();
  await expect(page.getByRole("listbox", { name: "Notes" })).toBeVisible();
  await receive(page, { type: "runCommand", name: "ai.draftFromTemplate" });
  await expect(chooser(page).getByRole("option")).toHaveText(["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"]);
  await expect(page.getByRole("listbox", { name: "Notes" })).toHaveCount(0);
  await expect(filter(page)).toBeFocused();
});

test("Esc in the list of templates sends nothing and leaves the note", async ({ page }) => {
  await open(page);
  await ask(page);
  await filter(page).press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
  expect(await noteText(page)).toBe(notes);
  await expect(page.locator(".cm-content")).toBeFocused();
});
