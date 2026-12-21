import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.48: a conditional section shows in the preview under its label, and each export keeps what its format allows.

const text = ["# Plan", "", '::: {.content-visible when-format="pdf"}', "Paper only.", ":::", "", '::: {.content-hidden when-format="pdf"}', "Screen only.", ":::", "", "Both.", ""].join("\n");

async function open(page: Page, note: string, profile = "all"): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile });
}

test("the preview shows every section under a label that names the exports keeping it", async ({ page }) => {
  await open(page, text);
  await receive(page, { type: "setMode", mode: "preview" });
  const sections = page.locator(".panes > .preview .conditional");
  await expect(sections).toHaveCount(2);
  await expect(sections.nth(0)).toContainText("Paper only.");
  await expect(sections.nth(1)).toContainText("Screen only.");
  const labels = await sections.evaluateAll((elements) => elements.map((element) => getComputedStyle(element, "::before").content));
  expect(labels).toEqual(['"Only in PDF"', '"Only in HTML"']);
});

test("the HTML keeps its sections without labels, and the print copy keeps the PDF's", async ({ page }) => {
  await open(page, text);
  const reply = (await receive(page, { type: "renderHTML" })) as { html: string; print?: string; text: string };
  expect(reply.html).toContain("Screen only.");
  expect(reply.html).not.toContain("Paper only.");
  expect(reply.html).not.toContain('class="conditional"');
  expect(reply.print).toContain("Paper only.");
  expect(reply.print).not.toContain("Screen only.");
  expect(reply.print).not.toContain('class="conditional"');
  expect(reply.text).toBe("Plan\n\nScreen only.\n\nBoth.\n");
});

test("a note with no conditional section sends no print copy", async ({ page }) => {
  await open(page, "# Plan\n\nBoth.\n");
  const reply = (await receive(page, { type: "renderHTML" })) as { print?: string };
  expect(reply.print).toBeUndefined();
});
