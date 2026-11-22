import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M36.4: Insert Snippet from Repository… and repo: links. This spec answers for native.
type Sent = { type: string; [key: string]: unknown };

const note = "# Users\n\nThe model:\n\nAfter\n";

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

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Insert Snippet from Repository");
  await page.keyboard.press("Enter");
}

test("Insert Snippet from Repository… picks a repository, a file and its lines, and puts the snippet under the caret", async ({ page }) => {
  await open(page, note, {
    listRepositories: { repositories: [{ name: "api" }, { name: "web" }] },
    pickRepoFile: { path: "src/user.ts" },
    readRepoLines: { text: "b\nc", sha: "6c516cfc306e" },
  });
  await page.locator(".cm-line", { hasText: "The model:" }).click();
  await page.keyboard.press("End");
  await run(page);
  await expect(page.getByRole("listbox", { name: "Repositories" }).getByRole("option")).toHaveText(["api", "web"]);
  await page.keyboard.press("Enter");
  await page.getByPlaceholder("Lines, such as 10-20").fill("2-3");
  await page.keyboard.press("Enter");
  // The page saves the note on its own after an edit, so the text is read from what it saved.
  await expect.poll(async () => ((await sent(page, "save")).at(-1) as { text?: string } | undefined)?.text).toBe("# Users\n\nThe model:\n```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e\nb\nc\n```\n\nAfter\n");
  expect(await sent(page, "pickRepoFile")).toEqual([{ type: "pickRepoFile", repository: "api" }]);
  expect(await sent(page, "readRepoLines")).toEqual([{ type: "readRepoLines", repository: "api", path: "src/user.ts", from: 2, to: 3 }]);
});

test("with no repository it says where to add one", async ({ page }) => {
  await open(page, note, { listRepositories: { repositories: [] } });
  await run(page);
  await expect(toast(page)).toHaveText("Add a repository in Settings, General first.");
});

test("a read native refuses says why, and the note stays as it was", async ({ page }) => {
  await open(page, note, {
    listRepositories: { repositories: [{ name: "api" }] },
    pickRepoFile: { path: "src/user.ts" },
    readRepoLines: { problem: "src/user.ts has 4 lines." },
  });
  await run(page);
  await page.getByPlaceholder("Lines, such as 10-20").fill("9-12");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("src/user.ts has 4 lines.");
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("a repo: link keeps its address in the preview and a click asks native to open it", async ({ page }) => {
  await open(page, "See [the user model](repo:api/src/user.ts#L2-L3).\n", {});
  await receive(page, { type: "setMode", mode: "preview" });
  const link = page.locator("article.preview a", { hasText: "the user model" });
  await expect(link).toHaveAttribute("href", "repo:api/src/user.ts#L2-L3");
  await link.click();
  await expect.poll(() => sent(page, "openLink")).toEqual([{ type: "openLink", href: "repo:api/src/user.ts#L2-L3" }]);
});

// M36-P2.4: the editor follows a repo: link on ⌘-click as the preview does on a click.
test("⌘-click on a repo: link in the editor asks native to open it", async ({ page }) => {
  await open(page, "See [the user model](repo:api/src/user.ts#L2-L3).\n", {});
  const point = await page.evaluate(() => {
    const root = document.querySelector(".cm-content");
    if (!root) throw new Error("no editor content");
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf("user model") ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }
    throw new Error("no text node holds user model");
  });
  await page.keyboard.down("Meta");
  await page.mouse.click(point.x, point.y);
  await page.keyboard.up("Meta");
  await expect.poll(() => sent(page, "openLink")).toEqual([{ type: "openLink", href: "repo:api/src/user.ts#L2-L3" }]);
});
