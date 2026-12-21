import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.321: Export Section… sends the caret's section, as Move Section reads it, and its Markdown
// bundle named for its heading, for native to save in the format the save panel picks.

const text = "# Harbour\n\nIntro ![](pier.png).\n\n## Sizes\n\nForty ![](img/boat.png).\n\n### Posts\n\nTwelve.\n\n## Light/dark\n\nLow.\n";

async function open(page: Page, caret: number): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Export Section");
  await page.keyboard.press("Enter");
}

const exports = async (page: Page) => ((await sent(page)) as { type: string }[]).filter(({ type }) => type === "exportSection");

test("the caret's section goes to native with its pictures pointed at attachments and its heading as the name", async ({ page }) => {
  await open(page, text.indexOf("Twelve"));
  await run(page);
  await expect.poll(() => exports(page)).toHaveLength(1);
  expect(await exports(page)).toEqual([
    {
      type: "exportSection",
      id: "Notes/Harbour.md",
      text: "# Posts\n\nTwelve.\n",
      bundle: { title: "Posts", text: "# Posts\n\nTwelve.\n", images: [] },
    },
  ]);
});

test("a section with a picture and a subsection carries both, raised so its heading is the top one", async ({ page }) => {
  await open(page, text.indexOf("Forty"));
  await run(page);
  await expect.poll(() => exports(page)).toHaveLength(1);
  expect(await exports(page)).toEqual([
    {
      type: "exportSection",
      id: "Notes/Harbour.md",
      text: "# Sizes\n\nForty ![](img/boat.png).\n\n## Posts\n\nTwelve.\n",
      bundle: { title: "Sizes", text: "# Sizes\n\nForty ![](attachments/boat.png).\n\n## Posts\n\nTwelve.\n", images: [{ path: "Notes/img/boat.png", name: "boat.png" }] },
    },
  ]);
});

test("a heading with a slash names the file with a hyphen", async ({ page }) => {
  await open(page, text.indexOf("Low"));
  await run(page);
  await expect.poll(() => exports(page)).toHaveLength(1);
  expect(((await exports(page))[0] as unknown as { bundle: { title: string } }).bundle.title).toBe("Light-dark");
});

test("native's renderNote draws a section of the open note in that note's own flavor", async ({ page }) => {
  const note = "---\nflavor: commonmark\n---\n# Harbour\n\n## Sizes\n\nSee [[Draft]].\n";
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text: note, profile: "all" });
  const section = (await receive(page, { type: "renderNote", id: "Notes/Harbour.md", text: "# Sizes\n\nSee [[Draft]].\n" })) as { html: string };
  expect(section.html).not.toContain("data-target");
  expect(section.html).toContain("[[Draft]]");
  const other = (await receive(page, { type: "renderNote", id: "Notes/Other.md", text: "# Other\n\nSee [[Draft]].\n" })) as { html: string };
  expect(other.html).toContain('data-target="Draft"');
});

test("above the first heading a notice says where to put the caret, and nothing is sent", async ({ page }) => {
  const note = "Loose words.\n\n# Harbour\n\nIntro.\n";
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text: note, profile: "all", selection: { anchor: 3, head: 3 } });
  await page.locator(".cm-content").focus();
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Put the caret in a section under a heading to export it.");
  expect(await exports(page)).toEqual([]);
});
