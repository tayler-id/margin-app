import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": these commands write new text as a proposal, so the note changes only on Accept.
const note = "# One\n\nFirst part of it\n\n# Two\n\nSecond part of it\n";

let opened = "";

async function open(page: Page, text = note): Promise<void> {
  opened = text;
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function command(page: Page, title: string): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: title }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string, run = 1): Promise<void> {
  await receive(page, { type: "aiText", run, text });
  await receive(page, { type: "aiDone", run, finish: { kind: "done" } });
}

async function selectLine(page: Page, downs: number): Promise<void> {
  for (let at = 0; at < downs; at += 1) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Meta+ArrowRight");
}

/** What the note holds. Flush answers null when the page has nothing unsaved. */
async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) {
    opened = unsaved.text;
    return opened;
  }
  const saves = await page.evaluate(() => (window as unknown as { __sent: { type: string; text: string }[] }).__sent.filter(({ type }) => type === "save").map(({ text }) => text));
  return saves.at(-1) ?? opened;
}

const acceptAll = (page: Page) => proposal(page).getByRole("button", { name: "Accept All" }).click();
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

test("Write Outline reads the whole note from a caret in a section, and lands below it on Accept", async ({ page }) => {
  await open(page);
  await command(page, "Write Outline");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.outline", scope: "note", text: note.trimEnd() }]);
  await reply(page, "- One\n- Two\n");
  await expect(proposal(page)).toContainText("- One");
  expect(await noteText(page)).toBe(note);
  await acceptAll(page);
  expect(await noteText(page)).toBe("# One\n\nFirst part of it\n\n# Two\n\nSecond part of it\n\n- One\n- Two\n");
});

test("Summarize reads a selection, lands right below it, and Reject leaves the note", async ({ page }) => {
  await open(page);
  await selectLine(page, 2);
  await command(page, "Summarize");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.summarize", scope: "selection", text: "First part of it" }]);
  await reply(page, "A first part.");
  await proposal(page).getByRole("button", { name: "Reject change 1" }).click();
  await expect(proposal(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(note);
  await command(page, "Summarize");
  await reply(page, "A first part.", 2);
  await acceptAll(page);
  expect(await noteText(page)).toBe("# One\n\nFirst part of it\n\nA first part.\n\n# Two\n\nSecond part of it\n");
});

test("Notes to Draft replaces the caret's section on Accept, and only then", async ({ page }) => {
  await open(page);
  for (let at = 0; at < 4; at += 1) await page.keyboard.press("ArrowDown");
  await command(page, "Notes to Draft");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.notesToDraft", scope: "section", text: "# Two\n\nSecond part of it" }]);
  await reply(page, "# Two\n\nSecond part reads well now.");
  expect(await noteText(page)).toBe(note);
  await acceptAll(page);
  expect(await noteText(page)).toBe("# One\n\nFirst part of it\n\n# Two\n\nSecond part reads well now.\n");
});

test("Suggest Headings reads the note and adds each heading as its own change", async ({ page }) => {
  await open(page, "# One\n\nFirst thing\n\nSecond thing\n");
  await command(page, "Suggest Headings");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.suggestHeadings", scope: "note", text: "# One\n\nFirst thing\n\nSecond thing" }]);
  await reply(page, "# One\n\n## Start\n\nFirst thing\n\n## Next\n\nSecond thing");
  await expect(proposal(page).getByRole("button", { name: "Accept change 2" })).toBeVisible();
  expect(await noteText(page)).toBe("# One\n\nFirst thing\n\nSecond thing\n");
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
  await proposal(page).getByRole("button", { name: "Reject change 2" }).click();
  expect(await noteText(page)).toBe("# One\n\n## Start\n\nFirst thing\n\nSecond thing\n");
});

test("Suggest Title reads the whole note and replaces its title on Accept", async ({ page }) => {
  await open(page);
  await selectLine(page, 2);
  await command(page, "Suggest Title");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.suggestTitle", scope: "note", text: note.trimEnd() }]);
  await reply(page, '"A better title."\n');
  expect(await noteText(page)).toBe(note);
  await acceptAll(page);
  expect(await noteText(page)).toBe("# A better title\n\nFirst part of it\n\n# Two\n\nSecond part of it\n");
});

test("with no title, Suggest Title goes on top, below any front matter", async ({ page }) => {
  await open(page, "---\nflavor: gfm\n---\nNo title here\n");
  await command(page, "Suggest Title");
  await reply(page, "# Fresh");
  await acceptAll(page);
  expect(await noteText(page)).toBe("---\nflavor: gfm\n---\n# Fresh\n\nNo title here\n");
});

test("a reply with no title leaves the note's title alone", async ({ page }) => {
  await open(page);
  await command(page, "Suggest Title");
  await reply(page, "   ");
  await expect(proposal(page).getByRole("button", { name: "Accept All" })).toHaveCount(0);
  expect(await noteText(page)).toBe(note);
});

test("Suggest Title sends a long note's first 1,000 words", async ({ page }) => {
  await open(page, "word ".repeat(1500));
  await command(page, "Suggest Title");
  await expect.poll(async () => ((await runs(page)) as unknown as { text: string }[])[0]?.text.split(" ").length).toBe(1000);
});

test("a new capitalized word in new text is not called a changed name", async ({ page }) => {
  await open(page, "We shipped 42 units\n");
  await command(page, "Summarize");
  await reply(page, "Overall, shipping went well.");
  await expect(proposal(page)).not.toContainText("changed");
  await acceptAll(page);
  expect(await noteText(page)).toBe("We shipped 42 units\n\nOverall, shipping went well.\n");
});

test("a number the source held needs no second look, and one it did not is flagged", async ({ page }) => {
  await open(page, "We shipped 42 units\n");
  await command(page, "Summarize");
  await reply(page, "42 units went out.");
  await acceptAll(page);
  await expect(proposal(page)).toHaveCount(0);
  expect(await noteText(page)).toBe("We shipped 42 units\n\n42 units went out.\n");
  await command(page, "Summarize");
  await reply(page, "43 units went out.", 2);
  await expect(proposal(page)).toContainText("Number changed");
  await acceptAll(page);
  await expect(proposal(page)).toBeVisible();
  expect(await noteText(page)).toBe("We shipped 42 units\n\n42 units went out.\n");
});
