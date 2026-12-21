import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.281: native asks the page to draw each note of the notes folder as one HTML document, as
// Export… draws the open note, and the open note stays as it was.

type Rendered = { title: string; html: string; text: string };

test("renderNote draws a note's text as a document with its title, headings, links and pictures", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n\nMine.\n", profile: "all" });
  const reply = (await receive(page, { type: "renderNote", id: "Work/Plan.md", text: "# Plan\n\nSee [[Draft]] and ![](p.png).\n" })) as Rendered;
  expect(reply.title).toBe("Plan");
  expect(reply.html).toMatch(/^<!doctype html>/);
  expect(reply.html).toContain("<title>Plan</title>");
  expect(reply.html).toMatch(/<h1[^>]*>Plan<\/h1>/);
  expect(reply.html).toContain('data-target="Draft"');
  expect(reply.html).toContain('src="margin-file:///Work/p.png"');
  expect(await receive(page, { type: "flush" })).toBeNull();
  await expect(page.locator(".cm-content")).toContainText("Mine.");
});

test("a note's own flavor decides what its page draws", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n", profile: "all" });
  const reply = (await receive(page, { type: "renderNote", id: "Plain.md", text: "---\nflavor: commonmark\n---\n# Plain\n\nSee [[Draft]].\n" })) as Rendered;
  expect(reply.html).not.toContain("data-target");
  expect(reply.html).toContain("[[Draft]]");
});
