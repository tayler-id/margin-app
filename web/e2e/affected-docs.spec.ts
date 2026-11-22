import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M36.5: Affected Docs… and Update Snippet (D51). This spec answers for native.
type Sent = { type: string; [key: string]: unknown };

const note = "# Users\n\n```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e\nb\nc\n```\n\nAfter\n";

async function open(page: Page, text: string, answers: Record<string, unknown>): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      if (message.type in given) return Promise.resolve(given[message.type]);
      return sent;
    };
  }, answers);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const toast = (page: Page) => page.locator(".toast");
const unsaved = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

async function run(page: Page, command: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill(command);
  await page.keyboard.press("Enter");
}

test("Update Snippet proposes the source's current lines and hash, and the note changes only on Accept", async ({ page }) => {
  await open(page, note, { readRepoLines: { text: "B\nC\nD", sha: "0123456789ab" } });
  await page.locator(".cm-line", { hasText: /^b$/ }).click();
  await run(page, "Update Snippet");
  const proposal = page.getByRole("region", { name: "Snippet from api/src/user.ts#L2-L3" });
  await expect(proposal).toBeVisible();
  expect(await sent(page, "readRepoLines")).toEqual([{ type: "readRepoLines", repository: "api", path: "src/user.ts", from: 2, to: 3 }]);
  expect(await unsaved(page)).toBeNull();
  await expect(proposal.locator(".cm-proposal-usage")).toHaveText("From api/src/user.ts#L2-L3");
  await proposal.getByRole("button", { name: "Accept All" }).click();
  // The page saves on its own after Accept. No AI wrote the lines, so the save records no AI authorship.
  await expect.poll(async () => ((await sent(page, "save")).at(-1) as { text?: string } | undefined)?.text).toBe("# Users\n\n```ts origin=api/src/user.ts#L2-L3 sha=0123456789ab\nB\nC\nD\n```\n\nAfter\n");
  expect(((await sent(page, "save")).at(-1) as { authorship?: unknown }).authorship).toBeUndefined();
});

test("Update Snippet on a snippet that matches its source says so and proposes nothing", async ({ page }) => {
  await open(page, note, { readRepoLines: { text: "b\nc", sha: "6c516cfc306e" } });
  await page.locator(".cm-line", { hasText: /^c$/ }).click();
  await run(page, "Update Snippet");
  await expect(toast(page)).toHaveText("This snippet matches its source.");
  await expect(page.getByRole("region", { name: /Snippet from/ })).toHaveCount(0);
});

test("Update Snippet outside a snippet, or on lines that went, says why", async ({ page }) => {
  await open(page, note, { readRepoLines: { problem: "src/user.ts has 1 lines." } });
  await page.locator(".cm-line", { hasText: "After" }).click();
  await run(page, "Update Snippet");
  await expect(toast(page)).toHaveText("Put the caret in a snippet from a repository.");
  await page.locator(".cm-line", { hasText: /^b$/ }).click();
  await run(page, "Update Snippet");
  await expect(toast(page)).toHaveText("src/user.ts has 1 lines.");
  expect(await unsaved(page)).toBeNull();
});

test("Affected Docs… lists each snippet and link under its note, and Enter opens the note at it", async ({ page }) => {
  await open(page, "# Index\n", {
    listAffected: {
      rows: [
        { note: "Docs/API.md", title: "API", line: 3, kind: "changed", origin: "api/src/user.ts#L2-L3", source: "```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e" },
        { note: "Docs/API.md", title: "API", line: 9, kind: "link", origin: "api/src/old.ts", source: "See [old](repo:api/src/old.ts)." },
        { note: "Plan.md", title: "Plan", line: 4, kind: "gone", origin: "api/src/gone.ts#L1-L2", source: "```ts origin=api/src/gone.ts#L1-L2 sha=6c516cfc306e" },
      ],
    },
  });
  await run(page, "Affected Docs");
  const options = page.getByRole("listbox", { name: "Affected docs" }).getByRole("option");
  await expect(options).toHaveText(["Docs/APIChangedapi/src/user.ts#L2-L3", "Link to a gone fileapi/src/old.ts", "PlanFile goneapi/src/gone.ts#L1-L2"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "openAffected")).toEqual([{ type: "openAffected", id: "Plan.md", line: 4, text: "```ts origin=api/src/gone.ts#L1-L2 sha=6c516cfc306e" }]);
});

test("Affected Docs… with nothing affected says so", async ({ page }) => {
  await open(page, "# Index\n", { listAffected: { rows: [] } });
  await run(page, "Affected Docs");
  await expect(page.locator(".cm-outline-empty")).toHaveText("Every snippet matches its source");
});
