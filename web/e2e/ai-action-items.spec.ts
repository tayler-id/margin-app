import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.49: Pull Action Items reads the whole meeting note and proposes its action items under a heading at its end.

const note = "# Harbour meeting\n\nAda will send the budget by Friday.\n\n- [ ] Order buoys\n\nBo books the room.\n";

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Meeting.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function pull(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Pull Action Items" }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string): Promise<void> {
  await receive(page, { type: "aiText", run: 1, text });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
}

const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) return unsaved.text;
  const saves = await page.evaluate(() => (window as unknown as { __sent: { type: string; text: string }[] }).__sent.filter(({ type }) => type === "save").map(({ text }) => text));
  return saves.at(-1) ?? note;
}

test("Pull Action Items reads the whole note and lands its list under Action items at the end on Accept", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await pull(page);
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.actionItems", scope: "note", text: note.trimEnd() }]);
  await reply(page, "- [ ] Send the budget (Ada, Friday)\n- [ ] Book the room (Bo)\n");
  expect(await noteText(page)).toBe(note);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page)).toBe(`${note}\n## Action items\n\n- [ ] Send the budget (Ada, Friday)\n- [ ] Book the room (Bo)\n`);
});

test("a reply that is no task list is refused", async ({ page }) => {
  await open(page);
  await pull(page);
  await reply(page, "Ada sends the budget and Bo books the room.");
  await expect(proposal(page)).toContainText("Did not parse");
  expect(await noteText(page)).toBe(note);
});

test("an empty reply says the note holds no action items", async ({ page }) => {
  await open(page);
  await pull(page);
  await reply(page, "\n");
  await expect(proposal(page)).toContainText("The note holds no action items.");
  expect(await noteText(page)).toBe(note);
});
