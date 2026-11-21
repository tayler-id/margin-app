import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M41.9: Meeting Notes from Transcript reads a transcript Transcribe Audio… wrote, with its times, and
// lands Summary, Decisions and Action items below it as a proposal. Text with no times goes nowhere.

const transcript = "# Harbour meeting\n\n![Recording](attachments/2026-11-21%2010.31.00.m4a)\n\n[00:00] We agreed to paint the north lamps before winter. Ada will send the budget by Friday.\n\n[01:12] Bo books the room for the next meeting.\n";
const notes = "## Summary\n\nThe meeting planned the lamps' winter work.\n\n## Decisions\n\n- Paint the north lamps before winter\n\n## Action items\n\n- [ ] Send the budget (Ada, Friday)\n- [ ] Book the room (Bo)";

async function open(page: Page, text: string): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Meeting.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function meetingNotes(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Meeting Notes from Transcript" }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string): Promise<void> {
  await receive(page, { type: "aiText", run: 1, text });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
}

const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

async function noteText(page: Page, before: string): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) return unsaved.text;
  const saves = await page.evaluate(() => (window as unknown as { __sent: { type: string; text: string }[] }).__sent.filter(({ type }) => type === "save").map(({ text }) => text));
  return saves.at(-1) ?? before;
}

test("the whole transcript goes, and Summary, Decisions and Action items land below it on Accept", async ({ page }) => {
  await open(page, transcript);
  await meetingNotes(page);
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.meetingNotes", scope: "note", text: transcript.trimEnd() }]);
  await reply(page, notes);
  expect(await noteText(page, transcript)).toBe(transcript);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page, transcript)).toBe(`${transcript}\n${notes}\n`);
});

test("text with no transcript times goes nowhere and says what the command reads", async ({ page }) => {
  const plain = "# Harbour meeting\n\nWe agreed to paint the north lamps.\n";
  await open(page, plain);
  await meetingNotes(page);
  await expect(proposal(page)).toContainText("Meeting Notes from Transcript reads a transcript with times, such as [01:15]. Transcribe Audio… writes one.");
  expect(await runs(page)).toEqual([]);
  expect(await noteText(page, plain)).toBe(plain);
});

test("a reply without the three headings in order is refused", async ({ page }) => {
  await open(page, transcript);
  await meetingNotes(page);
  await reply(page, "## Action items\n\n- [ ] Send the budget (Ada, Friday)\n\n## Summary\n\nLamps.");
  await expect(proposal(page)).toContainText("Did not parse");
  expect(await noteText(page, transcript)).toBe(transcript);
});
