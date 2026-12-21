import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M41.8: Transcribe Audio…. Native names the recording it copied into the attachments folder, the
// page links it on a line of its own, and native's transcript lands below that link as a proposal.
// The preview plays a linked recording. Native's messages are this spec's.

const path = "attachments/2026-11-14 12.00.00.m4a";
const link = "![Recording](../attachments/2026-11-14%2012.00.00.m4a)";

async function open(page: Page, text: string, caret: number): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const unsaved = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

test("the recording is linked in a paragraph after the caret's line, and its transcript lands below the link on Accept", async ({ page }) => {
  const text = "# Pier\n\nThe pier at dusk.\n\nAfter.\n";
  await open(page, text, text.indexOf(" at dusk"));
  await receive(page, { type: "runCommand", name: "insertAudio", text: path });
  const linked = `# Pier\n\nThe pier at dusk.\n\n${link}\n\nAfter.\n`;
  expect(await unsaved(page)).toBe(linked);
  await receive(page, { type: "transcript", id: "Trip/Pier.md", path, markdown: "[00:00] Check the lamps at dusk.\n\n[00:08] Low water is at 6." });
  await expect(proposal(page)).toBeVisible();
  expect(await unsaved(page)).toBeNull();
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await unsaved(page)).toBe(`# Pier\n\nThe pier at dusk.\n\n${link}\n\n[00:00] Check the lamps at dusk.\n\n[00:08] Low water is at 6.\n\nAfter.\n`);
});

test("on an empty line the link takes the line", async ({ page }) => {
  const text = "# Pier\n\n\nAfter.\n";
  await open(page, text, "# Pier\n\n".length);
  await receive(page, { type: "runCommand", name: "insertAudio", text: path });
  expect(await unsaved(page)).toBe(`# Pier\n\n${link}\nAfter.\n`);
});

test("a transcript whose link is gone, or that is for another note, lands nowhere and says why", async ({ page }) => {
  const text = "# Pier\n\nNo recording here.\n";
  await open(page, text, 0);
  await receive(page, { type: "transcript", id: "Trip/Pier.md", path, markdown: "[00:00] Check the lamps at dusk." });
  await expect(page.locator(".toast").last()).toHaveText("The recording's link is gone from the note, so its transcript did not land.");
  await receive(page, { type: "transcript", id: "Trip/Other.md", path, markdown: "[00:00] Check the lamps at dusk." });
  await expect(page.locator(".toast").last()).toHaveText("The transcript did not land, since another note is open now.");
  await expect(proposal(page)).toHaveCount(0);
  expect(await unsaved(page)).toBeNull();
});

test("the preview plays a linked recording, named by its alt text", async ({ page }) => {
  await open(page, "# Pier\n\n![Recording](attachments/Harbour%20talk.m4a)\n\n![A lamp](attachments/lamp.png)\n", 0);
  await receive(page, { type: "setMode", mode: "preview" });
  const player = page.locator("article.preview audio");
  await expect(player).toHaveCount(1);
  await expect(player).toHaveAttribute("src", "margin-file:///Trip/attachments/Harbour%20talk.m4a");
  await expect(player).toHaveAttribute("aria-label", "Recording");
  await expect(player).toHaveAttribute("controls", "");
  await expect(page.locator("article.preview img")).toHaveCount(1);
});
